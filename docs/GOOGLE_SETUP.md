# Google Cloud 設定（一次性）

App 用 Google 帳號登入，並以 `drive.file` 權限把照片上傳到你的 Drive。`drive.file` 只能存取「這個 App 自己建立的檔案和資料夾」，看不到你 Drive 裡其他東西。

全部在 <https://console.cloud.google.com/> 操作，用你要備份到的那個 Google 帳號登入。

## 1. 建立專案
1. 頁面最上方的專案選單 → **新增專案**。
2. 名稱填 `album-drive-sync`（隨意），建立後確認上方已切換到這個專案。

## 2. 啟用 Google Drive API
1. 左側選單 → **API 和服務** → **程式庫**。
2. 搜尋 `Google Drive API` → 點進去 → **啟用**。

## 3. 設定 Google Auth Platform（同意畫面）
左側選單 → **Google Auth Platform**。如果看到「尚未設定」，按 **開始使用（Get Started）**：

1. **App Information**：App name 填 `相簿備份`，User support email 選你的 Gmail → Next。
2. **Audience**：選 **External（外部）** → Next。
3. **Contact Information**：填你的 Gmail → Next。
4. **Finish**：勾選同意 Google API Services: User Data Policy → Continue → **Create**。

接著：

5. **Audience（目標對象）** 頁 → **Test users** → **Add users** → 填你自己的 Gmail → Save。
6. **Data Access（資料存取）** 頁 → **Add or Remove Scopes** → 在清單或下方的手動輸入框加入
   `https://www.googleapis.com/auth/drive.file` → Update → **Save**。
   - 存好後看它被歸在哪一區（non-sensitive／sensitive／restricted），**告訴我**。這決定之後能不能免掉「每 7 天要重新登入」（見最下方）。

## 4. 建立 iOS OAuth client
**Google Auth Platform** → **Clients（用戶端）** → **Create Client**：

| 欄位 | 填什麼 |
|---|---|
| Application type | **iOS** |
| Name | `相簿備份 iOS`（隨意） |
| Bundle ID | **`com.ckc.albumdrivesync.GH37Z2693H`**（Sideloadly 裝到 iPhone 後的實際值，不是 app.json 的值） |
| App Store ID | 留空 |
| Team ID | `GH37Z2693H` |

按 **Create** 後，**不要**開啟 App Check（Firebase App Check / App Attest），自簽 App 通不過。

## 5. 把這兩個值給我
建立完成的畫面（或點進該 client）會看到：
- **Client ID**：長得像 `1234567890-abcdef….apps.googleusercontent.com`
- **iOS URL scheme**：長得像 `com.googleusercontent.apps.1234567890-abcdef…`

兩個都貼給我即可。它們不是密碼（iOS client 沒有 client secret），會寫進 `app.json` 與程式碼、進 git。

## 關於「每 7 天要重新登入」
App 停在 **Testing（測試中）** 狀態時，Google 發的 refresh token **7 天後失效**，到時 App 會請你重新登入一次（剛好和 Sideloadly 每 7 天重簽的節奏一樣）。

如果第 3 步確認 `drive.file` 屬於 **non-sensitive**，可以到 **Audience** 頁按 **Publish app** 改成 In production：只用非敏感 scope 的 App 不需要送 Google 審核，7 天限制就會消失。登入時可能會看到「Google 尚未驗證這個應用程式」的提示，按「繼續」即可。這一步不急，先用 Testing 把功能做完。
