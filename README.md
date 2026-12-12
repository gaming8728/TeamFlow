# TeamFlow v2 - 小組專案協作與任務分工追蹤平台

> 讓每一份努力，都被看見。
>
> TeamFlow 是以公平協作為核心的學生小組協作平台。高中職與大專學生可以在小組專題、分組報告、課堂作業或競賽中共同規劃任務、互相協助，也能在與指導老師討論時回顧合作過程。

---

## 🌟 核心特色功能

1. **智慧分工**。在「團隊成員」查看專長和每週可投入時間，在「任務清單」使用 Gemini 規劃分區和拆解任務，再由組員討論，由組長指派或由組員接手。
2. **透明協作**。用「任務看板」查看負責人、期限和任務狀態，在「團隊進度」追蹤專題並查看求助。組長可分享邀請碼或邀請連結，組員加入後可即時同步進度。
3. **貢獻可視化**。在任務詳情記錄實際工時與投入內容，並以留言或附件分享成果；每筆工時會列入該任務的活動紀錄。
4. **團隊成長**。專題可啟用同儕成果審核。任務負責人提交後，其他組員可以通過或退回並給予回饋。專題團隊對話在 Moru AI 進行，TeamFlow 的對話證據評分可供討論與成果審核參考。

待開發項目包括逐項任務的工作意願、考量專長和可投入時間的 AI 分工建議、可區分任務難度與支援行為的整合貢獻視圖，以及團隊反思流程。

---

## 🚀 快速開始

### 正式部署（Vercel 與 Turso）

Vercel 依 `vercel.json` 執行 `npm run build`，並以 `dist/` 提供前端。`dist/` 由 Vite 產生，Git 會忽略此目錄。`/api/*` 由 Vercel Function `api/[...all].js` 轉交 `server.js` 的共用處理器，再透過 `server/db.js` 連到 Turso。

在 Vercel 專案的 **Settings → Environment Variables** 中，為 **Production** 設定 `TURSO_DATABASE_URL` 與 `TURSO_AUTH_TOKEN`。變更會套用到下一次部署。若使用 Preview 部署，替 **Preview** 設定該環境專用的資料庫網址和權杖。兩項變數都是必填，缺少任一項時，後端會在建立連線前停止。

### 開通學校與班級

使用 Turso 的 SQL 編輯器新增學校，並將已註冊的 TeamFlow 帳號設定為該校的管理員。請將範例中的學校代碼、名稱和信箱換成實際資料。

```sql
INSERT INTO schools (id, name) VALUES ('example-school', '範例學校');

INSERT INTO school_members (school_id, user_id, role)
SELECT 'example-school', id, 'admin'
FROM users
WHERE email = 'teacher@example.test';
```

1. 確認 `school_members` 有該筆資料，管理員可登入並從「學校」管理成員和班級。
2. 管理員用已註冊的 TeamFlow 信箱直接加入老師或學生，也可在學校成員清單調整身分。變更身分會解除原班級指派或班級名單關係。仍在班級專題裡的成員，須先處理專題成員關係。
3. 管理員可直接管理本校各班的學生名單與小組進度，並指派負責老師。負責老師可用同校學生的登入信箱加入班級，也能在學生名單逐一移出。學生若仍參與該班專題，須先處理專題成員關係。
4. 左下角的團隊選單可在個人和有加入或負責的班級之間切換。重新登入時，預設進入最近使用且仍有權限的班級。有班級但尚未切換過的帳號會進入第一個班級。個人團隊顯示獨立專題，每個班級團隊只顯示該班的專題。學校頁可獨立管理學校和班級。

學生入班後可自行建立班級專題，或使用同班組長的專題邀請碼加入小組。

### 啟用 Gemini 生成與 Google 登入

1. 在 Google AI Studio 建立 Gemini API 金鑰，將其儲存於 Vercel **Production** 的 `GEMINI_API_KEY`。任務與分區規劃預設使用 `gemini-3.5-flash-lite`，可用 `GEMINI_MODEL` 指定支援結構化 JSON 輸出的 Gemini 模型。
2. 在 Google Cloud 的 **Google Auth Platform** 設定同意畫面，建立類型為 **Web application** 的 OAuth 用戶端。在 **Authorized redirect URIs** 加入 `https://team-flow-three-umber.vercel.app/api/auth/google/callback`。若同意畫面仍為測試中，將要登入的 Google 帳號加入測試使用者。
3. 在 Vercel **Production** 設定 `GOOGLE_OAUTH_CLIENT_ID`、`GOOGLE_OAUTH_CLIENT_SECRET` 與 `GOOGLE_OAUTH_REDIRECT_URI`。`GOOGLE_OAUTH_REDIRECT_URI` 必須與 Google Cloud 登記的完整網址一致。儲存後部署包含新程式碼的版本。

