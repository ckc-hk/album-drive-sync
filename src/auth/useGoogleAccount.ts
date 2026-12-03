import { useCallback, useEffect, useState } from 'react';

import { type SignedInUser, restoreSignIn, signIn, signOut } from './googleAuth';

/** Google 登入狀態（App 層共用：帳號列顯示、備份前檢查）。 */
export function useGoogleAccount() {
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    restoreSignIn()
      .then(setUser)
      .finally(() => setBusy(false));
  }, []);

  const doSignIn = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    const result = await signIn();
    if (result.kind === 'signedIn') setUser(result.user);
    if (result.kind === 'error') setMessage(result.message);
    setBusy(false);
  }, []);

  const doSignOut = useCallback(async () => {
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
  }, []);

  return { user, busy, message, signIn: doSignIn, signOut: doSignOut };
}

export type GoogleAccount = ReturnType<typeof useGoogleAccount>;
