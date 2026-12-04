import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  isNoSavedCredentialFoundResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';

import { GOOGLE_IOS_CLIENT_ID, GOOGLE_SCOPES } from '../config';

export type SignedInUser = {
  readonly email: string;
  readonly name: string | null;
  readonly grantedScopes: readonly string[];
};

export type SignInResult =
  | { readonly kind: 'signedIn'; readonly user: SignedInUser }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'error'; readonly message: string };

let configured = false;

export function configureGoogleSignIn(): void {
  if (configured) return;
  GoogleSignin.configure({
    iosClientId: GOOGLE_IOS_CLIENT_ID,
    scopes: [...GOOGLE_SCOPES],
  });
  configured = true;
}

function toSignedInUser(user: {
  user: { email: string; name: string | null };
  scopes: string[];
}): SignedInUser {
  return {
    email: user.user.email,
    name: user.user.name,
    grantedScopes: [...user.scopes],
  };
}

function describeError(error: unknown): string {
  if (isErrorWithCode(error)) {
    if (error.code === statusCodes.IN_PROGRESS) return '登入進行中，請稍候';
    return `登入失敗（${error.code}）：${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export async function signIn(): Promise<SignInResult> {
  configureGoogleSignIn();
  try {
    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response)) return { kind: 'cancelled' };
    return { kind: 'signedIn', user: toSignedInUser(response.data) };
  } catch (error) {
    console.error('[auth] signIn failed', error);
    return { kind: 'error', message: describeError(error) };
  }
}

/** App 啟動時呼叫：有之前的登入就不跳畫面直接恢復，沒有就回傳 null。 */
export async function restoreSignIn(): Promise<SignedInUser | null> {
  configureGoogleSignIn();
  try {
    const response = await GoogleSignin.signInSilently();
    if (isNoSavedCredentialFoundResponse(response)) return null;
    return toSignedInUser(response.data);
  } catch (error) {
    // refresh token 失效（Testing 狀態 7 天）等情況：當作未登入，讓使用者重新登入
    console.warn('[auth] restoreSignIn failed', error);
    return null;
  }
}

export async function signOut(): Promise<void> {
  configureGoogleSignIn();
  await GoogleSignin.signOut();
}

/** 取得可用的 access token；iOS 上過期前會自動換新。 */
export async function getAccessToken(): Promise<string> {
  configureGoogleSignIn();
  const { accessToken } = await GoogleSignin.getTokens();
  return accessToken;
}

/** 之前用舊版（Drive）登入的帳號沒有 Google 相簿的授權，需要補授權。 */
export function missingScopes(user: SignedInUser): readonly string[] {
  return GOOGLE_SCOPES.filter((scope) => !user.grantedScopes.includes(scope));
}

/** 補要缺少的授權（會跳出 Google 同意畫面）；使用者取消時回傳 cancelled。 */
export async function grantMissingScopes(user: SignedInUser): Promise<SignInResult> {
  configureGoogleSignIn();
  try {
    const response = await GoogleSignin.addScopes({ scopes: [...missingScopes(user)] });
    if (!response || isCancelledResponse(response)) return { kind: 'cancelled' };
    return { kind: 'signedIn', user: toSignedInUser(response.data) };
  } catch (error) {
    console.error('[auth] addScopes failed', error);
    return { kind: 'error', message: describeError(error) };
  }
}