本機開發請在啟動後端的 PowerShell 視窗設定同名變數，並將 `http://localhost:5174/api/auth/google/callback` 加入本機測試用戶端的重新導向 URI。從 `http://localhost:5174/login` 開始登入，讓 Vite 代理回呼請求。

使用 Google 登入時，如果同一個 Email 已有密碼帳號，TeamFlow 會詢問是否綁定。Gmail 或 Google Workspace 信箱可直接確認。其他信箱需在同一畫面輸入原 TeamFlow 密碼。確認後會綁定並登入原帳號，也可從「個人資料 → 登入方式」主動綁定。

初次用 Google 註冊且沒有同信箱帳號時，TeamFlow 會建立一個尚未設定密碼的帳號，登入後可在「登入方式」設定首次密碼。既有的 Google OAuth 回呼網址可以繼續使用。

### AI 評分

在 TeamFlow 的 Vercel **Production** 後端設定 `GEMINI_API_KEY`，並部署包含此功能的版本。評分沿用 AI 任務規劃的 `GEMINI_MODEL`，預設為 `gemini-3.5-flash-lite`。自訂模型需支援結構化輸出、PDF 與圖片。後端使用 PDF.js 和 Canvas 拆頁後，最多等待模型 45 秒。

登入後可在「我的任務」選擇整個專題或單一任務，也可在「檢視完整任務」直接對該任務評分。AI 對話支援 Gemini、ChatGPT 公開分享連結和帶有發言者標記的對話文字。Google 簡報使用公開檢視或發布連結評分。

TeamFlow 保存評分、建議及評分所引用的內容片段。提交者及專題組長可查閱。逾時時先查看紀錄，待同一提交的處理期限過後再重試。

#### 如何評分 Canva 簡報

1. 在 TeamFlow 選「AI 評分 → Canva 簡報 → 連結評分」，貼上公開檢視、短網址或嵌入連結，再按「開始 AI 評分」。如需預覽，可按「預覽 Canva 簡報」，預覽是否開放由 Canva 的嵌入設定決定。連結評分優先使用 Canva 公開提供的逐頁預覽圖，超過 20 張時抽樣評閱並顯示頁數。若 Canva 未提供可讀的預覽圖，可切換至 PDF 評分。
2. 如需用檔案評分，在 Canva 選「分享 → 下載 → PDF 標準」，再切換到 TeamFlow 的「PDF 檔案評分」，上傳 3 MB 以內的簡報。從完整任務彈窗送出時會直接套用目前任務。
3. PDF 評分會使用每頁畫面和擷取到的文字。報告包含內容與表達（35 分）、資料來源查證（35 分）、與專題任務關聯（30 分）的雷達圖，以及逐頁改進建議。頁面統計包括擷取字數和點陣圖片占比估算。PDF 超過 20 頁時會從頭到尾抽樣 20 頁，報告會顯示評閱頁數。

執行 `node --test test/conversation-grades.test.js`，以記憶體 libSQL 和模擬 Gemini 驗證端點。

### 匯入 Canva 版本紀錄

開啟專題的「專題設定 → 同步 Canva 版本紀錄」，將按鈕拖到桌面瀏覽器的書籤列。到 Canva 設計開啟「檔案 → 版本紀錄」後點選書籤。書籤會從可見清單收集版本時間與編輯者；如果未辨識出清單，可手動點選其中一筆來指定範圍。

時間清單讀完後，開啟「影片亮點變更」並點「掃描差異頁」。書籤從最舊版本往最新版本點選版本，直接從 Canva 網頁的縮圖標籤讀取目前頁次，從差異預覽的紫色外框取得位置，再換算成投影片左上角為原點的百分比座標。工具在瀏覽器中執行，使用者確認後才會把紀錄傳給 TeamFlow。

點「送到 TeamFlow 核對」後，確認要匯入的專題和編輯者對應，再儲存。彈出視窗被封鎖時可在書籤工具選「下載 JSON」，回 TeamFlow 手動匯入。同一人連續五分鐘內的儲存會收合顯示，展開可核對原始時間。匯入內容是組員提供的佐證，可供專題組員查閱。

匯入後，「各頁的組員變更」會顯示每頁在已掃描版本中辨識到的編輯者與區域。回到「我的任務」或任務詳情的「AI 評分 → Canva 簡報」，貼上同一份簡報並讀取已同步版本。已對應組員的頁次與區域會預設帶入評分，AI 依本次評閱的投影片核對範圍內的成果。

頁碼標記有歧義或版本預覽沒有穩定切換時，書籤會保留該筆為未確認，可用同一入口重試。完成評分後，可在「已匯入的版本紀錄」展開同一批次，查看 AI 已核對的組員成果文字。

