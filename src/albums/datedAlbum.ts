// 辨識「按年月／日期自動建立」的相簿名稱，純函式。
// 例：2024-05、2024年5月、May 2024、2024、2006 年 1月 照片串流、2004年7月13日、2012年4月8日 (2)

export type DatedTitle = {
  readonly year: number;
  /** 只有年份時為 null */
  readonly month: number | null;
  /** 有日期時才有 */
  readonly day?: number;
};

const MIN_YEAR = 1900;
const MAX_YEAR = 2199;

const ENGLISH_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** 名稱尾巴可以忽略的部分：同名相簿的編號「(2)」、iCloud「照片串流」 */
const IGNORED_SUFFIXES: readonly RegExp[] = [/\s*\(\d+\)$/, /\s*照片串流$/, /\s*photo\s*stream$/i];

/** 擷取群組依序為 年、月、日；月、日可省略 */
const NUMERIC_PATTERNS: readonly RegExp[] = [
  /^(\d{4})\s*[-/._]\s*(\d{1,2})(?:\s*[-/._]\s*(\d{1,2}))?$/, // 2024-05、2024/5/3、2024.05
  /^(\d{4})(\d{2})$/, // 202405
  /^(\d{4})\s*年\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?$/, // 2024年5月、2024年5月3日
  /^(\d{4})\s*年?$/, // 2024、2024年
];

const MONTH_NAME = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const NAME_FIRST = new RegExp(`^${MONTH_NAME}\\s+(\\d{4})$`, 'i'); // May 2024
const YEAR_FIRST = new RegExp(`^(\\d{4})\\s+${MONTH_NAME}$`, 'i'); // 2024 Sep

function isValidDay(year: number, month: number, day: number): boolean {
  return day >= 1 && new Date(Date.UTC(year, month - 1, day)).getUTCMonth() === month - 1;
}

function build(year: number, month: number | null, day?: number): DatedTitle | null {
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (month !== null && (month < 1 || month > 12)) return null;
  if (day === undefined) return { year, month };
  if (month === null || !isValidDay(year, month, day)) return null;
  return { year, month, day };
}

function monthFromName(name: string): number {
  return ENGLISH_MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
}

/** 全形轉半形（NFKC），去掉看不見的格式字元（零寬空白、方向標記等）與可忽略的尾巴。 */
function normalizeTitle(title: string): string {
  const cleaned = title
    .normalize('NFKC')
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, '')
    .trim();
  return IGNORED_SUFFIXES.reduce((text, suffix) => text.replace(suffix, '').trim(), cleaned);
}

const optionalNumber = (value: string | undefined) => (value === undefined ? undefined : Number(value));

export function parseDatedTitle(title: string): DatedTitle | null {
  const text = normalizeTitle(title);

  for (const pattern of NUMERIC_PATTERNS) {
    const match = pattern.exec(text);
    if (match) return build(Number(match[1]), optionalNumber(match[2]) ?? null, optionalNumber(match[3]));
  }

  const nameFirst = NAME_FIRST.exec(text);
  if (nameFirst) return build(Number(nameFirst[2]), monthFromName(nameFirst[1]));

  const yearFirst = YEAR_FIRST.exec(text);
  if (yearFirst) return build(Number(yearFirst[1]), monthFromName(yearFirst[2]));

  return null;
}

/** 新的在前；同一年中「只有年份」的排在各月份前面，同一月中「整月」的排在各日期前面。 */
export function compareDatedTitles(a: DatedTitle, b: DatedTitle): number {
  if (a.year !== b.year) return b.year - a.year;
  const monthA = a.month ?? 13;
  const monthB = b.month ?? 13;
  if (monthA !== monthB) return monthB - monthA;
  return (b.day ?? 32) - (a.day ?? 32);
}
