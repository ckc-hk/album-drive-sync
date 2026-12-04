import { useCallback, useEffect, useState } from 'react';

import { type SignedInUser, grantMissingScopes, missingScopes, restoreSignIn, signIn, signOut } from './googleAuth';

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

  /** 舊版（Drive）登入的帳號補要 Google 相簿授權 */
  const grantPhotosAccess = useCallback(async () => {
    if (!user) return;
    setBusy(true);
    setMessage(null);
    const result = await grantMissingScopes(user);
    if (result.kind === 'signedIn') setUser(result.user);
    if (result.kind === 'error') setMessage(result.message);
    if (result.kind === 'cancelled') setMessage('沒有授權 Google 相簿，無法開始備份。');
    setBusy(false);
  }, [user]);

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

  const needsPhotosAccess = user !== null && missingScopes(user).length > 0;

  return { user, busy, message, needsPhotosAccess, signIn: doSignIn, signOut: doSignOut, grantPhotosAccess };
}

export type GoogleAccount = ReturnType<typeof useGoogleAccount>;