### Moru 服務串接

Moru 可繼續透過 `POST /api/moru/project-context` 查詢 TeamFlow 的專題和任務。請保留兩站既有、同名同值的兩把方向性密鑰；Moru 呼叫 TeamFlow 時使用 `MORU_TEAMFLOW_SECRET`，TeamFlow 日後呼叫 Moru 時使用 `TEAMFLOW_MORU_SECRET`。保留 `MORU_BASE_URL` 供後續服務整合。兩站服務憑證與網址都只在後端設定；對話評分僅需要 Gemini 的後端設定。

### Moru 帳號綁定與專題團隊對話

在 **TeamFlow 後端**設定 `MORU_LINK_REDIRECT_URI` 為 Moru 的完整回呼網址，例如 `https://moru.example.com/api/teamflow/callback`。授權與換碼都必須送出完全相同的值，包含路徑及尾端斜線。正式環境使用 HTTPS，本機可用 HTTP loopback。設定值不包含 query、fragment 或帳密。部署後生效。Moru 後端沿用 `TEAMFLOW_BASE_URL` 和 `MORU_TEAMFLOW_SECRET`。兩站的密鑰以同名同值設定，方向不同的兩把密鑰使用不同的值。

#### 1. 啟動授權

Moru 後端為每次綁定產生新的隨機 `state`（32–128 個 base64url 字元）與 PKCE `codeVerifier`（例如使用 32 個隨機位元組編碼為 base64url）。將兩者綁定到目前登入的 Moru 帳號和同一個瀏覽器工作階段，設定短效期限。把瀏覽器導到 TeamFlow 的 `GET /moru/connect`，query 參數如下。

| 參數 | 值 |
| --- | --- |
| `redirect_uri` | 與 TeamFlow 的 `MORU_LINK_REDIRECT_URI` 完全相同 |
| `state` | Moru 產生的工作階段驗證值 |
| `code_challenge` | `base64url(SHA256(codeVerifier))`，固定使用 S256，不含填補字元 |

未登入時，TeamFlow 先進入既有登入流程。TeamFlow 顯示目前帳號並要求確認。按允許後，瀏覽器回到 Moru 的回呼網址，附 `code` 和原本的 `state`。按取消則回傳 `error=access_denied` 和 `state`。回呼時 Moru 應比對目前登入帳號、工作階段、state 和期限，並清除暫存的 state，然後才向 TeamFlow 換碼。

#### 2. 交換一次性授權碼

Moru 後端呼叫 `POST /api/moru/link/exchange`。這個 API 與以下查詢 API 都使用 `Content-Type: application/json` 和 `Authorization: Bearer <MORU_TEAMFLOW_SECRET>`。

```json
{"code":"回呼的 code","codeVerifier":"啟動授權時保存的 verifier","redirectUri":"https://moru.example.com/api/teamflow/callback","moruEmail":"member@example.com"}
```

成功為 `200 {"memberId":"user-123"}`。授權碼有效期 5 分鐘，只能兌換一次。過期、已使用或 verifier 錯誤回 `400 {"error":"授權碼無效、已使用或已過期。","code":"invalid_grant"}`。回跳網址不符回 `400 invalid_redirect_uri`，服務憑證無效回 `401 invalid_service_credentials`。Moru 在後端把回傳的 `memberId` 綁定到啟動授權的 Moru 帳號，後續查詢一律使用這個後端對應。

`moruEmail` 由 Moru 後端從同一登入工作階段取得已驗證的 Email。TeamFlow 比對授權碼所屬帳號的登入 Email，忽略大小寫與前後空白。缺少有效 Email 回 `400 moru_email_required`。兩站 Email 不符時回 `403 email_mismatch`，該次授權碼失效，須用相同 Email 重新開始。

#### 3. 查詢專題與確認存取權

- `POST /api/moru/projects` 收 `{"memberId":"user-123"}`，成功範例為 `200 {"projects":[{"id":"proj-123","name":"校園活動網站","status":"active","isLeader":false}]}`。只有目前的專題成員關係會列出，沒有專題時回空陣列。尚未授權 Moru 回 `403 {"error":"此 TeamFlow 帳號尚未授權 Moru。","code":"account_not_linked"}`。
- 開啟、讀取或傳送專題團隊訊息時，Moru 後端呼叫 `POST /api/moru/project-context`，送 `{"projectId":"proj-123","memberId":"user-123","taskId":null}`。成功範例為 `200 {"memberId":"user-123","project":{"id":"proj-123","name":"校園活動網站","description":""},"task":null}`。資格已撤銷或專題不存在回 `403 {"error":"你已無權存取此專題，或專題不存在。","code":"project_access_denied"}`。若有指定任務而任務不存在或不屬於專題則回 `404 task_not_found`。
- Moru 可使用專題 ID 建立或取得同一個共用團隊對話，並標示「TeamFlow 專題」。使用者的瀏覽器只需向 Moru 提交欲開啟的專題，TeamFlow 成員 ID 由 Moru 後端查帳號綁定取得。服務密鑰留在後端。

