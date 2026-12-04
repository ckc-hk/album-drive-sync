# 相簿備份（album-drive-sync）

手動把 iPhone 上**勾選的相簿**備份到 **Google 相簿**：每個 iPhone 相簿對應一本 App 建立的同名 Google 相簿；按「開始備份」才執行，切到背景時已交出的那一批會繼續上傳（回到 App 後才放進相簿）；再跑一次只傳新照片。

（repo 名稱沿用最初的 Drive 版；2026-12-04 目的地改為 Google 相簿。）

- 技術：Expo SDK 58（React Native）+ TypeScript；Windows 開發、GitHub Actions 編 iOS、Sideloadly 安裝。開發說明見 [CLAUDE.md](CLAUDE.md)。
- 安裝：[docs/SIDESTORE.md](docs/SIDESTORE.md)；Google Cloud 設定：[docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md)。

## 架構

| 位置 | 內容 |
|---|---|
| `src/albums/` | 相簿清單、封面、年月相簿分組、勾選（SQLite） |
| `src/auth/` | Google 登入（`@react-native-google-signin/google-signin`，scope `photoslibrary.appendonly`＋`photoslibrary.readonly.appcreateddata`） |
| `src/photos/` | Google Photos Library API 用戶端（建相簿、查回 App 建的相簿、`batchCreate`、429／5xx 重試） |
| `src/backup/` | 備份流程：`backupRunner`（依賴注入、可測）、`nativeMedia`（照片複製到暫存）、`nativeUploader`（背景上傳換 upload token） |
| `src/db/` | SQLite 連線與 migration（`PRAGMA user_version`） |

**去重的依據是本機 SQLite**：Google 相簿沒有地方存 App 自己的標記。`photos_albums` 記 iPhone 相簿 → Google 相簿，`backed_up_assets` 記已放進相簿的照片。紀錄遺失（重裝 App）時會重傳，但 Google 相簿對相同檔案內容只留一份；相簿則會找回 App 先前建立的唯一同名相簿。Google 相簿被使用者刪掉時會重建並重傳該相簿。

上傳分兩段：照片檔案走 iOS 背景上傳換回 upload token（有效一天）→ App 在前景用 `mediaItems.batchCreate`（每次 ≤50 張、不可平行）放進相簿。

## 指令

```powershell
npm test            # jest 單元測試
npx tsc --noEmit    # 型別檢查
npx expo lint       # ESLint
npx expo start      # Metro（dev build 連線用）
```

## 待辦

- **實機驗證（Google 相簿版）**：Google Cloud 啟用 Photos Library API 並加入兩個 scope、App 內授權、照片取檔（`asset.getUri()` 回傳的路徑能否複製）、背景上傳換 token、回前景放進相簿、再跑一次不重複、刪掉 Google 相簿後重建。尚未在 iPhone 上跑過。
- **每 7 天重新登入**：`photoslibrary.appendonly` 是機密範圍（2026-12-05 確認；`readonly.appcreateddata` 為非機密），改成 In production 需要 Google 審核，自用維持 Testing。
- **影片與 Live Photo 的影片部分**：第一版只備份照片（計畫時決定），影片檔大、暫存空間與上傳時間需另外設計。
- **App 被系統關掉時正在背景上傳的那一批**：檔案會傳完，但 upload token 沒被記下，這批不會放進相簿；下次開始會重傳（Google 相簿同內容只留一份，只是多花流量）。要省流量可把 token 存進 SQLite（有效一天），重開時先 batchCreate。
- **背景上傳單張失敗沒有自動重試**：API 請求（建相簿、batchCreate）遇到 429／5xx 會重試，但照片檔案上傳失敗要再按一次「開始」。
- **getAlbum 對已刪除相簿回傳的狀態碼**：目前只把 404 當「相簿不存在」；若實機回的是 400 或 403，需補上判斷，否則該相簿會一直失敗。
- **429 等待期間按停止要等最多 90 秒**：API 重試的等待不能中斷；可把取消訊號傳進 photosClient。
- **照片檔案上傳遇到 429 直接停止整次備份**：沒有先等 30 秒重試；若實際常碰到每分鐘頻率限制再補。
- **重裝 App 後同名相簿的沿用**：只看名稱，若兩個 iPhone 相簿同名、Google 相簿只有一本，先處理的那個會沿用它（極少見）。
- **相簿照片清單一次讀完**：`exeForMetadata()` 未分頁，數萬張的相簿開始時會停頓一下；可改用 `limit/offset` 分頁並回報進度。
- **相簿封面在 iCloud 最佳化儲存下可能載不出來**：`expo-image` 讀 `ph://` 時若原圖在 iCloud，待實測。
- **app.json 的相簿權限說明**：已改成「Google 相簿」，下次重新編譯（CI）才會生效；目前裝的 dev-3 仍顯示 Drive。
- **release 版**：功能驗證完後跑 workflow 的 `release`，給日常使用（不需連 Metro）。
