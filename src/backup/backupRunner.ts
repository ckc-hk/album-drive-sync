// 備份流程（不直接碰原生 API；相簿、上傳、Google 相簿、紀錄都由外部注入，方便測試）。
//
// 每個 iPhone 相簿：
//   1. 找回對應的 Google 相簿（本機對應紀錄 → App 先前建的唯一同名相簿 → 新建）
//   2. 讀出清單，列出要備份的項目（照片、影片、Live Photo 的短片，見 backupItems），
//      用本機紀錄算出還沒備份的項目（以項目 key 記錄）
//   3. 上次已上傳、但沒來得及放進相簿的項目（upload token 存在本機），先放進相簿
//   4. 分批（張數或總大小到上限就送出）：前景逐個複製到暫存 → 整批交給 iOS 背景上傳換回 upload token
//      （暫時失敗自動重試一次）→ token 先存本機 → 回到前景後用 batchCreate 把這批放進 Google 相簿
// App 切到背景時，已交出的那一批檔案由系統繼續傳完；回到前景後放進相簿並接著下一批。
// 按停止會取消傳到一半的檔案；已傳完的照樣放進相簿。

import { BATCH_CREATE_MAX_ITEMS, type PhotosClient, isQuotaError } from '../photos/photosClient';
import { isAbortedError, raceAbort } from '../shared/sleep';
import { type AssetInfoLike, type BackupItem, buildBackupItems, shouldFlushBatch } from './backupItems';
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
  /** 項目 key（見 BackupItem.key；Live Photo 短片為 assetId#live） */
  readonly assetId: string;
  /** 暫存資料夾裡的檔案（file://） */
  readonly localUri: string;
  readonly name: string;
  readonly mimeType: string;
  /** 檔案大小（bytes） */
  readonly size: number;
  /** 刪掉暫存檔；上傳結束後一律呼叫 */
  readonly cleanup: () => void;
};

export type UploadOptions = {
  /** 按停止時取消上傳 */
  readonly signal?: AbortSignal;
  /** 已送出的 bytes */
  readonly onProgress?: (bytesSent: number) => void;
};

export type BackupDeps = {
  /** 一批同時交給 iOS 背景上傳的張數上限 */
  readonly batchSize: number;
  /** 一批的總大小上限（bytes）：大影片不必湊滿張數，也限制暫存空間 */
  readonly maxBatchBytes: number;
  /** 一般影片是否備份（Live Photo 的短片一律備份） */
  readonly includeVideos: boolean;
  /** 裝置剩餘空間（bytes）；低於 minFreeBytes 時先送出手上這批，仍不足就停止 */
  readonly freeDiskBytes: () => number;
  readonly minFreeBytes: number;
  readonly getAccessToken: () => Promise<string>;
  /** 毫秒；判斷存下來的 upload token 是否過期 */
  readonly now: () => number;
  /** 上傳中的檔案超過這麼久沒有進度（App 在前景時）就視為卡住，取消後重傳 */
  readonly stallTimeoutMs: number;
  /** 每隔 intervalMs 呼叫 fn，回傳停止的函式（App 在背景時 JS 暫停，計時器也會停） */
  readonly startTimer: (fn: () => void, intervalMs: number) => () => void;
  /** 重試前的等待；按停止時以 AbortedError 結束 */
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly photos: Pick<PhotosClient, 'createAlbum' | 'getAlbum' | 'listAlbums' | 'batchCreate'>;
  readonly media: {
    /** 相簿裡所有項目的 metadata；onListed：讀完時回報數量 */
    listAssets(albumId: string, onListed?: (count: number) => void): Promise<readonly AssetInfoLike[]>;
    /** 把項目複製到暫存資料夾 */
    prepare(item: BackupItem): Promise<PreparedAsset>;
  };
  readonly uploader: {
    /** 上傳檔案內容，回傳 upload token（有效一天） */
    upload(prepared: PreparedAsset, accessToken: string, options?: UploadOptions): Promise<{ uploadToken: string }>;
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
  /**
   * album：確認／建立 Google 相簿；listing：讀 iPhone 相簿清單；preparing：複製到暫存（湊一批）；
   * uploading：交給 iOS 上傳；adding：放進 Google 相簿（batchCreate）
   */
  readonly phase: 'album' | 'listing' | 'preparing' | 'uploading' | 'adding' | 'done';
  /** 這一批的項目數（準備中：目前是第幾個；上傳、放進相簿：整批） */
  readonly batchItems: number;
  /** 正在準備的項目種類（只在 preparing 時有） */
  readonly currentKind: BackupItem['kind'] | null;
  /** 目前這一步開始的時間（毫秒）；上傳中的 bytes 進度不算換步驟。畫面用來顯示「已等 N 秒」 */
  readonly stepStartedAt: number;
  readonly albumTitle: string;
  readonly albumIndex: number;
  readonly albumCount: number;
  /** 已讀到的項目數（讀完清單後才有） */
  readonly albumListed: number;
  /** 這個相簿這次要上傳的項目數（已備份的不算） */
  readonly albumPending: number;
  /** 這個相簿這次已處理（成功或失敗）的項目數 */
  readonly albumDone: number;
  /** 上傳中這一批已送出／總共的 bytes（沒在上傳時為 0） */
  readonly batchBytesSent: number;
  readonly batchBytesTotal: number;
  readonly uploaded: number;
  readonly failed: number;
  readonly alreadyBackedUp: number;
};

export type BackupFailure = {
  readonly albumTitle: string;
  /** 項目 key；null = 整個相簿失敗（例如相簿被刪除、讀不到清單） */
  readonly assetId: string | null;
  readonly message: string;
};

export type BackupSummary = {
  readonly uploaded: number;
  readonly alreadyBackedUp: number;
  readonly failed: readonly BackupFailure[];
  readonly cancelled: boolean;
  /** 沒備份的一般影片數（關閉「包含影片」時） */
  readonly skippedVideos: number;
  /** 非 null：備份被迫提前結束（例如超過 Google 每日配額、儲存空間不足） */
  readonly stoppedReason: string | null;
};

export type RunOptions = {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: BackupProgress) => void;
};

