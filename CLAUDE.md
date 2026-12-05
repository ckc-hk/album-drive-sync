# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 溝通語言

**所有回覆、說明、註解、commit 訊息一律使用繁體中文。** 程式碼識別字（變數、函式、類別名稱）維持英文。

## 專案

**相簿備份到 Google 相簿**（建立於 2026-12-03，由 `/new-project` 產生；2026-12-04 目的地從 Google Drive 改為 Google 相簿）

- 點子：一個備份iPhone photo到google drive的應用，重點是可選擇目標相簿，然後同步時也會按相簿開文件夾儲放。不需要自動備份，我手動按開始才會備份一次，最後能在背景也繼續
- 完成條件：在 iPhone 上登入 Google、勾選相簿（選擇會被記住，下次打開還在）、按開始後，照片上傳到 **Google 相簿**中與 iPhone 相簿同名的相簿（App 自己建立；API 不允許加進使用者原有的相簿）；App 切到背景仍繼續上傳；再跑一次時已備份過的照片不重複上傳
- Bundle ID：`app.json` 寫 `com.ckc.albumdrivesync`；**裝到 iPhone 後實際是 `com.ckc.albumdrivesync.GH37Z2693H`**（見下方「Bundle ID」）

iPhone App，使用 **Expo（React Native）+ TypeScript**。開發機是 Windows，沒有 Mac、沒有付費 Apple 開發者帳號。

## 與 AGENTS.md 的關係

`AGENTS.md` 是 `create-expo-app` 產生的官方通用指引，**照做**：先讀 `package.json` 的 `expo` 主版本、查對應版本文件（`https://docs.expo.dev/versions/v<major>.0.0/`、`https://docs.expo.dev/llms.txt`），不憑記憶寫 Expo API；套件一律 `npx expo install`；完成前跑 lint 與 `npx tsc --noEmit`。

**但以下以本檔為準**：AGENTS.md 建議的 `eas build`、`eas submit`、`npx expo run:ios` 在本專案都不能用（沒有 Mac、沒有付費帳號），改用下面的 GitHub Actions + SideStore 流程。

## 環境的硬性限制

| 能做（Windows 本機） | 不能做（交給 GitHub Actions 的 macOS runner） |
|---|---|
| 寫 JS/TS、`npm`、`npx expo start`（Metro） | Xcode、`pod install`、`xcodebuild` |
| `npx expo config --type introspect` 檢查權限設定 | `expo prebuild --platform ios`、編出可安裝的 `.ipa` |
| 單元測試（jest） | iOS 模擬器 |

- **`ios/`、`android/` 不進 git**（CNG：每次由 `app.json` 重新產生）。所有原生設定都透過 `app.json` / config plugin 表達，**不要手改 `ios/` 底下的檔案**，下次 prebuild 會被蓋掉。
- 不使用 EAS Build（免費 Apple ID 不能編實機版）。出安裝包一律用 `.github/workflows/build-ios.yml`，安裝方式見 `docs/SIDESTORE.md`。

## 開發流程

1. **純介面**：可以用 iPhone 上的 Expo Go 掃 QR code 預覽。
2. **凡是牽涉相簿、相機、其他原生權限的功能，一律在 dev build 上測**：Expo Go 無法套用本專案 `app.json` 的權限設定（`Info.plist` 只有重新編譯才會生效，見 Expo Permissions 指南），讀相簿的行為也和正式 App 不同。
   - 跑 workflow 選 `dev` → `gh release download <tag> --dir dist` → 使用者用 Sideloadly 安裝一次 → `npx expo start` → App 連回 Metro 即時更新。
   - Metro 也可以從 Claude 桌面 App 的預覽按鈕啟動（`.claude/launch.json` 的 `metro`，port 8081）：預覽窗格本身沒有畫面可看（App 跑在 iPhone 上），用處是在背景跑 Metro，Claude 能用 `preview_logs` 直接讀 `[…]` 記錄，不必請使用者貼終端機輸出。
   - 只有新增或升級原生套件、修改 `app.json` 的 plugins／權限時，才需要重跑 CI。
