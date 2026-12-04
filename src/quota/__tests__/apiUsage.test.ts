import { DAILY_REQUEST_LIMIT, estimateRemainingPhotos, pacificDayKey } from '../apiUsage';

const at = (iso: string) => Date.parse(iso);

describe('pacificDayKey（Google 每日配額在太平洋時間午夜重置）', () => {
  it.each([
    // 冬令（PST，UTC-8）
    ['2026-12-05T07:59:00Z', '2026-12-04'],
    ['2026-12-05T08:00:00Z', '2026-12-05'],
    // 夏令（PDT，UTC-7）
    ['2026-07-01T06:59:00Z', '2026-06-30'],
    ['2026-07-01T07:00:00Z', '2026-07-01'],
    // 2026-03-08 凌晨 2 點開始夏令：當天仍以 PST 計算午夜
    ['2026-03-08T07:30:00Z', '2026-03-07'],
    ['2026-03-08T08:00:00Z', '2026-03-08'],
    // 2026-11-01 凌晨 2 點結束夏令
    ['2026-11-01T06:30:00Z', '2026-10-31'],
    ['2026-11-01T07:00:00Z', '2026-11-01'],
    ['2026-11-02T07:30:00Z', '2026-11-01'],
    ['2026-11-02T08:00:00Z', '2026-11-02'],
    // 跨年
    ['2027-01-01T07:59:00Z', '2026-12-31'],
  ])('%s → %s', (iso, expected) => {
    expect(pacificDayKey(at(iso))).toBe(expected);
  });
});

describe('estimateRemainingPhotos', () => {
  it('每張照片約 1 次上傳請求，每批再 1 次放進相簿', () => {
    expect(estimateRemainingPhotos(0, 25)).toBe(Math.floor(DAILY_REQUEST_LIMIT / (1 + 1 / 25)));
  });

  it('扣掉今天已用的請求數', () => {
    expect(estimateRemainingPhotos(9_480, 25)).toBe(500);
  });

  it('用完或超過時為 0', () => {
    expect(estimateRemainingPhotos(DAILY_REQUEST_LIMIT, 25)).toBe(0);
    expect(estimateRemainingPhotos(DAILY_REQUEST_LIMIT + 50, 25)).toBe(0);
  });

  it('批次超過 50 張時，放進相簿仍以每 50 張一次計算', () => {
    expect(estimateRemainingPhotos(0, 100)).toBe(Math.floor(DAILY_REQUEST_LIMIT / (1 + 1 / 50)));
  });
});
