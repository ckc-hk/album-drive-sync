# 在 iPhone 上安裝（SideStore 自簽）

免費 Apple ID 不能用 EAS Build 編實機版，所以流程是：GitHub Actions 編出無簽名 `.ipa` → iPhone 上的 SideStore 用你的 Apple ID 簽名安裝。

## 替代做法：電腦上的 Sideloadly（開發階段建議）
開發時本來就要開電腦跑 Metro，用 Sideloadly 比較省事，不用準備 SideStore、LocalDevVPN 與配對檔。Sideloadly 沒有命令列，只能用介面操作。
1. 下載 `.ipa`：`gh release download <tag> --dir dist`（`dist/` 已被 `.gitignore` 排除），或從 GitHub Releases 頁面下載。
2. USB 接上 iPhone，把 `.ipa` 拖進 Sideloadly，輸入 Apple ID，按 Start。
3. 第一次安裝後：iPhone「設定 → 一般 → VPN 與裝置管理」信任你的 Apple ID；iOS 16 以上要開「開發者模式」（設定 → 隱私權與安全性）。
4. 每 7 天要用 Sideloadly 重新簽名（USB，或同一個 Wi-Fi 下讓電腦自動續簽）。要長期日常使用、不想依賴電腦時，再改用下面的 SideStore。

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