/** 檔案上傳最多試幾次（含第一次） */
const UPLOAD_ATTEMPTS = 2;
/** 上傳進度最多每隔多久回報一次 */
const PROGRESS_INTERVAL_MS = 500;
/** 多久檢查一次上傳是否卡住 */
const STALL_CHECK_MS = 10_000;
/** 兩次檢查相隔超過這麼久，代表 App 剛從背景回來（期間不算卡住） */
const RESUMED_GAP_MS = STALL_CHECK_MS * 3;

class StalledUploadError extends Error {
  constructor(timeoutMs: number) {
    super(`上傳卡住（超過 ${Math.round(timeoutMs / 60_000)} 分鐘沒有進度）`);
    this.name = 'StalledUploadError';
  }
}

const QUOTA_STOP_REASON =
  'Google 相簿暫時拒絕上傳（每日配額或頻率上限）。已完成的項目都保留了；稍後（若是每日上限則明天）再按開始會接著備份。';
const DISK_STOP_REASON = 'iPhone 儲存空間不足（上傳前要先複製一份到暫存）。清出空間後再按開始會接著備份。';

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
  /** 上傳中這一批的 bytes 進度 */
  readonly setBatchBytes: (sent: number, total: number) => void;
  /** 這一批的項目數與正在準備的項目種類 */
  readonly setBatch: (items: number, kind: BackupItem['kind'] | null) => void;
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

/** 複製到暫存；失敗時記下來並回傳 null。 */
async function prepareItem(item: BackupItem, ctx: RunContext, tracker: AlbumTracker): Promise<PreparedAsset | null> {
  try {
    return await ctx.deps.media.prepare(item);
  } catch (error) {
    tracker.fail(item.key, error);
    return null;
  }
}

function hasFreeSpace(ctx: RunContext): boolean {
  try {
    return ctx.deps.freeDiskBytes() >= ctx.deps.minFreeBytes;
  } catch (error) {
    console.warn('[backup] freeDiskBytes failed', error);
    return true; // 讀不到就照常進行，複製失敗時會記在該項目
  }
}

/**
 * 整批同時上傳一次。每個檔案有自己的取消訊號：按停止時全部取消；
 * App 在前景時超過 stallTimeoutMs 沒有進度的，取消並以 StalledUploadError 結束。
 * 不論原生上傳是否理會取消，取消後都立刻結束，不會卡住整批。
 */
