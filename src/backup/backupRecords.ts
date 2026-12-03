// 本機備份紀錄（SQLite）。只是快取與歷史：去重的依據是 Drive 上的自訂屬性。

export type BackupRunStatus = 'running' | 'completed' | 'cancelled' | 'failed';

export type BackupRecords = {
  /** 用 Drive 核對結果整批取代某相簿的已備份紀錄 */
  replaceAlbum(albumId: string, uploaded: ReadonlyMap<string, string>): Promise<void>;
  markUploaded(albumId: string, assetId: string, driveFileId: string): Promise<void>;
  countByAlbum(): Promise<ReadonlyMap<string, number>>;
  startRun(): Promise<number>;
  finishRun(
    runId: number,
    result: { status: BackupRunStatus; uploaded: number; failed: number; message?: string },
  ): Promise<void>;
};

/** 用到的最小資料庫介面（expo-sqlite 的 SQLiteDatabase 符合）。 */
export type RecordsDb = {
  getAllAsync<T>(sql: string): Promise<T[]>;
  runAsync(sql: string, ...params: (string | number | null)[]): Promise<{ lastInsertRowId: number }>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
};

export function createSqliteBackupRecords(db: RecordsDb): BackupRecords {
  return {
    async replaceAlbum(albumId, uploaded) {
      const now = Date.now();
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM backed_up_assets WHERE album_id = ?', albumId);
        for (const [assetId, fileId] of uploaded) {
          await db.runAsync(
            'INSERT INTO backed_up_assets (album_id, asset_id, drive_file_id, uploaded_at) VALUES (?, ?, ?, ?)',
            albumId,
            assetId,
            fileId,
            now,
          );
        }
      });
    },

    async markUploaded(albumId, assetId, driveFileId) {
      await db.runAsync(
        'INSERT OR REPLACE INTO backed_up_assets (album_id, asset_id, drive_file_id, uploaded_at) VALUES (?, ?, ?, ?)',
        albumId,
        assetId,
        driveFileId,
        Date.now(),
      );
    },

    async countByAlbum() {
      const rows = await db.getAllAsync<{ album_id: string; n: number }>(
        'SELECT album_id, COUNT(*) AS n FROM backed_up_assets GROUP BY album_id',
      );
      return new Map(rows.map((row) => [row.album_id, row.n]));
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
