import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type SignedInUser, restoreSignIn, signIn, signOut } from '../auth/googleAuth';
import { colors } from './theme';

/** 畫面頂端的 Google 帳號列：顯示登入狀態，提供登入／登出。 */
export function AccountBar() {
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    restoreSignIn()
      .then(setUser)
      .finally(() => setBusy(false));
  }, []);

  const onSignIn = async () => {
    setBusy(true);
    setMessage(null);
    const result = await signIn();
    if (result.kind === 'signedIn') setUser(result.user);
    if (result.kind === 'error') setMessage(result.message);
    setBusy(false);
  };

  const onSignOut = async () => {
    setBusy(true);
    try {
      await signOut();
      setUser(null);
    } catch (error) {
      console.error('[auth] signOut failed', error);
      setMessage('登出失敗');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.bar}>
      <Text style={styles.text} numberOfLines={1}>
        {busy ? '…' : user ? user.email : '尚未登入 Google'}
      </Text>
      {!busy && (
        <Pressable onPress={user ? onSignOut : onSignIn}>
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
