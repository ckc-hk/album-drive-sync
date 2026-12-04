// 備份流程（不直接碰原生 API；相簿、上傳、Google 相簿、紀錄都由外部注入，方便測試）。
//
// 每個 iPhone 相簿：
//   1. 找回對應的 Google 相簿（本機對應紀錄 → App 先前建的唯一同名相簿 → 新建）
//   2. 用本機紀錄算出還沒備份的照片
//   3. 分批：前景逐張複製到暫存 → 整批交給 iOS 背景上傳換回 upload token
//      → 回到前景後用 batchCreate 把這批放進 Google 相簿
// App 切到背景時，已交出的那一批檔案由系統繼續傳完；回到前景後放進相簿並接著下一批。

import { BATCH_CREATE_MAX_ITEMS, type PhotosClient, isQuotaError } from '../photos/photosClient';
import { chunk, findReusableAlbum, pendingAssetIds, photosAlbumTitle } from './backupPlan';
import type { BackupRecords } from './backupRecords';

export type PreparedAsset = {
  readonly assetId: string;
  /** 暫存資料夾裡的檔案（file://） */
  readonly localUri: string;
  readonly name: string;
  readonly mimeType: string;
  /** 刪掉暫存檔；上傳結束後一律呼叫 */
  readonly cleanup: () => void;
};

export type BackupDeps = {
  /** 一批同時交給 iOS 背景上傳的張數 */
  readonly batchSize: number;
  readonly getAccessToken: () => Promise<string>;
  readonly photos: Pick<PhotosClient, 'createAlbum' | 'getAlbum' | 'listAlbums' | 'batchCreate'>;
  readonly media: {
    listImageAssetIds(albumId: string): Promise<readonly string[]>;
    /** 相簿裡全部項目數（含影片），用來算出沒備份的影片數 */
    countAssets(albumId: string): Promise<number>;
    prepare(assetId: string): Promise<PreparedAsset>;
  };
  readonly uploader: {
    /** 上傳檔案內容，回傳 upload token（有效一天） */
    upload(prepared: PreparedAsset, accessToken: string): Promise<{ uploadToken: string }>;
  };
  readonly records: Pick<BackupRecords, 'allAlbumLinks' | 'saveAlbumLink' | 'uploadedAssetIds' | 'markUploaded'>;
};

export type AlbumToBackUp = { readonly id: string; readonly title: string };

export type BackupProgress = {
  readonly phase: 'preparing' | 'uploading' | 'done';
  readonly albumTitle: string;
  readonly albumIndex: number;
  readonly albumCount: number;
  /** 這個相簿這次要上傳的張數（已備份的不算） */
  readonly albumPending: number;
  /** 這個相簿這次已處理（成功或失敗）的張數 */
  readonly albumDone: number;
  readonly uploaded: number;
  readonly failed: number;
  readonly alreadyBackedUp: number;
};

export type BackupFailure = {
  readonly albumTitle: string;
  /** null = 整個相簿失敗（例如相簿被刪除、讀不到清單） */
  readonly assetId: string | null;
  readonly message: string;
};

export type BackupSummary = {
  readonly uploaded: number;
  readonly alreadyBackedUp: number;
  readonly failed: readonly BackupFailure[];
  readonly cancelled: boolean;
  /** 相簿裡沒備份的影片數（第一版只備份照片） */
  readonly skippedVideos: number;
  /** 非 null：備份被迫提前結束（例如超過 Google 每日配額） */
  readonly stoppedReason: string | null;
};

export type RunOptions = {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: BackupProgress) => void;
};

const QUOTA_STOP_REASON =
  'Google 相簿暫時拒絕上傳（每日配額或頻率上限）。已完成的照片都保留了；稍後（若是每日上限則明天）再按開始會接著備份。';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type RunContext = {
  readonly deps: BackupDeps;
  readonly options: RunOptions;
  readonly links: Map<string, string>;
  appAlbums: { id: string; title: string }[] | null;
  uploaded: number;
  alreadyBackedUp: number;
  skippedVideos: number;
  readonly failed: BackupFailure[];
  stoppedReason: string | null;
};

const shouldStop = (ctx: RunContext) => ctx.stoppedReason !== null || (ctx.options.signal?.aborted ?? false);

/** 找回或建立 iPhone 相簿對應的 Google 相簿，回傳 Google 相簿 id。 */
async function resolvePhotosAlbum(album: AlbumToBackUp, ctx: RunContext): Promise<string> {
  const { photos, records } = ctx.deps;
  const linked = ctx.links.get(album.id);
  if (linked && (await photos.getAlbum(linked))) return linked;

  const title = photosAlbumTitle(album.title);
  ctx.appAlbums ??= await photos.listAlbums();
  const used = new Set(ctx.links.values());
  let photosAlbumId = findReusableAlbum(title, ctx.appAlbums, used);
  if (!photosAlbumId) {
    const created = await photos.createAlbum(title);
    ctx.appAlbums.push({ id: created.id, title: created.title });
    photosAlbumId = created.id;
  }
  await records.saveAlbumLink(album.id, photosAlbumId, title);
  ctx.links.set(album.id, photosAlbumId);
  return photosAlbumId;
}

/** 前景逐張複製到暫存；失敗的記下來。按停止時不再準備新的，已準備好的照樣回傳。 */
async function prepareBatch(
  assetIds: readonly string[],
  ctx: RunContext,
  onFailure: (assetId: string, error: unknown) => void,
): Promise<PreparedAsset[]> {
  const ready: PreparedAsset[] = [];
  for (const assetId of assetIds) {
    if (ctx.options.signal?.aborted) break;
    try {
      ready.push(await ctx.deps.media.prepare(assetId));
    } catch (error) {
      onFailure(assetId, error);
    }
  }
  return ready;
}

