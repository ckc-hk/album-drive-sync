import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getDatabase } from '../db/database';
import { pacificDayKey } from './apiUsage';
import { createSqliteUsageStore } from './usageStore';

type Usage = { readonly day: string; readonly used: number };

async function getStore() {
  return createSqliteUsageStore(await getDatabase());
}

/** 讀今天的用量；失敗時回傳 null（畫面維持原值） */
async function loadUsage(): Promise<Usage | null> {
  const day = pacificDayKey(Date.now());
  try {
    return { day, used: await (await getStore()).get(day) };
  } catch (error) {
    console.warn('[usage] load failed', error);
    return null;
  }
}

/** 今天（太平洋時間）本機送出的 Google 相簿 API 請求數；record() 每送一次請求呼叫一次。 */
export function useApiUsage() {
  const [usage, setUsage] = useState<Usage>(() => ({ day: pacificDayKey(Date.now()), used: 0 }));

  // 開 App、回到前景時重讀（跨過太平洋時間午夜就歸零）
  useEffect(() => {
    let cancelled = false;
    const reload = () =>
      loadUsage().then((loaded) => {
        if (!cancelled && loaded) setUsage(loaded);
      });
    reload();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  const record = useCallback(() => {
    const day = pacificDayKey(Date.now());
    setUsage((prev) => (prev.day === day ? { day, used: prev.used + 1 } : { day, used: 1 }));
    getStore()
      .then((store) => store.add(day, 1))
      .catch((error: unknown) => console.warn('[usage] save failed', error));
  }, []);

  return { usedToday: usage.used, record };
}

export type ApiUsage = ReturnType<typeof useApiUsage>;
