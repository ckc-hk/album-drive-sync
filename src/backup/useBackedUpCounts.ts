import { useEffect, useState } from 'react';

import { getDatabase } from '../db/database';
import { createSqliteBackupRecords } from './backupRecords';

const EMPTY: ReadonlyMap<string, number> = new Map();

/** 每個相簿已備份的項目數；refreshKey 改變時重新讀（例如備份結束後） */
export function useBackedUpCounts(refreshKey: unknown): ReadonlyMap<string, number> {
  const [counts, setCounts] = useState(EMPTY);
  useEffect(() => {
    let active = true;
    getDatabase()
      .then((db) => createSqliteBackupRecords(db).backedUpCounts())
      .then((next) => {
        if (active) setCounts(next);
      })
      .catch((error: unknown) => console.warn('[backup] load backed-up counts failed', error));
    return () => {
      active = false;
    };
  }, [refreshKey]);
  return counts;
}
