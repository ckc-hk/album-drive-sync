// 使用者設定（SQLite settings 表，key/value 文字）。

export type SettingsDb = {
  getFirstAsync<T>(sql: string, ...params: (string | number)[]): Promise<T | null>;
  runAsync(sql: string, ...params: (string | number)[]): Promise<unknown>;
};

export type SettingKey = 'includeVideos' | 'appearance';

export function createSqliteSettingsStore(db: SettingsDb) {
  /** 沒存過時回傳 null */
  async function getString(key: SettingKey): Promise<string | null> {
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
    return row ? row.value : null;
  }

  async function setString(key: SettingKey, value: string): Promise<void> {
    await db.runAsync(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      value,
    );
  }

  return {
    getString,
    setString,

    async getBoolean(key: SettingKey, fallback: boolean): Promise<boolean> {
      const value = await getString(key);
      return value === null ? fallback : value === '1';
    },

    async setBoolean(key: SettingKey, value: boolean): Promise<void> {
      await setString(key, value ? '1' : '0');
    },
  };
}
