// 辨識「按年月自動建立」的相簿名稱（例如 2024-05、2024年5月、May 2024、2024），純函式。

export type DatedTitle = {
  readonly year: number;
  /** 只有年份時為 null */
  readonly month: number | null;
};

const MIN_YEAR = 1900;
const MAX_YEAR = 2199;

const ENGLISH_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const NUMERIC_PATTERNS: readonly RegExp[] = [
  /^(\d{4})\s*[-/._]\s*(\d{1,2})$/, // 2024-05、2024/5、2024.05、2024_05
  /^(\d{4})(\d{2})$/, // 202405
  /^(\d{4})\s*年\s*(\d{1,2})\s*月$/, // 2024年5月
  /^(\d{4})\s*年?$/, // 2024、2024年
];

const MONTH_NAME = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const NAME_FIRST = new RegExp(`^${MONTH_NAME}\\s+(\\d{4})$`, 'i'); // May 2024
const YEAR_FIRST = new RegExp(`^(\\d{4})\\s+${MONTH_NAME}$`, 'i'); // 2024 Sep

function build(year: number, month: number | null): DatedTitle | null {
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (month !== null && (month < 1 || month > 12)) return null;
  return { year, month };
}

function monthFromName(name: string): number {
  return ENGLISH_MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
}

/** 全形轉半形（NFKC），去掉看不見的格式字元（零寬空白、方向標記等）。 */
function normalizeTitle(title: string): string {
  return title
    .normalize('NFKC')
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, '')
    .trim();
}

export function parseDatedTitle(title: string): DatedTitle | null {
  const text = normalizeTitle(title);

  for (const pattern of NUMERIC_PATTERNS) {
    const match = pattern.exec(text);
    if (match) return build(Number(match[1]), match[2] === undefined ? null : Number(match[2]));
  }

  const nameFirst = NAME_FIRST.exec(text);
  if (nameFirst) return build(Number(nameFirst[2]), monthFromName(nameFirst[1]));

  const yearFirst = YEAR_FIRST.exec(text);
  if (yearFirst) return build(Number(yearFirst[1]), monthFromName(yearFirst[2]));

  return null;
}

/** 新的在前；同一年中「只有年份」的排在各月份前面。 */
export function compareDatedTitles(a: DatedTitle, b: DatedTitle): number {
  if (a.year !== b.year) return b.year - a.year;
  const monthA = a.month ?? 13;
  const monthB = b.month ?? 13;
  return monthB - monthA;
}
