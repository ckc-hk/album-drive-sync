// 把 expo-media-library 的權限回應整理成畫面要用的幾種狀態（純函式）。

export type PhotoAccess =
  | 'loading' // 還沒取得權限資訊
  | 'undetermined' // 可以跳出系統授權視窗
  | 'limited' // 只允許存取選取的照片
  | 'full' // 完整存取
  | 'denied'; // 拒絕且系統不會再問，只能到「設定」開啟

export type PhotoPermissionLike = {
  readonly status: 'granted' | 'denied' | 'undetermined';
  readonly granted: boolean;
  readonly canAskAgain: boolean;
  readonly accessPrivileges?: 'all' | 'limited' | 'none';
};

export function describePhotoAccess(permission: PhotoPermissionLike | null): PhotoAccess {
  if (!permission) return 'loading';
  if (permission.granted) {
    return permission.accessPrivileges === 'limited' ? 'limited' : 'full';
  }
  return permission.canAskAgain ? 'undetermined' : 'denied';
}
