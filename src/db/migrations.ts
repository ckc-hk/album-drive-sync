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
    // （Drive 時期）備份紀錄與執行歷史；backed_up_assets 在 version 3 重建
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
  {
    version: 3,
    // 目的地從 Google Drive 改成 Google 相簿：Drive 時期的上傳紀錄作廢（改為以本機紀錄去重）。
    // photos_albums：iPhone 相簿 → App 在 Google 相簿建立的相簿。
    sql: `
      DROP TABLE IF EXISTS backed_up_assets;
      CREATE TABLE backed_up_assets (
        album_id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        media_item_id TEXT NOT NULL,
        uploaded_at INTEGER NOT NULL,
        PRIMARY KEY (album_id, asset_id)
      );
      CREATE TABLE IF NOT EXISTS photos_albums (
        album_id TEXT PRIMARY KEY NOT NULL,
        photos_album_id TEXT NOT NULL,
        title TEXT NOT NULL,
        linked_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 4,
    // 已上傳、但還沒放進 Google 相簿的照片（upload token 有效一天）；下次開始時先放進相簿，不必重傳
    sql: `
      CREATE TABLE IF NOT EXISTS pending_uploads (
        album_id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        upload_token TEXT NOT NULL,
        file_name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (album_id, asset_id)
      );
    `,
  },
  {
    version: 5,
    // 每天（太平洋時間日期）本機送出的 Google 相簿 API 請求數，用來估算剩餘配額
    sql: `
      CREATE TABLE IF NOT EXISTS api_usage (
        day TEXT PRIMARY KEY NOT NULL,
        requests INTEGER NOT NULL
      );
    `,
  },
  {
    version: 6,
    // 使用者設定（例如「包含影片」）
    sql: `
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
    `,
  },
];

export function pendingMigrations(currentVersion: number, migrations: readonly Migration[]): readonly Migration[] {
  return migrations.filter((m) => m.version > currentVersion).sort((a, b) => a.version - b.version);
}
