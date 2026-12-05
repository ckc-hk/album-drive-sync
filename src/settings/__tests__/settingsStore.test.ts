import { createSqliteSettingsStore, type SettingsDb } from '../settingsStore';

function fakeDb(): SettingsDb {
  const rows = new Map<string, string>();
  return {
    async getFirstAsync<T>(_sql: string, key: string | number) {
      const value = rows.get(String(key));
      return (value === undefined ? null : { value }) as T | null;
    },
    async runAsync(_sql: string, key: string | number, value: string | number) {
      rows.set(String(key), String(value));
    },
  };
}

describe('settingsStore', () => {
  it('沒存過時回傳預設值', async () => {
    const store = createSqliteSettingsStore(fakeDb());

    expect(await store.getBoolean('includeVideos', true)).toBe(true);
    expect(await store.getBoolean('includeVideos', false)).toBe(false);
  });

  it('存了之後讀回同樣的值（可覆寫）', async () => {
    const store = createSqliteSettingsStore(fakeDb());

    await store.setBoolean('includeVideos', false);
    expect(await store.getBoolean('includeVideos', true)).toBe(false);

    await store.setBoolean('includeVideos', true);
    expect(await store.getBoolean('includeVideos', false)).toBe(true);
  });

  it('文字設定：沒存過為 null，存了讀回', async () => {
    const store = createSqliteSettingsStore(fakeDb());

    expect(await store.getString('appearance')).toBeNull();
    await store.setString('appearance', 'dark');
    expect(await store.getString('appearance')).toBe('dark');
  });
});
