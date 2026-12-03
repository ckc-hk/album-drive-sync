import { MIGRATIONS, pendingMigrations } from '../migrations';

describe('pendingMigrations', () => {
  const migrations = [
    { version: 1, sql: 'A' },
    { version: 2, sql: 'B' },
    { version: 3, sql: 'C' },
  ];

  it('新資料庫（version 0）要跑全部', () => {
    expect(pendingMigrations(0, migrations).map((m) => m.version)).toEqual([1, 2, 3]);
  });

  it('只跑比目前版本新的', () => {
    expect(pendingMigrations(2, migrations).map((m) => m.version)).toEqual([3]);
  });

  it('已是最新就不跑', () => {
    expect(pendingMigrations(3, migrations)).toEqual([]);
  });

  it('不論傳入順序，都依版本由小到大', () => {
    const shuffled = [migrations[2], migrations[0], migrations[1]];

    expect(pendingMigrations(0, shuffled).map((m) => m.version)).toEqual([1, 2, 3]);
  });
});

describe('MIGRATIONS', () => {
  it('版本號從 1 開始連續遞增', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, index) => index + 1));
  });
});
