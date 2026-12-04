# Google Cloud 設定（一次性）

App 用 Google 帳號登入，把照片上傳到你的 **Google 相簿**，每個勾選的 iPhone 相簿對應一本同名的 Google 相簿。使用兩個權限：

| scope | 用途 |
|---|---|
| `photoslibrary.appendonly` | 建立相簿、上傳照片（只能新增，不能改或刪） |
| `photoslibrary.readonly.appcreateddata` | 讀回**這個 App 建立的**相簿（重裝 App 後找回原相簿、確認相簿還在） |

2025-03-31 起 Google 相簿 API 不再讓第三方 App 看到你自己建立的相簿或其他照片，所以 App 一定是**另建新相簿**，不會加進你原本在 Google 相簿裡的同名相簿。

全部在 <https://console.cloud.google.com/> 操作，用你要備份到的那個 Google 帳號登入。

## 已經照 Drive 版設定過的話（只要做這兩步）
1. **API 和服務** → **程式庫** → 搜尋 `Photos Library API` → **啟用**。
2. **Google Auth Platform** → **Data Access** → **Add or Remove Scopes** → 在下方手動輸入框貼上這兩行 → **Add to table** → Update → **Save**：
   ```
   https://www.googleapis.com/auth/photoslibrary.appendonly
   https://www.googleapis.com/auth/photoslibrary.readonly.appcreateddata
   ```
   可以順便移除 `drive.file`。存好後看它們被歸在哪一區（non-sensitive／sensitive／restricted），**告訴我**。

之後在 App 裡按帳號列的「授權 Google 相簿」（或登出再登入），同意新權限即可。

## 從頭設定

### 1. 建立專案
1. 頁面最上方的專案選單 → **新增專案**。
2. 名稱填 `album-drive-sync`（隨意），建立後確認上方已切換到這個專案。

### 2. 啟用 Photos Library API
1. 左側選單 → **API 和服務** → **程式庫**。
2. 搜尋 `Photos Library API` → 點進去 → **啟用**。

### 3. 設定 Google Auth Platform（同意畫面）
左側選單 → **Google Auth Platform**。如果看到「尚未設定」，按 **開始使用（Get Started）**：

1. **App Information**：App name 填 `相簿備份`，User support email 選你的 Gmail → Next。
2. **Audience**：選 **External（外部）** → Next。
3. **Contact Information**：填你的 Gmail → Next。
4. **Finish**：勾選同意 Google API Services: User Data Policy → Continue → **Create**。

接著：

5. **Audience（目標對象）** 頁 → **Test users** → **Add users** → 填你自己的 Gmail → Save。
6. **Data Access（資料存取）** 頁 → 加入上面表格的兩個 scope（做法同「已經照 Drive 版設定過的話」第 2 步）。

### 4. 建立 iOS OAuth client
**Google Auth Platform** → **Clients（用戶端）** → **Create Client**：

| 欄位 | 填什麼 |
|---|---|
| Application type | **iOS** |
| Name | `相簿備份 iOS`（隨意） |
| Bundle ID | **`com.ckc.albumdrivesync.GH37Z2693H`**（Sideloadly 裝到 iPhone 後的實際值，不是 app.json 的值） |
| App Store ID | 留空 |
| Team ID | `GH37Z2693H` |

按 **Create** 後，**不要**開啟 App Check（Firebase App Check / App Attest），自簽 App 通不過。

### 5. 把這兩個值給我
建立完成的畫面（或點進該 client）會看到：
- **Client ID**：長得像 `1234567890-abcdef….apps.googleusercontent.com`
- **iOS URL scheme**：長得像 `com.googleusercontent.apps.1234567890-abcdef…`

兩個都貼給我即可。它們不是密碼（iOS client 沒有 client secret），會寫進 `app.json` 與程式碼、進 git。

## 限制與注意事項
- **每 7 天要重新登入**：App 停在 **Testing（測試中）** 狀態時，Google 發的 refresh token 7 天後失效（剛好和 Sideloadly 每 7 天重簽的節奏一樣）。`photoslibrary.appendonly` 被歸為**機密範圍（sensitive）**（2026-12-05 確認），改成 In production 需要送 Google 審核，個人自用維持 Testing。登入時可能出現「Google 尚未驗證這個應用程式」，測試使用者按「繼續」即可。
- **每天 10,000 次請求**（整個 Cloud 專案共用）：每張照片約 1 次上傳請求，每 50 張再 1 次放進相簿。超過時 App 會停下並提示，隔天再按開始會接著傳。
- **原始畫質、佔用 Google 帳號的儲存空間**。
- 每本 Google 相簿最多 20,000 張。
