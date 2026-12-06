// 本機備份紀錄（SQLite），也是去重的依據：Google 相簿沒有地方存 App 自己的標記。
// 紀錄遺失（例如重裝 App）時會重傳，但 Google 相簿對相同檔案內容只會留一份。

/** 已上傳但還沒放進相簿的照片 */
export type PendingUpload = {
  readonly assetId: string;
  readonly uploadToken: string;
  readonly fileName: string;
  /** 毫秒 */
  readonly createdAt: number;
};

export type BackupRunStatus = 'running' | 'completed' | 'cancelled' | 'failed';

export type BackupRecords = {
  /** iPhone 相簿 id → Google 相簿 id */
  allAlbumLinks(): Promise<ReadonlyMap<string, string>>;
  /** 記下對應；Google 相簿換了（舊的被刪除）時一併清掉該相簿的上傳紀錄 */
  saveAlbumLink(albumId: string, photosAlbumId: string, title: string): Promise<void>;
  uploadedAssetIds(albumId: string): Promise<ReadonlySet<string>>;
  /** 每個 iPhone 相簿已備份的項目數（不含 Live Photo 短片，才能和相簿的項目數相比） */
  backedUpCounts(): Promise<ReadonlyMap<string, number>>;
  markUploaded(albumId: string, assetId: string, mediaItemId: string): Promise<void>;
  savePendingUploads(albumId: string, items: readonly PendingUpload[]): Promise<void>;
  pendingUploads(albumId: string): Promise<readonly PendingUpload[]>;
  removePendingUploads(albumId: string, assetIds: readonly string[]): Promise<void>;
  startRun(): Promise<number>;
  finishRun(
    runId: number,
    result: { status: BackupRunStatus; uploaded: number; failed: number; message?: string },
  ): Promise<void>;
};

/** 用到的最小資料庫介面（expo-sqlite 的 SQLiteDatabase 符合）。 */
export type RecordsDb = {
  getAllAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T[]>;
  runAsync(sql: string, ...params: (string | number | null)[]): Promise<{ lastInsertRowId: number }>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
};

export function createSqliteBackupRecords(db: RecordsDb): BackupRecords {
  return {
    async allAlbumLinks() {
      const rows = await db.getAllAsync<{ album_id: string; photos_album_id: string }>(
        'SELECT album_id, photos_album_id FROM photos_albums',
      );
      return new Map(rows.map((row) => [row.album_id, row.photos_album_id]));
    },

    async saveAlbumLink(albumId, photosAlbumId, title) {
      await db.withTransactionAsync(async () => {
        await db.runAsync(
          'DELETE FROM backed_up_assets WHERE album_id = ? AND EXISTS ' +
            '(SELECT 1 FROM photos_albums WHERE album_id = ? AND photos_album_id <> ?)',
          albumId,
          albumId,
          photosAlbumId,
        );
        await db.runAsync(
          'INSERT OR REPLACE INTO photos_albums (album_id, photos_album_id, title, linked_at) VALUES (?, ?, ?, ?)',
          albumId,
          photosAlbumId,
          title,
          Date.now(),
        );
      });
    },

    async uploadedAssetIds(albumId) {
      const rows = await db.getAllAsync<{ asset_id: string }>(
        'SELECT asset_id FROM backed_up_assets WHERE album_id = ?',
        albumId,
      );
      return new Set(rows.map((row) => row.asset_id));
    },

    async backedUpCounts() {
      const rows = await db.getAllAsync<{ album_id: string; count: number }>(
        "SELECT album_id, COUNT(*) AS count FROM backed_up_assets WHERE asset_id NOT LIKE '%#live' GROUP BY album_id",
      );
      return new Map(rows.map((row) => [row.album_id, row.count]));
    },

    async markUploaded(albumId, assetId, mediaItemId) {
      await db.runAsync(
        'INSERT OR REPLACE INTO backed_up_assets (album_id, asset_id, media_item_id, uploaded_at) VALUES (?, ?, ?, ?)',
        albumId,
        assetId,
        mediaItemId,
        Date.now(),
      );
    },

    async savePendingUploads(albumId, items) {
      if (items.length === 0) return;
      await db.withTransactionAsync(async () => {
        for (const item of items) {
          await db.runAsync(
            'INSERT OR REPLACE INTO pending_uploads (album_id, asset_id, upload_token, file_name, created_at) VALUES (?, ?, ?, ?, ?)',
            albumId,
            item.assetId,
            item.uploadToken,
            item.fileName,
            item.createdAt,
          );
        }
      });
    },

    async pendingUploads(albumId) {
      const rows = await db.getAllAsync<{ asset_id: string; upload_token: string; file_name: string; created_at: number }>(
        'SELECT asset_id, upload_token, file_name, created_at FROM pending_uploads WHERE album_id = ?',
        albumId,
      );
      return rows.map((row) => ({
        assetId: row.asset_id,
        uploadToken: row.upload_token,
        fileName: row.file_name,
        createdAt: row.created_at,
      }));
    },

    async removePendingUploads(albumId, assetIds) {
      if (assetIds.length === 0) return;
      await db.withTransactionAsync(async () => {
        for (const assetId of assetIds) {
          await db.runAsync('DELETE FROM pending_uploads WHERE album_id = ? AND asset_id = ?', albumId, assetId);
        }
      });
    },

    async startRun() {
      const result = await db.runAsync(
        "INSERT INTO backup_runs (started_at, status) VALUES (?, 'running')",
        Date.now(),
      );
      return result.lastInsertRowId;
    },

    async finishRun(runId, { status, uploaded, failed, message }) {
      await db.runAsync(
        'UPDATE backup_runs SET finished_at = ?, status = ?, uploaded = ?, failed = ?, message = ? WHERE id = ?',
        Date.now(),
        status,
        uploaded,
        failed,
        message ?? null,
        runId,
      );
    },
  };
}
