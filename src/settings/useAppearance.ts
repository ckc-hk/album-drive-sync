import { useCallback, useEffect, useState } from 'react';

import { getDatabase } from '../db/database';
import { type Appearance, parseAppearance } from '../screens/theme';
import { createSqliteSettingsStore } from './settingsStore';

/** 外觀設定（跟隨系統／淺色／深色）：預設跟隨系統，存在本機。 */
export function useAppearance() {
  const [appearance, setAppearance] = useState<Appearance>('system');

  useEffect(() => {
    let cancelled = false;
    getDatabase()
      .then((db) => createSqliteSettingsStore(db).getString('appearance'))
      .then((value) => {
        if (!cancelled) setAppearance(parseAppearance(value));
      })
      .catch((error: unknown) => console.warn('[settings] load appearance failed', error));
    return () => {
      cancelled = true;
    };
  }, []);

  const change = useCallback((value: Appearance) => {
    setAppearance(value);
    getDatabase()
      .then((db) => createSqliteSettingsStore(db).setString('appearance', value))
      .catch((error: unknown) => console.warn('[settings] save appearance failed', error));
  }, []);

  return { appearance, setAppearance: change };
}
