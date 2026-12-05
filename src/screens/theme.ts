// 淺色／深色主題。顏色全部由這裡提供，畫面用 useColors() 或 useThemedStyles() 取用。

import { createContext, useContext, useMemo } from 'react';

export type ColorScheme = 'light' | 'dark';
/** 使用者在設定頁選的外觀 */
export type Appearance = 'system' | 'light' | 'dark';

const lightColors = {
  background: '#fff',
  text: '#111',
  primary: '#1a73e8',
  onPrimary: '#fff',
  muted: '#666',
  border: '#d0d7de',
  pressed: '#f3f4f6',
  danger: '#cf222e',
  warningBg: '#fff8c5',
};

export type Colors = Readonly<typeof lightColors>;

const darkColors: Colors = {
  background: '#000',
  text: '#f2f2f7',
  primary: '#5a9cff',
  onPrimary: '#fff',
  muted: '#9a9aa0',
  border: '#3a3a3c',
  pressed: '#1c1c1e',
  danger: '#ff6b6b',
  warningBg: '#3a3000',
};

export function colorsFor(scheme: ColorScheme): Colors {
  return scheme === 'dark' ? darkColors : lightColors;
}

/** system 時跟隨 iOS（讀不到當淺色） */
export function resolveScheme(appearance: Appearance, system: string | null | undefined): ColorScheme {
  if (appearance !== 'system') return appearance;
  return system === 'dark' ? 'dark' : 'light';
}

export function parseAppearance(value: string | null): Appearance {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export const ThemeContext = createContext<Colors>(lightColors);

export function useColors(): Colors {
  return useContext(ThemeContext);
}

/** 依目前主題產生樣式；factory 請定義在元件外（才不會每次重算） */
export function useThemedStyles<T>(factory: (colors: Colors) => T): T {
  const colors = useColors();
  return useMemo(() => factory(colors), [colors, factory]);
}