async function uploadAttempt(
  attemptList: readonly PreparedAsset[],
  accessToken: string,
  ctx: RunContext,
  onBytes: (key: string, bytes: number) => void,
): Promise<PromiseSettledResult<{ uploadToken: string }>[]> {
  const { deps } = ctx;
  const runSignal = ctx.options.signal;
  const lastProgress = new Map(attemptList.map((prepared) => [prepared.assetId, deps.now()]));
  const controllers = new Map(attemptList.map((prepared) => [prepared.assetId, new AbortController()]));
  const stalled = new Set<string>();
  const abortAll = () => controllers.forEach((controller) => controller.abort());
  runSignal?.addEventListener('abort', abortAll, { once: true });

  let lastCheck = deps.now();
  const stopTimer = deps.startTimer(() => {
    const now = deps.now();
    if (now - lastCheck > RESUMED_GAP_MS) {
      lastProgress.forEach((_, key) => lastProgress.set(key, now)); // 剛從背景回來：重新計時
    }
    lastCheck = now;
    lastProgress.forEach((at, key) => {
      if (now - at < deps.stallTimeoutMs || stalled.has(key)) return;
      console.warn('[backup] upload stalled', key);
      stalled.add(key);
      controllers.get(key)?.abort();
    });
  }, STALL_CHECK_MS);

  try {
    return await Promise.allSettled(
      attemptList.map(async (prepared) => {
        const key = prepared.assetId;
        const { signal } = controllers.get(key)!;
        try {
          const upload = deps.uploader.upload(prepared, accessToken, {
            signal,
            onProgress: (bytes) => {
              lastProgress.set(key, deps.now());
              onBytes(key, bytes);
            },
          });
          return await raceAbort(upload, signal);
        } catch (error) {
          throw stalled.has(key) && !runSignal?.aborted ? new StalledUploadError(deps.stallTimeoutMs) : error;
        } finally {
          lastProgress.delete(key);
        }
      }),
    );
  } finally {
    stopTimer();
    runSignal?.removeEventListener('abort', abortAll);
  }
}

/**
 * 整批同時交給系統背景上傳。暫時性失敗（網路、5xx、429）等一下再試一次；
 * 按停止時取消傳到一半的（不算失敗）。回傳成功的，暫存檔一律清掉。
 */