type Uploaded = { readonly prepared: PreparedAsset; readonly uploadToken: string };

/** 整批同時交給系統背景上傳（不傳取消訊號：交出的這一批讓它傳完），回傳成功的。 */
async function uploadBatch(
  ready: readonly PreparedAsset[],
  ctx: RunContext,
  onFailure: (assetId: string, error: unknown) => void,
): Promise<Uploaded[]> {
  let results: PromiseSettledResult<{ uploadToken: string }>[];
  try {
    const accessToken = await ctx.deps.getAccessToken();
    results = await Promise.allSettled(ready.map((prepared) => ctx.deps.uploader.upload(prepared, accessToken)));
  } finally {
    ready.forEach((prepared) => prepared.cleanup());
  }

  const succeeded: Uploaded[] = [];
  results.forEach((result, index) => {
    const prepared = ready[index];
    if (result.status === 'fulfilled') succeeded.push({ prepared, uploadToken: result.value.uploadToken });
    else if (isQuotaError(result.reason)) ctx.stoppedReason = QUOTA_STOP_REASON; // 下次再傳，不算失敗
    else onFailure(prepared.assetId, result.reason);
  });
  return succeeded;
}

async function backUpAlbum(album: AlbumToBackUp, albumIndex: number, albumCount: number, ctx: RunContext) {
  const { deps } = ctx;
  const photosAlbumId = await resolvePhotosAlbum(album, ctx);
  const allIds = await deps.media.listImageAssetIds(album.id);
  const total = await deps.media.countAssets(album.id).catch((error: unknown) => {
    console.warn('[backup] countAssets failed', album.title, error);
    return allIds.length;
  });
  ctx.skippedVideos += Math.max(0, total - allIds.length);
  const pending = pendingAssetIds(allIds, await deps.records.uploadedAssetIds(album.id));
  ctx.alreadyBackedUp += allIds.length - pending.length;

  let albumDone = 0;
  const report = (phase: BackupProgress['phase']) =>
    ctx.options.onProgress?.({
      phase,
      albumTitle: album.title,
      albumIndex,
      albumCount,
      albumPending: pending.length,
      albumDone,
      uploaded: ctx.uploaded,
      failed: ctx.failed.length,
      alreadyBackedUp: ctx.alreadyBackedUp,
    });
  const fail = (assetId: string, error: unknown) => {
    console.warn('[backup] asset failed', album.title, assetId, error);
    ctx.failed.push({ albumTitle: album.title, assetId, message: errorMessage(error) });
    albumDone += 1;
  };

  report('preparing');
  for (const batch of chunk(pending, deps.batchSize)) {
    if (shouldStop(ctx)) return;
    const ready = await prepareBatch(batch, ctx, fail);
    report('uploading');
    const uploaded = await uploadBatch(ready, ctx, fail);

    // 放進相簿：同一使用者不能平行呼叫 batchCreate，逐批送
    for (const group of chunk(uploaded, BATCH_CREATE_MAX_ITEMS)) {
      try {
        const created = await deps.photos.batchCreate(
          photosAlbumId,
          group.map(({ prepared, uploadToken }) => ({ uploadToken, fileName: prepared.name })),
        );
        for (const [index, result] of created.entries()) {
          const { assetId } = group[index].prepared;
          if (!result.ok) {
            fail(assetId, new Error(result.message));
            continue;
          }
          ctx.uploaded += 1;
          albumDone += 1;
          await recordUploaded(deps, album.id, assetId, result.mediaItemId);
        }
      } catch (error) {
        // 超過配額：停止並下次重傳，不算失敗
        if (isQuotaError(error)) ctx.stoppedReason = QUOTA_STOP_REASON;
        else group.forEach(({ prepared }) => fail(prepared.assetId, error));
      }
      report('uploading');
    }
  }
  report('done');
}

/** 寫入失敗只記警告：下次會重傳，但 Google 相簿對相同檔案只會留一份。 */
async function recordUploaded(deps: BackupDeps, albumId: string, assetId: string, mediaItemId: string) {
  try {
    await deps.records.markUploaded(albumId, assetId, mediaItemId);
  } catch (error) {
    console.warn('[backup] markUploaded failed', albumId, assetId, error);
  }
}

export async function runBackup(
  albums: readonly AlbumToBackUp[],
  deps: BackupDeps,
  options: RunOptions = {},
): Promise<BackupSummary> {
  const ctx: RunContext = {
    deps,
    options,
    links: new Map(await deps.records.allAlbumLinks()),
    appAlbums: null,
    uploaded: 0,
    alreadyBackedUp: 0,
    skippedVideos: 0,
    failed: [],
    stoppedReason: null,
  };

  for (const [index, album] of albums.entries()) {
    if (shouldStop(ctx)) break;
    try {
      await backUpAlbum(album, index, albums.length, ctx);
    } catch (error) {
      if (isQuotaError(error)) {
        ctx.stoppedReason = QUOTA_STOP_REASON;
        break;
      }
      // 單一相簿失敗（被刪除、權限改變、暫時錯誤）不影響其他相簿
      console.warn('[backup] album failed', album.title, error);
      ctx.failed.push({ albumTitle: album.title, assetId: null, message: errorMessage(error) });
    }
  }

  return {
    uploaded: ctx.uploaded,
    alreadyBackedUp: ctx.alreadyBackedUp,
    failed: ctx.failed,
    cancelled: options.signal?.aborted ?? false,
    skippedVideos: ctx.skippedVideos,
    stoppedReason: ctx.stoppedReason,
  };
}
