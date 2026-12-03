// 資料庫結構版本。用 SQLite 的 PRAGMA user_version 記錄目前跑到哪一版。
// 只能往後加新版本，不要修改已發佈的舊版本 SQL。

export type Migration = {
  readonly version: number;
  readonly sql: string;
};

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS selected_albums (
        album_id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    // 本機的備份紀錄只是快取，真正的依據是 Drive 檔案上的自訂屬性（每次備份前會核對）
    sql: `
      CREATE TABLE IF NOT EXISTS backed_up_assets (
        album_id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        drive_file_id TEXT NOT NULL,
        uploaded_at INTEGER NOT NULL,
        PRIMARY KEY (album_id, asset_id)
      );
      CREATE TABLE IF NOT EXISTS backup_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at INTEGER NOT NULL,
        finished_at INTEGER,
        status TEXT NOT NULL,
        uploaded INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0,
        message TEXT
      );
    `,
  },
];

export function pendingMigrations(currentVersion: number, migrations: readonly Migration[]): readonly Migration[] {
  return migrations.filter((m) => m.version > currentVersion).sort((a, b) => a.version - b.version);
}
