# 相簿備份（album-drive-sync）

手動把 iPhone 上**勾選的相簿**備份到 **Google 相簿**：每個 iPhone 相簿對應一本 App 建立的同名 Google 相簿；按「開始備份」才執行，切到背景時已交出的那一批會繼續上傳（回到 App 後才放進相簿）；再跑一次只傳新照片。照片、影片（可用「包含影片」關掉）都備份；Live Photo 備份成兩個項目：照片＋同名的短片。

（repo 名稱沿用最初的 Drive 版；2026-12-04 目的地改為 Google 相簿。）

- 技術：Expo SDK 58（React Native）+ TypeScript；Windows 開發、GitHub Actions 編 iOS、Sideloadly 安裝。開發說明見 [CLAUDE.md](CLAUDE.md)。
- 安裝：[docs/SIDESTORE.md](docs/SIDESTORE.md)；Google Cloud 設定：[docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md)。

## 架構

| 位置 | 內容 |
|---|---|
| `src/albums/` | 相簿清單、封面、年月相簿分組、勾選（SQLite） |
| `src/auth/` | Google 登入（`@react-native-google-signin/google-signin`，scope `photoslibrary.appendonly`＋`photoslibrary.readonly.appcreateddata`） |
| `src/photos/` | Google Photos Library API 用戶端（建相簿、查回 App 建的相簿、`batchCreate`、429／5xx 重試） |
| `src/backup/` | 備份流程：`backupItems`（列出要備份的項目：照片／影片／Live Photo 短片）、`backupRunner`（依賴注入、可測）、`nativeMedia`（複製到暫存）、`nativeUploader`（背景上傳換 upload token） |
| `src/settings/` | 使用者設定（SQLite `settings`）：「包含影片」開關 |
| `src/quota/` | 每日 API 請求數估算：本機記錄每次請求（SQLite `api_usage`，以太平洋時間日期分天），顯示已用與約可再傳項目數 |
| `src/db/` | SQLite 連線與 migration（`PRAGMA user_version`） |

**去重的依據是本機 SQLite**：Google 相簿沒有地方存 App 自己的標記。`photos_albums` 記 iPhone 相簿 → Google 相簿，`backed_up_assets` 記已放進相簿的項目（Live Photo 的短片 key 為 `asset id#live`）。紀錄遺失（重裝 App）時會重傳，但 Google 相簿對相同檔案內容只留一份（2026-12-06 實測：之前由 Google 相簿 App 備份過的照片，用本 App 再備份時不會重複，只是被放進相簿）；相簿則會找回 App 先前建立的唯一同名相簿。Google 相簿被使用者刪掉時會重建並重傳該相簿。

上傳分兩段：檔案走 iOS 背景上傳（一批 ≤25 個或 ≤1 GB；剩餘空間低於 1 GB 時先送出手上這批，仍不足就停止）換回 upload token（有效一天，暫時性失敗自動重試一次）→ token 先存 SQLite（`pending_uploads`）→ App 在前景用 `mediaItems.batchCreate`（每次 ≤50 張、不可平行）放進相簿。沒放進去的（配額上限、按停止）下次開始時先處理，不必重傳。

## 指令

```powershell
npm test            # jest 單元測試
npx tsc --noEmit    # 型別檢查
npx expo lint       # ESLint
npx expo start      # Metro（dev build 連線用）
```

## 待辦

- **實機驗證（Google 相簿版）剩下的項目**：切到背景後是否繼續傳、回前景放進相簿；刪掉 Google 相簿後重建。（2026-12-05 已確認：授權、照片取檔、上傳到同名相簿、再跑一次不重複、影片數回報。）
- **每 7 天重新登入**：`photoslibrary.appendonly` 是機密範圍（2026-12-05 確認；`readonly.appcreateddata` 為非機密），改成 In production 需要 Google 審核，自用維持 Testing。
- **影片備份待實機確認**（2026-12-05 實作）：大影片背景上傳、慢動作／剪輯過的影片（`getUri` 會先匯出，可能很慢）、iCloud 上的影片、上傳中按停止。單一影片傳超過一小時（access token 效期）會不會失敗也未知；失敗時再改成 Google 的續傳協定（resumable upload）。
- **Live Photo 不轉成 Motion Photo**：使用者決定備份成兩個項目（2026-12-05）。升級後第一次備份，先前已備份照片的 Live Photo 短片會補傳。
- **getAlbum 對已刪除相簿回傳的狀態碼**：目前只把 404 當「相簿不存在」；若實機回的是 400 或 403，需補上判斷，否則該相簿會一直失敗。
- **App 在背景被系統關掉時，正在傳的那一批**：iOS 會把檔案傳完，但回應（upload token）不會交給 JS，這批下次會重傳（Google 相簿同內容只留一份，只多花流量）。已上傳、JS 也拿到 token 但還沒放進相簿的（例如碰到配額上限、按停止），token 已存 SQLite，下次開始先放進相簿。
- **重裝 App 後同名相簿的沿用**：只看名稱，若兩個 iPhone 相簿同名、Google 相簿只有一本，先處理的那個會沿用它（極少見）。
- **相簿照片清單一次讀完**：expo-media-library 只能依時間等非唯一欄位排序，用 limit/offset 分頁遇到同一時間的照片可能漏掉，所以維持一次讀完；數萬張的相簿開始時會停頓，畫面顯示「讀取照片清單…」。
- **相簿封面在 iCloud 最佳化儲存下可能載不出來**：`expo-image` 讀 `ph://` 時若原圖在 iCloud，待實測。
- **上傳卡住偵測待實機確認**（2026-12-06 實作）：曾停在 152/216 MB 不動。現在前景超過 2 分鐘沒有進度就取消重傳一次，仍卡住記為失敗。若常發生，要裝 dev 版看記錄找原因（哪種檔案、網路狀況）。
- **release 版**：功能驗證完後跑 workflow 的 `release`，給日常使用（不需連 Metro）。
