// Google 相簿 API 每日請求數的本機估算（純函式）。
// 實際用量以 Google Cloud 主控台為準；這裡只算本機發出的請求。

import { BATCH_CREATE_MAX_ITEMS } from '../photos/photosClient';

/** Photos Library API：每個 Cloud 專案每天 10,000 次請求 */
export const DAILY_REQUEST_LIMIT = 10_000;

const HOUR_MS = 60 * 60 * 1000;

/** 某年某月第 n 個星期日（UTC 日期的 day of month） */
function nthSunday(year: number, monthIndex: number, n: number): number {
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  return 1 + ((7 - firstWeekday) % 7) + (n - 1) * 7;
}

/**
 * 美國太平洋時間是否在夏令時間：3 月第二個星期日凌晨 2 點（PST）到 11 月第一個星期日凌晨 2 點（PDT）。
 * 不依賴 Intl 時區資料（Hermes 不一定有）。
 */
function isPacificDaylightTime(utcMs: number): boolean {
  const year = new Date(utcMs).getUTCFullYear();
  const start = Date.UTC(year, 2, nthSunday(year, 2, 2), 2) + 8 * HOUR_MS; // 02:00 PST = 10:00 UTC
  const end = Date.UTC(year, 10, nthSunday(year, 10, 1), 2) + 7 * HOUR_MS; // 02:00 PDT = 09:00 UTC
  return utcMs >= start && utcMs < end;
}

/** Google 每日配額的「今天」：太平洋時間的日期（YYYY-MM-DD），午夜重置。 */
export function pacificDayKey(utcMs: number): string {
  const offset = isPacificDaylightTime(utcMs) ? 7 : 8;
  return new Date(utcMs - offset * HOUR_MS).toISOString().slice(0, 10);
}

/**
 * 今天大約還能傳幾張：每張照片 1 次上傳請求，每批（最多 50 張）再 1 次放進相簿。
 * 不含建相簿、查相簿與重試，實際會略少。
 */
export function estimateRemainingPhotos(usedToday: number, batchSize: number): number {
  const perPhoto = 1 + 1 / Math.min(batchSize, BATCH_CREATE_MAX_ITEMS);
  return Math.max(0, Math.floor((DAILY_REQUEST_LIMIT - usedToday) / perPhoto));
}
