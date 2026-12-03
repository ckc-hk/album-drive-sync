// 備份流程（不直接碰原生 API；相簿、上傳、Drive、紀錄都由外部注入，方便測試）。
//
// 每個相簿：
//   1. 用相簿 id（資料夾的自訂屬性）找回 Drive 資料夾，沒有才建立
//   2. 列出 Drive 資料夾裡已上傳的照片（檔案上的自訂屬性），算出待上傳的
//   3. 分批：前景逐張準備（複製到暫存、建立續傳 session），再把整批交給 iOS 背景上傳
// App 切到背景時，已交出的那一批由系統繼續傳完；回到前景後接著下一批。

import {
  APP_PROPERTY_ALBUM_ID,
  assignFolderNames,
  buildAppProperties,
  chunk,
  pendingAssetIds,
  uploadedAssetsFromDrive,
} from './backupPlan';
import type { BackupRecords } from './backupRecords';
import type { DriveClient, DriveFolder } from '../drive/driveClient';

export type PreparedAsset = {
  readonly assetId: string;
  /** 暫存資料夾裡的檔案（file://） */
  readonly localUri: string;
  readonly name: string;
  readonly mimeType: string;
  readonly size: number;
  readonly createdTime?: string;
  /** 刪掉暫存檔；上傳結束後一律呼叫 */
  readonly cleanup: () => void;
};

export type BackupDeps = {
  readonly rootFolderName: string;
  readonly batchSize: number;
  readonly drive: Pick<
    DriveClient,
    | 'ensureFolder'
    | 'listChildFolders'
    | 'findFolderByAppProperty'
    | 'createFolder'
    | 'listFilesWithAppProperty'
    | 'createResumableSession'
  >;
  readonly media: {
    listImageAssetIds(albumId: string): Promise<readonly string[]>;
    prepare(assetId: string): Promise<PreparedAsset>;
  };
  readonly uploader: {
    upload(sessionUri: string, prepared: PreparedAsset, signal?: AbortSignal): Promise<{ fileId: string }>;
  };
  readonly records: Pick<BackupRecords, 'replaceAlbum' | 'markUploaded'>;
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
};

export type RunOptions = {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: BackupProgress) => void;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 找回或建立每個相簿的資料夾。已存在的一律用相簿 id 找回，不看名稱。 */
async function resolveAlbumFolders(
  albums: readonly AlbumToBackUp[],
  root: DriveFolder,
  drive: BackupDeps['drive'],
): Promise<ReadonlyMap<string, DriveFolder>> {
  const folders = new Map<string, DriveFolder>();
  const missing: AlbumToBackUp[] = [];
  for (const album of albums) {
    const found = await drive.findFolderByAppProperty(APP_PROPERTY_ALBUM_ID, album.id, root.id);
    if (found) folders.set(album.id, found);
    else missing.push(album);
  }
  if (missing.length === 0) return folders;

  const reserved = new Set((await drive.listChildFolders(root.id)).map((folder) => folder.name));
  const names = assignFolderNames(missing, reserved);
  for (const album of missing) {
    const name = names.get(album.id)!;
    folders.set(album.id, await drive.createFolder(name, root.id, { [APP_PROPERTY_ALBUM_ID]: album.id }));
  }
  return folders;
}

type Counters = { uploaded: number; alreadyBackedUp: number; failed: BackupFailure[] };

type PreparedUpload = { prepared: PreparedAsset; sessionUri: string };

/**
 * 前景：逐張準備檔案並建立續傳 session；失敗的記下來，其餘回傳。
 * 使用者按停止時不再準備新的，已準備好的照樣回傳（讓它們傳完，不算失敗）。
 */
async function prepareBatch(
  assetIds: readonly string[],
  album: AlbumToBackUp,
  folder: DriveFolder,
  deps: BackupDeps,
  onFailure: (assetId: string, error: unknown) => void,
  signal?: AbortSignal,
): Promise<PreparedUpload[]> {
  const ready: PreparedUpload[] = [];
  for (const assetId of assetIds) {
    if (signal?.aborted) break;
    let prepared: PreparedAsset | null = null;
    try {
      prepared = await deps.media.prepare(assetId);
      const sessionUri = await deps.drive.createResumableSession(
        {
          name: prepared.name,
          parentId: folder.id,
          mimeType: prepared.mimeType,
          appProperties: buildAppProperties(album.id, assetId),
          createdTime: prepared.createdTime,
        },
        prepared.size,
      );
      ready.push({ prepared, sessionUri });
    } catch (error) {
      prepared?.cleanup();
      onFailure(assetId, error);
    }
  }
  return ready;
}

