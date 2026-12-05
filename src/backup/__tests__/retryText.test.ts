import { retryText } from '../retryText';

describe('retryText', () => {
  it('顯示剩下的秒數（無條件進位）', () => {
    expect(retryText(30_000, 0)).toBe('Google 要求稍候或網路中斷，30 秒後自動重試…');
    expect(retryText(30_000, 29_500)).toBe('Google 要求稍候或網路中斷，1 秒後自動重試…');
  });

  it('時間到了顯示重試中', () => {
    expect(retryText(30_000, 30_000)).toBe('重試中…');
    expect(retryText(30_000, 31_000)).toBe('重試中…');
  });
});
