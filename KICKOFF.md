# 開工說明（由 /new-project 產生，開完第一個 session 後可刪除）

這是 `/new-project` 建好的 ios-app 專案（Expo SDK 58 + TypeScript）。

## 目前狀態（2026-12-03）
- 已裝 `expo-media-library`、`expo-image`、`expo-dev-client`。
- `app.json`：bundle ID `com.ckc.albumdrivesync`、`expo.name` = `AlbumDriveSync`（英文，避免 Xcode scheme 名稱出錯）、顯示名「相簿備份」、只宣告讀取相簿權限（`savePhotosPermission: false`）。
- `npx tsc --noEmit` 通過；`expo config --type introspect` 確認 Info.plist 權限正確。
- Windows 上 `expo prebuild --platform ios` 會被 Expo 拒絕，prebuild 只在 CI 跑。
- `.github/workflows/build-ios.yml` **從未實際跑過**。repo 尚未推上 GitHub（決定先用公開 repo，完成後可能轉私有）。
- create-expo-app 做了 Initial commit；模板檔案與套件安裝尚未 commit。

## 點子（使用者原文）
一個備份iPhone photo到google drive的應用，重點是可選擇目標相簿，然後同步時也會按相簿開文件夾儲放。不需要自動備份，我手動按開始才會備份一次，最後能在背景也繼續。

## 完成條件
在 iPhone 上登入 Google、勾選相簿（選擇會被記住，下次打開還在）、按開始後，照片上傳到 Drive 中與相簿同名的資料夾；App 切到背景仍繼續上傳；再跑一次時已備份過的照片不重複上傳。

## 請 Claude 做的事
先讀 `CLAUDE.md`（以及它提到的 `AGENTS.md`、`docs/SIDESTORE.md`），然後用 `/plan` 提出實作計畫，等使用者明確確認後才動手。

1. **第一階段只驗證建置流程，不寫功能**：commit 目前的骨架 → 推到使用者的公開 GitHub repo（建 repo 與 push 前先問）→ 跑 workflow 的 `dev` profile → 使用者用 SideStore 安裝 → 確認空白 App 能打開並連回 Windows 上的 Metro。workflow 失敗就修 workflow。跑通後把結果回填到 `~/.claude/skills/new-project/templates/ios-app/TEMPLATE.md` 的「已驗證」段落，模板 workflow 有修正也同步回去。
2. 計畫中要先查證並明列這些風險，給出選擇與建議，不憑記憶下結論（依 AGENTS.md 先查 SDK 58 文件）：
   - **Google 登入**：iOS OAuth client 綁定 bundle ID，而 SideStore 安裝時可能改寫 bundle ID；評估哪種登入方式（原生 Google Sign-In、`expo-auth-session` 瀏覽器流程、其他）在自簽 App 上可行，以及 Drive scope（`drive.file` vs 較廣 scope、未驗證 App 的測試使用者設定）。
   - **背景上傳**：iOS 背景執行限制；評估以 `URLSession` background session 為基礎的上傳（Expo 是否有對應 API，或需自寫 native module / config plugin），以及 App 被系統終止後的續傳。
   - **去重與續傳**：「已備份」紀錄（asset id → Drive file id）、Drive 端同名資料夾的建立與查找、同一張照片在多個相簿時的處理。
   - 原圖讀取（HEIC、Live Photo、影片是否納入），以及 CLAUDE.md「已知坑」的 `localUri` 權限問題。
3. 實機結果只有使用者能回報；每階段結束時明確列出「已在本機驗證」與「需要你在 iPhone 上確認」的項目。
