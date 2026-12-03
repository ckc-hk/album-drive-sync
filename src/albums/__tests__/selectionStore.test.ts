import { type SelectionDb, createSqliteSelectionStore } from '../selectionStore';

type Row = { album_id: string; title: string };

/** 只模擬 selected_albums 一張表的假資料庫，用來驗證 store 的讀寫行為。 */
function createFakeDb(initial: Row[] = []) {
  let rows: Row[] = [...initial];
  let transactions = 0;
  const db: SelectionDb = {
    async getAllAsync<T>() {
      return rows.map((row) => ({ ...row })) as T[];
    },
    async runAsync(sql: string, ...params: (string | number)[]) {
      if (sql.startsWith('DELETE')) rows = [];
      if (sql.startsWith('INSERT')) rows = [...rows, { album_id: String(params[0]), title: String(params[1]) }];
    },
    async withTransactionAsync(task: () => Promise<void>) {
      transactions += 1;
      const before = rows;
      try {
        await task();
      } catch (error) {
        rows = before;
        throw error;
      }
    },
  };
  return { db, rows: () => rows, transactions: () => transactions };
}

describe('createSqliteSelectionStore', () => {
  it('讀出已儲存的勾選相簿', async () => {
    const fake = createFakeDb([{ album_id: 'a', title: '旅行' }]);

    const selection = await createSqliteSelectionStore(fake.db).load();

    expect(selection).toEqual([{ id: 'a', title: '旅行' }]);
  });

  it('儲存時整批取代舊的勾選，並在同一個交易內完成', async () => {
    const fake = createFakeDb([{ album_id: 'old', title: '舊' }]);
    const store = createSqliteSelectionStore(fake.db);

    await store.save([
      { id: 'a', title: '旅行' },
      { id: 'b', title: '家人' },
    ]);

    expect(fake.rows()).toEqual([
      { album_id: 'a', title: '旅行' },
      { album_id: 'b', title: '家人' },
    ]);
    expect(fake.transactions()).toBe(1);
  });

  it('儲存空清單會清掉所有勾選', async () => {
    const fake = createFakeDb([{ album_id: 'a', title: '旅行' }]);

    await createSqliteSelectionStore(fake.db).save([]);

    expect(fake.rows()).toEqual([]);
  });
});
