import { type SQLiteDatabase, openDatabaseAsync } from 'expo-sqlite';

import { MIGRATIONS, pendingMigrations } from './migrations';

const DATABASE_NAME = 'album-drive-sync.db';

let databasePromise: Promise<SQLiteDatabase> | null = null;

async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  for (const migration of pendingMigrations(current, MIGRATIONS)) {
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(migration.sql);
      // PRAGMA 不能用參數綁定；version 來自程式內常數，不是外部輸入
      await txn.execAsync(`PRAGMA user_version = ${Number(migration.version)}`);
    });
    console.log(`[db] migrated to version ${migration.version}`);
  }
}

async function openAndMigrate(): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync(DATABASE_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL');
  await migrate(db);
  return db;
}

/** 整個 App 共用一個連線；第一次呼叫時開檔並跑 migration。 */
export function getDatabase(): Promise<SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = openAndMigrate().catch((error: unknown) => {
      databasePromise = null; // 讓下次呼叫可以重試
      throw error;
    });
  }
  return databasePromise;
}