本機可執行 `node --test test/moru-links.test.js` 驗證授權、換碼與專題權限。

#### 4. 從 Moru 送出專題對話評分

Moru 後端使用 `MORU_TEAMFLOW_SECRET` 呼叫 `POST /api/moru/conversation-grades`。JSON 傳入 `submissionId`（UUID）、`projectId`、綁定帳號的 `memberId` 與 `transcript`，其格式為 `{"fileName":"moru-conversation.json","text":"序列化的 messages JSON"}`。TeamFlow 會查驗帳號綁定與目前的成員資格，再沿用對話證據評分的 Gemini 評分及儲存流程。評分歸在整個專題，重送相同提交 ID 時回傳已保存的結果。移除成員後回 `403 project_access_denied`。

Moru 的一般設定可解除 TeamFlow 綁定。Moru 會使用既有服務憑證呼叫 `POST /api/moru/link/revoke`，帶 `memberId` 和可重試的 `operationId`。TeamFlow 會撤銷該帳號的授權與未使用的綁定碼，保留既有專題及評分紀錄。

使用者也可以從 **TeamFlow 個人中心 → Moru 授權 → 解除授權** 撤銷自己的連結。解除後，Moru 查詢專題與提交評分時須重新取得授權。

### 環境需求

- Node.js 22.13 以上
- npm 10 以上

### 安裝與啟動（Windows PowerShell）

在 TeamFlow 根目錄執行 `npm.cmd ci`。在 Turso 建立獨立的開發資料庫，並為該資料庫產生可讀寫的權杖。啟動後端前，在同一個終端機設定開發資料庫的網址和權杖。

```powershell
$env:TURSO_DATABASE_URL = '<開發用 Turso 資料庫網址>'
$env:TURSO_AUTH_TOKEN = '<開發用 Turso 權杖>'
npm.cmd run server
```

後端在 `http://localhost:5173/`，啟動時會在指定資料庫初始化 Schema 和示範資料。需要測試 AI 生成功能時，可在啟動前於同一個終端機設定 `GEMINI_API_KEY`。

另開一個終端機，在專案根目錄執行 `npm.cmd run dev`，再開啟 `http://localhost:5174/`。Vite 會把 `/api` 請求代理到後端。也可用 `npm.cmd start` 先重新建置前端，再從 `http://localhost:5173/` 使用整合版。

任務管理清單的 AI 生成會送出專案名稱、目標、簡介，以及規劃任務時選定的分區名稱與目標。專案成員可以生成任務及預覽分區建議，具有分區管理權限的組長可以直接新增生成的分區。專案還沒有分區時，先新增分區，再生成任務。

### 用 Codex 開發

在 Codex 開啟 TeamFlow 根目錄。專案規範位於 [AGENTS.md](AGENTS.md)，模組位置請見 [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md)。

下列檢查可在前後端服務關閉時執行。

```powershell
npm.cmd run type-check
$teamflowBuildDir = Join-Path ([System.IO.Path]::GetTempPath()) ('teamflow-build-' + [guid]::NewGuid().ToString('N'))
npm.cmd run build -- --outDir $teamflowBuildDir
```

### 預設示範登入帳號
空白開發資料庫初始化時會建立下列示範帳號。驗證本機登入時，也可以先在登入頁註冊一個測試帳號。

- **組長兼 UI 設計**：`lin@teamflow.app`
- **前端核心開發**：`chang@teamflow.app`
- **後端與資料整理**：`chen@teamflow.app`

---

## 📁 系統目錄結構

```text
├── AGENTS.md                     # Codex 專案規範
├── SYSTEM_ARCHITECTURE.md        # 模組與業務流程索引
├── index.html                    # Vue SPA 入口
├── server.js                     # REST API 與靜態資源託管
├── api/                          # Vercel API 請求入口
├── server/
│   └── db.js                     # Turso/libSQL 連線、Schema 與示範資料
├── css/                          # 全域樣式、設計變數與動畫
├── src/                          # Vue 3 與 TypeScript 前端
│   ├── api/                      # REST API 客戶端
│   ├── stores/                   # Pinia 狀態與同步
│   ├── types/                    # 資料型別與狀態契約
│   ├── router/                   # Vue Router 路由與守衛
│   ├── components/               # 共用元件、彈窗與看板
│   └── views/                    # 專案、任務、儀表板等頁面
└── dist/                         # Vite 建置產物
```
