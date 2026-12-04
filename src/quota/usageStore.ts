// 每日 API 請求數（SQLite）。day 為太平洋時間日期（見 pacificDayKey）。

export type UsageDb = {
  getFirstAsync<T>(sql: string, ...params: (string | number)[]): Promise<T | null>;
  runAsync(sql: string, ...params: (string | number)[]): Promise<unknown>;
};

export function createSqliteUsageStore(db: UsageDb) {
  return {
    async get(day: string): Promise<number> {
      const row = await db.getFirstAsync<{ requests: number }>('SELECT requests FROM api_usage WHERE day = ?', day);
      return row?.requests ?? 0;
    },

    async add(day: string, count: number): Promise<void> {
      await db.runAsync(
        'INSERT INTO api_usage (day, requests) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET requests = requests + excluded.requests',
        day,
        count,
      );
    },
  };
}
