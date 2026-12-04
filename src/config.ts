// Google Cloud 的 iOS OAuth client（設定方式見 docs/GOOGLE_SETUP.md）。
// iOS client 沒有 client secret，這兩個值不是機密，可以進 git。
// 綁定的 bundle ID 是 Sideloadly 安裝後的實際值 com.ckc.albumdrivesync.GH37Z2693H。
export const GOOGLE_IOS_CLIENT_ID =
  '115033090918-sgqfcscm42u4rslq7n13300u81hf9ek5.apps.googleusercontent.com';

// Google 相簿：只能新增（建相簿、上傳），以及讀回本 App 建立的相簿與照片。
// 2025-03-31 起 Library API 只剩這類 scope，看不到使用者自己的相簿。
export const PHOTOS_APPEND_SCOPE = 'https://www.googleapis.com/auth/photoslibrary.appendonly';
export const PHOTOS_READ_APP_CREATED_SCOPE = 'https://www.googleapis.com/auth/photoslibrary.readonly.appcreateddata';

export const GOOGLE_SCOPES: readonly string[] = [PHOTOS_APPEND_SCOPE, PHOTOS_READ_APP_CREATED_SCOPE];
