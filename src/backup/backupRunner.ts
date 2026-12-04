// 備份流程（不直接碰原生 API；相簿、上傳、Google 相簿、紀錄都由外部注入，方便測試）。
//
// 每個 iPhone 相簿：
//   1. 找回對應的 Google 相簿（本機對應紀錄 → App 先前建的唯一同名相簿 → 新建）
//   2. 讀出照片清單，用本機紀錄算出還沒備份的照片
//   3. 上次已上傳、但沒來得及放進相簿的照片（upload token 存在本機），先放進相簿
//   4. 分批：前景逐張複製到暫存 → 整批交給 iOS 背景上傳換回 upload token（暫時失敗自動重試一次）
//      → token 先存本機 → 回到前景後用 batchCreate 把這批放進 Google 相簿
// App 切到背景時，已交出的那一批檔案由系統繼續傳完；回到前景後放進相簿並接著下一批。

import { BATCH_CREATE_MAX_ITEMS, type PhotosClient, isQuotaError } from '../photos/photosClient';
import { isAbortedError } from '../shared/sleep';
import {
  chunk,
  findReusableAlbum,
  isUploadTokenUsable,
  pendingAssetIds,
  photosAlbumTitle,
  uploadRetryDelayMs,
} from './backupPlan';
import type { BackupRecords, PendingUpload } from './backupRecords';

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
  /** 毫秒；判斷存下來的 upload token 是否過期 */
  readonly now: () => number;
  /** 重試前的等待；按停止時以 AbortedError 結束 */
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly photos: Pick<PhotosClient, 'createAlbum' | 'getAlbum' | 'listAlbums' | 'batchCreate'>;
  readonly media: {
    /** onListed：讀完時回報張數 */
    listImageAssetIds(albumId: string, onListed?: (count: number) => void): Promise<readonly string[]>;
    /** 相簿裡全部項目數（含影片），用來算出沒備份的影片數 */
    countAssets(albumId: string): Promise<number>;
    prepare(assetId: string): Promise<PreparedAsset>;
  };
  readonly uploader: {
    /** 上傳檔案內容，回傳 upload token（有效一天） */
    upload(prepared: PreparedAsset, accessToken: string): Promise<{ uploadToken: string }>;
  };
  readonly records: Pick<
    BackupRecords,
    | 'allAlbumLinks'
    | 'saveAlbumLink'
    | 'uploadedAssetIds'
    | 'markUploaded'
    | 'savePendingUploads'
    | 'pendingUploads'
    | 'removePendingUploads'
  >;
};

export type AlbumToBackUp = { readonly id: string; readonly title: string };

