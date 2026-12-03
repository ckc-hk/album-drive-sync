# 在 iPhone 上安裝（SideStore 自簽）

免費 Apple ID 不能用 EAS Build 編實機版，所以流程是：GitHub Actions 編出無簽名 `.ipa` → iPhone 上的 SideStore 用你的 Apple ID 簽名安裝。

## 一次性準備
1. 依 SideStore 官方說明在 iPhone 安裝 SideStore（需要一台電腦做首次配對）。
2. 把這個專案推到 GitHub。**建議用公開 repo**：私有 repo 的 macOS runner 分鐘數按 10 倍計算，免費額度大約只夠編十幾次；而且私有 repo 的 Release 檔案要登入 GitHub 才能下載。

## 每次出新版
1. GitHub → Actions → **Build iOS** → Run workflow，選 `dev` 或 `release`。
2. 跑完後到 Releases 找到 `.ipa`，用 iPhone 的 Safari 下載（存到「檔案」）。
3. 開 SideStore → My Apps → `+` → 選剛下載的 `.ipa` → 安裝。

## dev build 的日常開發
1. 裝好 `dev` 版後，Windows 上執行 `npx expo start`。
2. iPhone 和電腦連同一個 Wi-Fi；第一次執行時 Windows 防火牆要允許 Node.js（port 8081）。
3. 打開 App，選擇或輸入電腦的開發伺服器位址。之後改 JS 會即時更新，**只有新增／升級原生套件或改 `app.json` 權限時才要重跑 CI**。

## 免費 Apple ID 的限制
- 簽名 **7 天**後過期，要在 SideStore 裡 Refresh（App 資料會保留）。
- 同時最多 **3 個**自簽 App（SideStore 本身占一個）。
- 開啟 App 第一次讀相簿時會跳出系統授權視窗；使用者可能選「限制存取（選取的照片）」，App 必須能處理。
