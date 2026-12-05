import { Text as RNText, type TextProps } from 'react-native';

import { useColors } from './theme';

/** 預設套用主題文字顏色的 Text（深色模式下沒指定顏色的文字才看得見）。 */
export function Text({ style, ...props }: TextProps) {
  const colors = useColors();
  return <RNText {...props} style={[{ color: colors.text }, style]} />;
}
