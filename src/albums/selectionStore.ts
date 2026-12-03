// 勾選了哪些相簿：存在 SQLite，App 重開後還在。

export type SelectedAlbum = {
  readonly id: string;
  /** 勾選當下的相簿名稱；相簿之後被刪除時，仍能顯示「找不到某某相簿」。 */
  readonly title: string;
};

export type SelectionStore = {
  load(): Promise<readonly SelectedAlbum[]>;
  /** 用新的清單整批取代舊的勾選。 */
  save(albums: readonly SelectedAlbum[]): Promise<void>;
};

/** store 用到的最小資料庫介面（expo-sqlite 的 SQLiteDatabase 符合），方便測試時替換。 */
export type SelectionDb = {
  getAllAsync<T>(sql: string): Promise<T[]>;
  runAsync(sql: string, ...params: (string | number)[]): Promise<unknown>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
};

type SelectedAlbumRow = { album_id: string; title: string };

export function createSqliteSelectionStore(db: SelectionDb): SelectionStore {
  return {
    async load() {
      const rows = await db.getAllAsync<SelectedAlbumRow>(
        'SELECT album_id, title FROM selected_albums ORDER BY rowid',
      );
      return rows.map((row) => ({ id: row.album_id, title: row.title }));
    },

    async save(albums) {
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM selected_albums');
        for (const album of albums) {
          await db.runAsync('INSERT INTO selected_albums (album_id, title) VALUES (?, ?)', album.id, album.title);
        }
      });
    },
  };
}