export type BackupProgress = {
  readonly phase: 'listing' | 'preparing' | 'uploading' | 'done';
  readonly albumTitle: string;
  readonly albumIndex: number;
  readonly albumCount: number;
  /** 已讀到的照片張數（讀完清單後才有） */
  readonly albumListed: number;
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

/** 照片檔案上傳最多試幾次（含第一次） */
const UPLOAD_ATTEMPTS = 2;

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

/** 這個相簿的進度與失敗紀錄 */
type AlbumTracker = {
  readonly albumId: string;
  readonly fail: (assetId: string, error: unknown) => void;
  readonly succeed: () => void;
  readonly report: (phase: BackupProgress['phase']) => void;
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

/**
 * 上次存下、還能用的 upload token（只取仍待備份的照片）。
 * 過期的、已備份的、照片已不在相簿裡的，順便從本機紀錄清掉。
 */
async function loadSavedUploads(
  albumId: string,
  pending: ReadonlySet<string>,
  ctx: RunContext,
): Promise<readonly PendingUpload[]> {
  const { records, now } = ctx.deps;
  const saved = await records.pendingUploads(albumId).catch((error: unknown) => {
    console.warn('[backup] load pending uploads failed', albumId, error);
    return [] as readonly PendingUpload[];
  });
  const usable = saved.filter((item) => pending.has(item.assetId) && isUploadTokenUsable(item.createdAt, now()));
  const usableIds = new Set(usable.map((item) => item.assetId));
  const stale = saved.filter((item) => !usableIds.has(item.assetId)).map((item) => item.assetId);
  await records.removePendingUploads(albumId, stale).catch((error: unknown) => {
    console.warn('[backup] remove stale pending uploads failed', albumId, error);
  });
  return usable;
}

/** 前景逐張複製到暫存；失敗的記下來。按停止時不再準備新的，已準備好的照樣回傳。 */
async function prepareBatch(
  assetIds: readonly string[],
  ctx: RunContext,
  tracker: AlbumTracker,
): Promise<PreparedAsset[]> {
  const ready: PreparedAsset[] = [];
  for (const assetId of assetIds) {
    if (ctx.options.signal?.aborted) break;
    try {
      ready.push(await ctx.deps.media.prepare(assetId));
    } catch (error) {
      tracker.fail(assetId, error);
    }
  }
  return ready;
}

/**
 * 整批同時交給系統背景上傳（不傳取消訊號：交出的這一批讓它傳完）。
 * 暫時性失敗（網路、5xx、429）等一下再試一次；回傳成功的，暫存檔一律清掉。
 */
async function uploadBatch(
  ready: readonly PreparedAsset[],
  ctx: RunContext,
  tracker: AlbumTracker,
): Promise<PendingUpload[]> {
  const succeeded: PendingUpload[] = [];
  try {
    let attemptList: readonly PreparedAsset[] = ready;
    for (let attempt = 1; attemptList.length > 0; attempt += 1) {
      let results: PromiseSettledResult<{ uploadToken: string }>[];
      try {
        const accessToken = await ctx.deps.getAccessToken();
        results = await Promise.allSettled(attemptList.map((prepared) => ctx.deps.uploader.upload(prepared, accessToken)));
      } catch (error) {
        // 第一輪就失敗（例如登入過期）：整個相簿失敗。重試輪才失敗：保住第一輪已上傳的 token
        if (attempt === 1) throw error;
        attemptList.forEach((prepared) => tracker.fail(prepared.assetId, error));
        break;
      }

      const retry: PreparedAsset[] = [];
      let delay = 0;
      results.forEach((result, index) => {
        const prepared = attemptList[index];
        if (result.status === 'fulfilled') {
          succeeded.push({
            assetId: prepared.assetId,
            uploadToken: result.value.uploadToken,
            fileName: prepared.name,
            createdAt: ctx.deps.now(),
          });
          return;
        }
        const retryDelay = uploadRetryDelayMs(result.reason);
        if (attempt < UPLOAD_ATTEMPTS && retryDelay !== null) {
          retry.push(prepared);
          delay = Math.max(delay, retryDelay);
        } else if (isQuotaError(result.reason)) {
          ctx.stoppedReason = QUOTA_STOP_REASON; // 下次再傳，不算失敗
        } else {
          tracker.fail(prepared.assetId, result.reason);
        }
      });

      if (retry.length > 0) {
        console.warn(`[backup] ${retry.length} 張上傳失敗，${delay / 1000} 秒後重試`);
        try {
          await ctx.deps.sleep(delay, ctx.options.signal);
        } catch (error) {
          if (isAbortedError(error)) break; // 按了停止：沒重試的下次再傳，不算失敗
          throw error;
        }
      }
      attemptList = retry;
    }
  } finally {
    ready.forEach((prepared) => prepared.cleanup());
  }
  return succeeded;
}

/** 存下 upload token；寫入失敗只記警告（最壞情況是下次重傳） */
async function savePending(albumId: string, items: readonly PendingUpload[], ctx: RunContext) {
  await ctx.deps.records.savePendingUploads(albumId, items).catch((error: unknown) => {
    console.warn('[backup] save pending uploads failed', albumId, error);
  });
}

async function removePending(albumId: string, items: readonly PendingUpload[], ctx: RunContext) {
  const ids = items.map((item) => item.assetId);
  await ctx.deps.records.removePendingUploads(albumId, ids).catch((error: unknown) => {
    console.warn('[backup] remove pending uploads failed', albumId, error);
  });
}

/** 把已上傳的照片放進 Google 相簿。同一使用者不能平行呼叫 batchCreate，逐批送。 */
async function addToAlbum(
  photosAlbumId: string,
  items: readonly PendingUpload[],
  ctx: RunContext,
  tracker: AlbumTracker,
) {
  for (const group of chunk(items, BATCH_CREATE_MAX_ITEMS)) {
    // 超過配額：token 留著下次用（按停止則讓已交出的這批放完）
    if (ctx.stoppedReason !== null) return;
    try {
      const created = await ctx.deps.photos.batchCreate(
        photosAlbumId,
        group.map(({ uploadToken, fileName }) => ({ uploadToken, fileName })),
      );
      for (const [index, result] of created.entries()) {
        const { assetId } = group[index];
        if (!result.ok) {
          tracker.fail(assetId, new Error(result.message));
          continue;
        }
        tracker.succeed();
        await recordUploaded(ctx.deps, tracker.albumId, assetId, result.mediaItemId);
      }
      await removePending(tracker.albumId, group, ctx);
    } catch (error) {
      if (isAbortedError(error)) return; // 等待重試時按了停止：其餘的 token 留著下次用
      if (isQuotaError(error)) {
        ctx.stoppedReason = QUOTA_STOP_REASON; // 不算失敗，token 留著下次用
      } else {
        // 不確定 Google 是否已建立（例如 5xx），丟掉 token 讓下次重傳；相同檔案 Google 只留一份
        group.forEach(({ assetId }) => tracker.fail(assetId, error));
        await removePending(tracker.albumId, group, ctx);
      }
    }
    tracker.report('uploading');
  }
}

async function backUpAlbum(album: AlbumToBackUp, albumIndex: number, albumCount: number, ctx: RunContext) {
  const { deps } = ctx;
  let albumListed = 0;
  let albumPending = 0;
  let albumDone = 0;
  const tracker: AlbumTracker = {
    albumId: album.id,
    fail: (assetId, error) => {
      console.warn('[backup] asset failed', album.title, assetId, error);
      ctx.failed.push({ albumTitle: album.title, assetId, message: errorMessage(error) });
      albumDone += 1;
    },
    succeed: () => {
      ctx.uploaded += 1;
      albumDone += 1;
    },
    report: (phase) =>
      ctx.options.onProgress?.({
        phase,
        albumTitle: album.title,
        albumIndex,
        albumCount,
        albumListed,
        albumPending,
        albumDone,
        uploaded: ctx.uploaded,
        failed: ctx.failed.length,
        alreadyBackedUp: ctx.alreadyBackedUp,
      }),
  };

  const photosAlbumId = await resolvePhotosAlbum(album, ctx);
  tracker.report('listing');
  const allIds = await deps.media.listImageAssetIds(album.id, (count) => {
    albumListed = count;
    tracker.report('listing');
  });
  albumListed = allIds.length;
  const total = await deps.media.countAssets(album.id).catch((error: unknown) => {
    console.warn('[backup] countAssets failed', album.title, error);
    return allIds.length;
  });
  ctx.skippedVideos += Math.max(0, total - allIds.length);

  const pending = pendingAssetIds(allIds, await deps.records.uploadedAssetIds(album.id));
  albumPending = pending.length;
  ctx.alreadyBackedUp += allIds.length - pending.length;
  tracker.report('preparing');

  const saved = await loadSavedUploads(album.id, new Set(pending), ctx);
  if (saved.length > 0) {
    console.log(`[backup] ${album.title}：先放進相簿 ${saved.length} 張上次已上傳的照片`);
    await addToAlbum(photosAlbumId, saved, ctx, tracker);
  }

  const savedIds = new Set(saved.map((item) => item.assetId));
  const toUpload = pending.filter((id) => !savedIds.has(id));
  for (const batch of chunk(toUpload, deps.batchSize)) {
    if (shouldStop(ctx)) return;
    const ready = await prepareBatch(batch, ctx, tracker);
    tracker.report('uploading');
    const uploaded = await uploadBatch(ready, ctx, tracker);
    await savePending(album.id, uploaded, ctx);
    await addToAlbum(photosAlbumId, uploaded, ctx, tracker);
  }
  tracker.report('done');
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
      if (isAbortedError(error)) break; // 按了停止（中斷了重試等待）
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
