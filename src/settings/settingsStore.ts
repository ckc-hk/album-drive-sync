// 使用者設定（SQLite settings 表，key/value 文字）。

export type SettingsDb = {
  getFirstAsync<T>(sql: string, ...params: (string | number)[]): Promise<T | null>;
  runAsync(sql: string, ...params: (string | number)[]): Promise<unknown>;
};

export type SettingKey = 'includeVideos';

export function createSqliteSettingsStore(db: SettingsDb) {
  return {
    async getBoolean(key: SettingKey, fallback: boolean): Promise<boolean> {
      const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
      return row ? row.value === '1' : fallback;
    },

    async setBoolean(key: SettingKey, value: boolean): Promise<void> {
      await db.runAsync(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key,
        value ? '1' : '0',
      );
    },
  };
}