3. 要給自己日常用、或離線使用時，跑 `release`。

每次要跑 CI 前，先在本機檢查（Windows 上 `expo prebuild --platform ios` 會被略過，不能用來驗證）：
- `npx expo-doctor`、`npx tsc --noEmit`
- `npx expo config --type introspect --json`，確認 `ios.infoPlist` 有預期的權限 key、`ios.bundleIdentifier` 正確

CI 一次要花 10 分鐘以上，不要拿它當編譯器試錯。

## Bundle ID

- Sideloadly 用免費 Apple ID 簽名時，會在 bundle ID 後面加上 Apple Team ID：`app.json` 的 `com.ckc.albumdrivesync` 裝到 iPhone 後變成 **`com.ckc.albumdrivesync.GH37Z2693H`**（2026-12-04 實測）。
- **所有要綁 bundle ID 的外部設定都填實際值 `com.ckc.albumdrivesync.GH37Z2693H`**：Google Cloud 的 iOS OAuth client、Firebase、Sign in with Apple、推播等。Team ID 欄位填 `GH37Z2693H`。
- `app.json` 的 `ios.bundleIdentifier` **維持 `com.ckc.albumdrivesync`**，不要改成實際值（Sideloadly 會再加一次 Team ID）。
- 程式碼需要 bundle ID 時，執行期用 `expo-application` 的 `Application.applicationId` 讀，不要寫死。
- 不確定時：App 的驗證畫面（初版 `App.tsx`）會印 `[bundle-check] applicationId=…` 到 Metro 記錄，從 `npx expo start` 的終端機讀。換了簽名用的 Apple ID，Team ID 也會變。

## 相簿存取

- 套件：`expo-media-library`。**API 隨 SDK 版本變動很大**（SDK 58 起主 API 是 class-based 的 `Query` / `Album` / `Asset`，舊的 `getAssetsAsync` 移到 `expo-media-library/legacy`）。動手前先查目前安裝版本對應的官方文件，不要憑記憶寫。
- 權限文字寫在 `app.json` 的 plugin 設定：
  ```json
  ["expo-media-library", {
    "photosPermission": "…讀取說明…",
    "savePhotosPermission": "…儲存說明…"
  }]
  ```
  分別產生 `NSPhotoLibraryUsageDescription` 與 `NSPhotoLibraryAddUsageDescription`。不需要寫入相簿時，`savePhotosPermission` 設為 `false`。
- 數萬張照片：一律分頁查詢、只取 metadata，清單用虛擬化元件（例如 FlashList），不要一次載入全部，也不要把圖片轉成 base64。

## 已知坑（附來源）

- 顯示 `ph://` URI 用 **`expo-image`**，不要用 React Native 內建 `<Image>`，否則會出現 `No suitable URL request handler found for ph://…`。（[stream-chat-react-native #2906](https://github.com/GetStream/stream-chat-react-native/issues/2906)）
- 用 `getAssetInfoAsync` 拿到的 `localUri` 直接讀檔可能出現 `NSCocoaErrorDomain` 權限錯誤；需要讀檔案內容時先在 dev build 實測。（[expo/expo #31620](https://github.com/expo/expo/issues/31620)）
- 使用者可能只授權「選取的照片」（`accessPrivileges === 'limited'`），App 必須能處理，並提供重新選取的入口。
- Expo Go 會印出「can no longer provide full access to the media library」：這是預期的，改用 dev build。（[expo/expo #34941](https://github.com/expo/expo/issues/34941)）

## 驗證

- 本機：`npx tsc --noEmit`、`npx expo lint`、jest 單元測試（純函式：日期分組、篩選、排序等邏輯抽出來測）、introspect 檢查權限設定。
- 實機：dev build 上操作主要流程。實機結果只有使用者能回報，完成時要明確列出「已在本機驗證」與「需要你在 iPhone 上確認」的項目。