async function backUpAlbum(
  album: AlbumToBackUp,
  albumIndex: number,
  albumCount: number,
  folder: DriveFolder,
  deps: BackupDeps,
  counters: Counters,
  options: RunOptions,
): Promise<void> {
  const allIds = await deps.media.listImageAssetIds(album.id);
  const uploaded = uploadedAssetsFromDrive(
    await deps.drive.listFilesWithAppProperty(folder.id, APP_PROPERTY_ALBUM_ID, album.id),
  );
  await deps.records.replaceAlbum(album.id, uploaded).catch((error: unknown) => {
    console.warn('[backup] replaceAlbum failed', album.id, error);
  });

  const pending = pendingAssetIds(allIds, new Set(uploaded.keys()));
  counters.alreadyBackedUp += allIds.length - pending.length;
  let albumDone = 0;
  const report = (phase: BackupProgress['phase']) =>
    options.onProgress?.({
      phase,
      albumTitle: album.title,
      albumIndex,
      albumCount,
      albumPending: pending.length,
      albumDone,
      uploaded: counters.uploaded,
      failed: counters.failed.length,
      alreadyBackedUp: counters.alreadyBackedUp,
    });
  const fail = (assetId: string, error: unknown) => {
    console.warn('[backup] asset failed', album.title, assetId, error);
    counters.failed.push({ albumTitle: album.title, assetId, message: errorMessage(error) });
    albumDone += 1;
  };

  report('preparing');
  for (const batch of chunk(pending, deps.batchSize)) {
    if (options.signal?.aborted) return;
    const ready = await prepareBatch(batch, album, folder, deps, fail, options.signal);
    report('uploading');

    // 整批同時交給系統的背景上傳；App 被暫停時系統會繼續傳。
    // 不傳取消訊號：按停止只是不開始下一批，已交出的這一批讓它傳完。
    const results = await Promise.allSettled(
      ready.map(({ prepared, sessionUri }) => deps.uploader.upload(sessionUri, prepared)),
    );
    ready.forEach(({ prepared }) => prepared.cleanup());

    for (const [index, result] of results.entries()) {
      const { prepared } = ready[index];
      if (result.status === 'fulfilled') {
        counters.uploaded += 1;
        albumDone += 1;
        await recordUploaded(deps, album.id, prepared.assetId, result.value.fileId);
      } else {
        fail(prepared.assetId, result.reason);
      }
      report('uploading');
    }
  }
  report('done');
}

/** 本機紀錄只是快取（去重以 Drive 為準），寫入失敗只記警告。 */
async function recordUploaded(deps: BackupDeps, albumId: string, assetId: string, fileId: string): Promise<void> {
  try {
    await deps.records.markUploaded(albumId, assetId, fileId);
  } catch (error) {
    console.warn('[backup] markUploaded failed', albumId, assetId, error);
  }
}

export async function runBackup(
  albums: readonly AlbumToBackUp[],
  deps: BackupDeps,
  options: RunOptions = {},
): Promise<BackupSummary> {
  const counters: Counters = { uploaded: 0, alreadyBackedUp: 0, failed: [] };
  const root = await deps.drive.ensureFolder(deps.rootFolderName);
  const folders = await resolveAlbumFolders(albums, root, deps.drive);

  for (const [index, album] of albums.entries()) {
    if (options.signal?.aborted) break;
    try {
      await backUpAlbum(album, index, albums.length, folders.get(album.id)!, deps, counters, options);
    } catch (error) {
      // 單一相簿失敗（被刪除、權限改變、Drive 暫時錯誤）不影響其他相簿
      console.warn('[backup] album failed', album.title, error);
      counters.failed.push({ albumTitle: album.title, assetId: null, message: errorMessage(error) });
    }
  }

  return {
    uploaded: counters.uploaded,
    alreadyBackedUp: counters.alreadyBackedUp,
    failed: counters.failed,
    cancelled: options.signal?.aborted ?? false,
  };
}
