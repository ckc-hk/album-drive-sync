import { Pressable, StyleSheet, View } from 'react-native';

import type { GoogleAccount } from '../auth/useGoogleAccount';
import { Text } from './ThemedText';
import { type Colors, useThemedStyles } from './theme';

/**
 * 主畫面的帳號提示：只在需要處理時出現（尚未登入、還沒授權 Google 相簿、錯誤訊息）。
 * 帳號資訊與登出放在設定頁。
 */
export function AccountBar({ account, disabled }: { account: GoogleAccount; disabled?: boolean }) {
  const styles = useThemedStyles(createStyles);
  const { user, busy, message } = account;
  if (busy) return null;
  const notice = !user ? '尚未登入 Google' : account.needsPhotosAccess ? '這個帳號還沒授權存取 Google 相簿。' : null;
  if (!notice && !message) return null;
  return (
    <View style={styles.bar}>
      {notice && (
        <View style={styles.row}>
          <Text style={styles.text}>{notice}</Text>
          {!disabled && (
            <Pressable onPress={user ? account.grantPhotosAccess : account.signIn} hitSlop={8}>
              <Text style={styles.action}>{user ? '授權' : '登入'}</Text>
            </Pressable>
          )}
        </View>
      )}
      {message && <Text style={styles.error}>{message}</Text>}
    </View>
  );
}

const createStyles = (colors: Colors) =>
  StyleSheet.create({
    bar: { gap: 4, marginHorizontal: 20, padding: 12, borderRadius: 10, backgroundColor: colors.warningBg },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    text: { flex: 1 },
    action: { color: colors.primary, fontWeight: '600', fontSize: 16 },
    error: { color: colors.danger },
  });
