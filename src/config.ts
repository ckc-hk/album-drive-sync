// Google Cloud 的 iOS OAuth client（設定方式見 docs/GOOGLE_SETUP.md）。
// iOS client 沒有 client secret，這兩個值不是機密，可以進 git。
// 綁定的 bundle ID 是 Sideloadly 安裝後的實際值 com.ckc.albumdrivesync.GH37Z2693H。
export const GOOGLE_IOS_CLIENT_ID =
  '115033090918-sgqfcscm42u4rslq7n13300u81hf9ek5.apps.googleusercontent.com';

// 只能存取本 App 建立的檔案與資料夾（非機密範圍）
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

// Drive「我的雲端硬碟」底下的根資料夾，各相簿的資料夾建在它裡面
export const DRIVE_ROOT_FOLDER_NAME = '相簿備份';
