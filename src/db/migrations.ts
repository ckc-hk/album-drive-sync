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
];

export function pendingMigrations(currentVersion: number, migrations: readonly Migration[]): readonly Migration[] {
  return migrations.filter((m) => m.version > currentVersion).sort((a, b) => a.version - b.version);
}
