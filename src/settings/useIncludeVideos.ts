import { useCallback, useEffect, useState } from 'react';

import { getDatabase } from '../db/database';
import { createSqliteSettingsStore } from './settingsStore';

const DEFAULT_INCLUDE_VIDEOS = true;

/** 「包含影片」開關：預設開啟，存在本機，下次打開還在。只控制一般影片（Live Photo 的短片一律備份）。 */
export function useIncludeVideos() {
  const [includeVideos, setIncludeVideos] = useState(DEFAULT_INCLUDE_VIDEOS);

  useEffect(() => {
    let cancelled = false;
    getDatabase()
      .then((db) => createSqliteSettingsStore(db).getBoolean('includeVideos', DEFAULT_INCLUDE_VIDEOS))
      .then((value) => {
        if (!cancelled) setIncludeVideos(value);
      })
      .catch((error: unknown) => console.warn('[settings] load includeVideos failed', error));
    return () => {
      cancelled = true;
    };
  }, []);

  const change = useCallback((value: boolean) => {
    setIncludeVideos(value);
    getDatabase()
      .then((db) => createSqliteSettingsStore(db).setBoolean('includeVideos', value))
      .catch((error: unknown) => console.warn('[settings] save includeVideos failed', error));
  }, []);

  return { includeVideos, setIncludeVideos: change };
}
