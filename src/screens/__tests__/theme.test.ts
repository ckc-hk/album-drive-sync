import { colorsFor, parseAppearance, resolveScheme } from '../theme';

describe('resolveScheme', () => {
  it('跟隨系統：系統是深色就用深色，其他（含讀不到）用淺色', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('system', undefined)).toBe('light');
  });

  it('指定淺色或深色時不管系統', () => {
    expect(resolveScheme('dark', 'light')).toBe('dark');
    expect(resolveScheme('light', 'dark')).toBe('light');
  });
});

describe('parseAppearance', () => {
  it('認得的值照用，其他（沒存過、舊資料）當跟隨系統', () => {
    expect(parseAppearance('dark')).toBe('dark');
    expect(parseAppearance('light')).toBe('light');
    expect(parseAppearance('system')).toBe('system');
    expect(parseAppearance(null)).toBe('system');
    expect(parseAppearance('purple')).toBe('system');
  });
});

describe('colorsFor', () => {
  it('兩套色表有相同的顏色名稱，背景與文字不同', () => {
    expect(Object.keys(colorsFor('dark')).sort()).toEqual(Object.keys(colorsFor('light')).sort());
    expect(colorsFor('dark').background).not.toBe(colorsFor('light').background);
    expect(colorsFor('dark').text).not.toBe(colorsFor('light').text);
  });
});
