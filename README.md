# 相簿備份（album-drive-sync）

手動把 iPhone 上**勾選的相簿**備份到 Google Drive：每個相簿對應 Drive「相簿備份」底下的同名資料夾；按「開始備份」才執行，切到背景時已交出的那一批會繼續上傳；再跑一次只傳新照片。

- 技術：Expo SDK 58（React Native）+ TypeScript；Windows 開發、GitHub Actions 編 iOS、Sideloadly 安裝。開發說明見 [CLAUDE.md](CLAUDE.md)。
- 安裝：[docs/SIDESTORE.md](docs/SIDESTORE.md)；Google Cloud 設定：[docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md)。

## 架構

| 位置 | 內容 |
|---|---|
| `src/albums/` | 相簿清單、封面、年月相簿分組、勾選（SQLite） |
| `src/auth/` | Google 登入（`@react-native-google-signin/google-signin`，scope `drive.file`） |
| `src/drive/` | Drive REST 用戶端（資料夾、自訂屬性查詢、續傳 session） |
| `src/backup/` | 備份流程：`backupRunner`（依賴注入、可測）、`nativeMedia`（照片複製到暫存）、`nativeUploader`（背景上傳） |
| `src/db/` | SQLite 連線與 migration（`PRAGMA user_version`） |

**去重的依據是 Drive**：每個上傳的檔案帶 `appProperties`（`adsAlbumId`、`adsAssetId`），相簿資料夾帶 `adsAlbumId`。每次備份前先列出 Drive 資料夾內已上傳的照片再算待傳清單，所以 App 被關掉、重裝或換手機紀錄都不會重複上傳。本機 SQLite 的紀錄只是快取與歷史。

## 指令

```powershell
npm test            # jest 單元測試
npx tsc --noEmit    # 型別檢查
npx expo lint       # ESLint
npx expo start      # Metro（dev build 連線用）
```

## 待辦

- **實機驗證第四階段（備份）**：照片取檔（`asset.getUri()` 回傳的路徑能否複製）、背景上傳、切到背景後是否繼續、再跑一次不重複。尚未在 iPhone 上跑過。
- **影片與 Live Photo 的影片部分**：第一版只備份照片（計畫時決定），影片檔大、暫存空間與上傳時間需另外設計。
- **App 被系統關掉時正在背景上傳的那一批**：系統會繼續傳，但 JS 不會被叫醒記錄結果；下次開始時以 Drive 核對，已完成的不會重傳。若下次開始時那批「還在傳」，會被當成未上傳再送一次 → Drive 可能出現兩份。暫存檔只清 24 小時以上的。要徹底解決需在 SQLite 記錄進行中的 session URI，重開時先查詢續傳狀態。待實測背景行為後再決定。
- **上傳失敗沒有自動重試**：Drive 建議對 5xx／429／網路錯誤做指數退避重試；目前要再按一次「開始」才會重試失敗的照片。
- **相簿照片清單一次讀完**：`exeForMetadata()` 未分頁，數萬張的相簿開始時會停頓一下；可改用 `limit/offset` 分頁並回報進度。
- **Drive 查詢的即時性**：去重靠 `files.list` 查自訂屬性，剛上傳的檔案理論上可能晚幾秒才查得到；目前同時只允許一個備份執行，實際影響應很小。
- **相簿封面在 iCloud 最佳化儲存下可能載不出來**：`expo-image` 讀 `ph://` 時若原圖在 iCloud，待實測。
- **改成 In production 免掉 7 天重新登入**：`drive.file` 已確認是非機密範圍，可在 Google Auth Platform → Audience 按 Publish app（見 docs/GOOGLE_SETUP.md）。
- **release 版**：功能驗證完後跑 workflow 的 `release`，給日常使用（不需連 Metro）。
