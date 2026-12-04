import { compareDatedTitles, parseDatedTitle } from '../datedAlbum';

describe('parseDatedTitle', () => {
  it.each([
    ['2024-05', { year: 2024, month: 5 }],
    ['2024/5', { year: 2024, month: 5 }],
    ['2024.05', { year: 2024, month: 5 }],
    ['2024_05', { year: 2024, month: 5 }],
    ['202405', { year: 2024, month: 5 }],
    ['2024年5月', { year: 2024, month: 5 }],
    ['2024 年 05 月', { year: 2024, month: 5 }],
    ['2024-12', { year: 2024, month: 12 }],
    ['May 2024', { year: 2024, month: 5 }],
    ['2024 Sep', { year: 2024, month: 9 }],
    ['2024', { year: 2024, month: null }],
    ['2024年', { year: 2024, month: null }],
    [' 2024-05 ', { year: 2024, month: 5 }],
    ['２０２４年５月', { year: 2024, month: 5 }], // 全形數字
    ['2024年5月​', { year: 2024, month: 5 }], // 看不見的字元
    ['‎2024年5月', { year: 2024, month: 5 }],
    ['2024年5月 ', { year: 2024, month: 5 }], // 不換行空白
    ['2006 年 1月 照片串流', { year: 2006, month: 1 }], // iCloud 照片串流
    ['May 2012 Photo Stream', { year: 2012, month: 5 }],
    ['2004年7月13日', { year: 2004, month: 7, day: 13 }],
    ['2012年4月8日 (2)', { year: 2012, month: 4, day: 8 }], // 同名相簿的編號
    ['2024-05 (1)', { year: 2024, month: 5 }],
    ['2024-05-03', { year: 2024, month: 5, day: 3 }],
  ])('「%s」是年月相簿', (title, expected) => {
    expect(parseDatedTitle(title)).toEqual(expected);
  });

  it.each(['Star', '旅行 2024', '2024-13', '2024-00', '12345', '1899', 'IMG_2024', '2024-05-03 生日', 'Recents', 'Undefined', '2024年2月30日'])(
    '「%s」不是年月相簿',
    (title) => {
      expect(parseDatedTitle(title)).toBeNull();
    },
  );
});

describe('compareDatedTitles', () => {
  const sort = (titles: string[]) =>
    [...titles].sort((a, b) => compareDatedTitles(parseDatedTitle(a)!, parseDatedTitle(b)!));

  it('新的排前面', () => {
    expect(sort(['2023-01', '2024-05', '2024-01'])).toEqual(['2024-05', '2024-01', '2023-01']);
  });

  it('同月份裡，整月的相簿在前，有日期的依日期新到舊', () => {
    expect(sort(['2012年4月8日', '2012 年 4月 照片串流', '2012年4月12日', '2012年5月1日'])).toEqual([
      '2012年5月1日',
      '2012 年 4月 照片串流',
      '2012年4月12日',
      '2012年4月8日',
    ]);
  });

  it('只有年份的排在該年各月份前面', () => {
    expect(sort(['2024-03', '2024', '2023-12'])).toEqual(['2024', '2024-03', '2023-12']);
  });
});
