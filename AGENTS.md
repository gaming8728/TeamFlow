# TeamFlow 開發規範

## 程式碼導覽

- 查找實作前，先讀 [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) 定位模組，再用 `rg` 在相關路徑搜尋。
- 開啟大型原始碼時，先讀檔頭的區塊導航索引（如有），再查閱目標區段。索引行號若已偏移，用符號或路由名稱定位。
- 日常搜尋略過 `archive/`、`data/`、`dist/`、`node_modules/`。需要檢查其中的內容時，限定在相關目錄內搜尋。

## 模組職責

- 共用樣式放在 `css/`，避免在 Vue 視圖加入大型行內樣式。
- 型別與資料契約在 `src/types/index.ts`，前端 API 封裝在 `src/api/index.ts`。
- Pinia 狀態與同步邏輯在 `src/stores/`。路由頁面在 `src/views/`，共用佈局、彈窗和看板元件在 `src/components/`。
- REST API 在 `server.js`。Turso/libSQL 的資料庫連線、Schema 和初始化在 `server/db.js`。
- 正式環境由 Vercel 託管網站及 API，資料庫由 Turso 託管。查找部署或路由問題時，先看 `vercel.json` 和 `api/[...all].js`。

## Windows 開發與驗證

- 依 [README.md](README.md) 安裝與啟動。Vite 使用 `5174`，並把 `/api` 轉送至 `5173` 的 Node 後端。啟動後端前，設定開發用的 `TURSO_DATABASE_URL` 和 `TURSO_AUTH_TOKEN`，因為啟動會執行資料庫初始化。
- 型別檢查用 `npm.cmd run type-check`。只需驗證建置時，依 README 將輸出指定到獨立的暫存目錄，避免覆寫本機整合版使用的 `dist/`。
- 提交前用 `git status --short` 確認變更範圍。Turso 和 Gemini 憑證透過環境變數設定，避免將值寫進專案檔案或對話。
