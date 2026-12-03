import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { GoogleAccount } from '../auth/useGoogleAccount';
import { colors } from './theme';

/** 畫面頂端的 Google 帳號列：顯示登入狀態，提供登入／登出。 */
export function AccountBar({ account, disabled }: { account: GoogleAccount; disabled?: boolean }) {
  const { user, busy, message } = account;
  return (
    <View style={styles.bar}>
      <Text style={styles.text} numberOfLines={1}>
        {busy ? '…' : user ? user.email : '尚未登入 Google'}
      </Text>
      {!busy && !disabled && (
        <Pressable onPress={user ? account.signOut : account.signIn}>
          <Text style={styles.action}>{user ? '登出' : '登入'}</Text>
        </Pressable>
      )}
      {message && <Text style={styles.error}>{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingHorizontal: 20 },
  text: { flex: 1, color: colors.muted },
  action: { color: colors.primary, fontWeight: '600', fontSize: 16 },
  error: { width: '100%', color: colors.danger },
});