async function uploadBatch(
  ready: readonly PreparedAsset[],
  ctx: RunContext,
  tracker: AlbumTracker,
): Promise<PendingUpload[]> {
  const succeeded: PendingUpload[] = [];
  const { signal } = ctx.options;
  const total = ready.reduce((sum, prepared) => sum + prepared.size, 0);
  const sent = new Map<string, number>();
  let lastReport = Number.NEGATIVE_INFINITY;
  const onBytes = (key: string, bytes: number) => {
    sent.set(key, bytes);
    const now = ctx.deps.now();
    if (now - lastReport < PROGRESS_INTERVAL_MS) return;
    lastReport = now;
    tracker.setBatchBytes([...sent.values()].reduce((sum, value) => sum + value, 0), total);
    tracker.report('uploading');
  };
  tracker.setBatchBytes(0, total);
  try {
    let attemptList: readonly PreparedAsset[] = ready;
    for (let attempt = 1; attemptList.length > 0 && !signal?.aborted; attempt += 1) {
      let results: PromiseSettledResult<{ uploadToken: string }>[];
      try {
        const accessToken = await ctx.deps.getAccessToken();
        attemptList.forEach((prepared) => sent.set(prepared.assetId, 0)); // 重傳從 0 開始
        results = await uploadAttempt(attemptList, accessToken, ctx, onBytes);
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
        if (signal?.aborted) return; // 按了停止而取消：下次再傳，不算失敗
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
    tracker.setBatchBytes(0, 0);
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
    tracker.setBatch(group.length, null);
    tracker.report('adding');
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
  }
}

async function backUpAlbum(album: AlbumToBackUp, albumIndex: number, albumCount: number, ctx: RunContext) {
  const { deps } = ctx;
  let albumListed = 0;
  let albumPending = 0;
  let albumDone = 0;
  let batchBytesSent = 0;
  let batchBytesTotal = 0;
  let batchItems = 0;
  let currentKind: BackupItem['kind'] | null = null;
  let stepKey = '';
  let stepStartedAt = deps.now();
  const tracker: AlbumTracker = {
    albumId: album.id,
    fail: (key, error) => {
      console.warn('[backup] item failed', album.title, key, error);
      ctx.failed.push({ albumTitle: album.title, assetId: key, message: errorMessage(error) });
      albumDone += 1;
    },
    succeed: () => {
      ctx.uploaded += 1;
      albumDone += 1;
    },
    setBatchBytes: (sent, total) => {
      batchBytesSent = sent;
      batchBytesTotal = total;
    },
    setBatch: (items, kind) => {
      batchItems = items;
      currentKind = kind;
    },
    report: (phase) => {
      // 上傳中 bytes 有增加也算新的一步：畫面上的計時代表「多久沒有進度」
      const key = `${phase}|${batchItems}|${phase === 'uploading' ? batchBytesSent : ''}`;
      if (key !== stepKey) {
        stepKey = key;
        stepStartedAt = deps.now();
      }
      ctx.options.onProgress?.({
        phase,
        batchItems,
        currentKind: phase === 'preparing' ? currentKind : null,
        stepStartedAt,
        albumTitle: album.title,
        albumIndex,
        albumCount,
        albumListed,
        albumPending,
        albumDone,
        batchBytesSent,
        batchBytesTotal,
        uploaded: ctx.uploaded,
        failed: ctx.failed.length,
        alreadyBackedUp: ctx.alreadyBackedUp,
      });
    },
  };

  tracker.report('album');
  const photosAlbumId = await resolvePhotosAlbum(album, ctx);
  tracker.report('listing');
  const assets = await deps.media.listAssets(album.id, (count) => {
    albumListed = count;
    tracker.report('listing');
  });
  const { items, skippedVideos } = buildBackupItems(assets, deps.includeVideos);
  albumListed = items.length;
  ctx.skippedVideos += skippedVideos;

  const pendingKeys = pendingAssetIds(
    items.map((item) => item.key),
    await deps.records.uploadedAssetIds(album.id),
  );
  albumPending = pendingKeys.length;
  ctx.alreadyBackedUp += items.length - pendingKeys.length;
  tracker.report('preparing');

  const saved = await loadSavedUploads(album.id, new Set(pendingKeys), ctx);
  if (saved.length > 0) {
    console.log(`[backup] ${album.title}：先放進相簿 ${saved.length} 個上次已上傳的項目`);
    await addToAlbum(photosAlbumId, saved, ctx, tracker);
  }

  const skip = new Set(saved.map((item) => item.assetId));
  const pendingSet = new Set(pendingKeys);
  const toUpload = items.filter((item) => pendingSet.has(item.key) && !skip.has(item.key));
  await uploadItems(toUpload, photosAlbumId, ctx, tracker);
  tracker.report('done');
}

/** 逐個準備、湊滿一批（張數或大小）就上傳並放進相簿。 */
async function uploadItems(
  toUpload: readonly BackupItem[],
  photosAlbumId: string,
  ctx: RunContext,
  tracker: AlbumTracker,
) {
  const { deps } = ctx;
  let batch: PreparedAsset[] = [];
  const batchBytes = () => batch.reduce((sum, prepared) => sum + prepared.size, 0);
  const flush = async () => {
    if (batch.length === 0) return;
    const ready = batch;
    batch = [];
    tracker.setBatch(ready.length, null);
    tracker.report('uploading');
    const uploaded = await uploadBatch(ready, ctx, tracker);
    await savePending(tracker.albumId, uploaded, ctx);
    await addToAlbum(photosAlbumId, uploaded, ctx, tracker);
    tracker.setBatch(0, null);
  };

  for (const item of toUpload) {
    if (shouldStop(ctx)) break;
    if (!hasFreeSpace(ctx)) {
      await flush(); // 送出後暫存檔會清掉
      if (!hasFreeSpace(ctx)) {
        ctx.stoppedReason ??= DISK_STOP_REASON;
        break;
      }
    }
    tracker.setBatch(batch.length + 1, item.kind);
    tracker.report('preparing');
    const prepared = await prepareItem(item, ctx, tracker);
    if (!prepared) continue;
    batch.push(prepared);
    if (shouldFlushBatch({ count: batch.length, bytes: batchBytes() }, { maxCount: deps.batchSize, maxBytes: deps.maxBatchBytes })) {
      await flush();
    }
  }
  await flush(); // 按了停止時 uploadBatch 不會再上傳，只清暫存檔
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
