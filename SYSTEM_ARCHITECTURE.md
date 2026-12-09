# 小組專案協作與任務分工追蹤平台 (TeamFlow v2) - 系統檔案架構指南

本文件記錄平台的整體架構設計、模組職責劃分 (Separation of Concerns) 與各檔案的所處位置及導航索引。在進行任何功能查找、除錯或擴充前，請優先閱讀本文件以快速定位目標檔案。

---

## 📁 系統目錄樹概覽 (Directory Map)

```text
TeamFlow/
├── SYSTEM_ARCHITECTURE.md        # [本文件] 全系統架構與檔案功能索引指南
├── AGENTS.md                     # Codex 專案規範、模組邊界與驗證指令
├── GEMINI.md                     # Antigravity 專案規範
├── package.json                  # 全端專案依賴 (Vue 3, Vite, Pinia, Vue Router, TypeScript, bcryptjs)
├── vite.config.ts                # Vite 建置與 Dev Proxy 代理設定 (@/ -> src/*)
├── tsconfig.json                 # TypeScript 編譯與路徑映射
├── index.html                    # SPA 單頁面進入點 (<div id="app"></div>)
├── server.js                     # 全端整合 RESTful API 與 dist/ 靜態資源託管伺服器
├── api/                          # Vercel 請求入口，轉交 server.js 處理
│
├── server/                       # 後端資料庫引擎
│   └── db.js                     # Turso (libSQL) 雲端關聯資料庫連線、Schema 與非同步查詢驅動器
├── data/                         # 舊版 SQLite 本機資料目錄
│
├── css/                          # Precision Teal 視覺設計系統
│   ├── variables.css             # 深淺色、色階、排版、圓角及動態設計變數
│   ├── shell.css                 # 桌面側欄、頂部列與手機底部導覽
│   ├── precision-views.css       # 專案總覽、工作區、登入與個人中心版型
│   ├── base.css                  # CSS Reset、字型排版規範、全域按鈕與表單控制項
│   ├── components.css           # 跨視圖通用組件：導航列、頭像組、狀態徽章、進度條、Toast
│   ├── views.css                 # 業務專屬版面：專案卡片網格、看板 6 欄網格、RWD 響應式斷點
│   └── animations.css            # 動畫效果：滑動轉場動畫、卡關求助呼吸燈、視窗淡入微互動
│
├── src/                          # 【核心前端】Vue 3 + Vite + TypeScript 前端模組架構
│   ├── main.ts                   # 應用程式進入點 (createApp, Pinia, Vue Router, 全域樣式注入)
│   ├── App.vue                   # 根組件 (Navbar, RouterView, 全域彈窗容器, Toast, Confetti)
│   ├── types/                    # TypeScript 型態定義 (User, Project, Task, Phase, Member)
│   │   └── index.ts              # 集中定義全系統資料契約與狀態常數
│   ├── api/                      # RESTful API 客戶端 (Bearer 認證自動注入、端點封裝)
│   │   └── index.ts              # Fetch API 封裝 (Auth, Projects, Tasks, Phases, Realtime Sync)
│   ├── stores/                   # Pinia 集中狀態管理
│   │   ├── auth.ts               # 使用者認證 Store (Token, 登入/註冊/登出, 權限判定)
│   │   ├── project.ts            # 專案與任務 Store (CRUD, 權限隔離, 狀態自動校正, SSE 即時同步)
│   │   └── ui.ts                 # 介面回饋 Store (彈窗狀態, 微通知, 彩帶動畫觸發)
│   ├── router/                   # Vue Router 路由系統
│   │   └── index.ts              # (/projects, /board, /tasks, /dashboard, /my-tasks, /profile, /login)
│   ├── components/               # 可複用 UI 組件庫
│   │   ├── layout/               # 頁面骨幹組件 (Navbar, WorkspaceHeader, NotificationsDropdown)
│   │   ├── modals/               # 模態彈窗 (TaskDetailModal, TaskFormModal, PhaseFormModal, etc.)
│   │   ├── kanban/               # 看板組件 (KanbanBoard, KanbanCard, 觸控拖曳)
│   │   └── common/               # 通用反饋 (ToastContainer, ConfettiCanvas)
│   └── views/                    # 獨立路由頁面 (ProjectsView, KanbanView, TasksView, etc.)
│
├── dist/                         # Vite 生產環境優化打包產物目錄 (由 server.js 自動優先託管)
│   ├── index.html                # 壓縮優化之 SPA HTML 產物
│   └── assets/                   # JS Chunks 與 CSS Bundle
│
└── archive/                      # 歷史舊版封存目錄 (不參與生產運行)
    └── legacy_vanilla/           # 舊版原生前端 (Vanilla JS) 歷史檔案封存區
        ├── README.md             # 封存說明文件
        ├── index.vanilla.html    # 舊版單頁 HTML 結構
        └── js/                   # 舊版原生 JS 檔案 (app.js, state.js, recommender.js 等)
```

---

## 🧭 各檔案核心職責與定位索引 (File Directory & Exports Index)

| 檔案路徑 | 模組名稱 | 核心責任與重要函式 / 常數 | 依賴項 |
| :--- | :--- | :--- | :--- |
| `index.html` | SPA 進入點 | 應用程式進入 HTML、`<div id="app"></div>`、掛載 `/src/main.ts` | Vite |
| `server.js` | 全端伺服器 | 整合 RESTful API 路由 (/api/*) 與 dist/ 靜態資源託管，支援 Bearer Token 驗證與 SSE 即時同步 | `server/db.js`, `bcryptjs` |
| `server/db.js` | 資料庫引擎 | 連線 Turso，初始化關聯資料表（users、projects、tasks、sessions 等）及示範資料 | `@libsql/client`, `bcryptjs` |
| `api/` | Vercel API 入口 | Vercel 將 `/api/*` 轉送至 `api/[...all].js`，由 `server.js` 的共用處理器回應 | `vercel.json`, `server.js` |
| `src/main.ts` | 前端啟動主檔 | 初始化 Vue 3 應用、註冊 Pinia 與 Vue Router、引入全域 CSS 設計系統 | `vue`, `pinia`, `vue-router` |
| `src/App.vue` | 前端根組件 | 佈局 Navbar、`<router-view>`、集中掛載 7 大全域彈窗、Toast 通知容器與彩帶 Canvas | `vue-router`, 各彈窗組件 |
| `src/types/index.ts` | 型態常數契約 | `User`, `Project`, `Task`, `Phase`, `TASK_STATUS_CONFIG`, `TASK_PRIORITY_CONFIG` 等 | 無 |
| `src/api/index.ts` | 前端 API 客戶端 | 集中封裝 `/api/*` REST 請求、管理 Token 與 401 攔截跳轉 | 原生 Fetch API |
| `src/stores/auth.ts` | 認證狀態 Store | 管理 Token、目前登入者、登入/註冊/登出、個人檔案修改 | `api`, `uiStore` |
| `src/stores/project.ts` | 專案狀態 Store | 專案與任務 CRUD、生命週期自動校正、SSE 即時協同同步與輪詢備援 | `api`, `uiStore`, `authStore` |
| `src/stores/ui.ts` | UI 互動 Store | 全域 Toast 訊息堆疊、彈窗開關控制 (`activeModal`)、彩帶發射觸發 | 無 |
| `src/router/index.ts` | 前端路由引擎 | 歷史紀錄路由設定、路由守衛（Auth Guard 阻斷未登入存取） | `vue-router`, `authStore` |
| `src/views/ProjectsView.vue` | 專案總覽頁 | 登入者參與專案列表、建立/加入專案、加權完成進度、成員大頭貼 | `projectStore`, `uiStore` |
| `src/views/KanbanView.vue` | 任務看板頁 | 6 欄看板（含拖曳、手機版單欄滑動切換、快速流轉按鈕） | `projectStore`, `uiStore` |
| `src/views/TasksView.vue` | 任務清單管理頁 | 階段分區摺疊展開、任務搜尋與多重篩選、次要資訊橫向並排、AI 分區與任務生成 | `projectStore`, `uiStore` |
| `src/views/DashboardView.vue` | 專案儀表板頁 | 加權進度統計、卡關求助專區置頂、時程警示、工作負荷分配 | `projectStore` |
| `src/views/MyTasksView.vue` | 個人任務台 | 「待我處理」「待他人審核」「需要審核」分組工作台、幕後付出紀錄 | `projectStore`, `uiStore` |
| `src/views/MembersView.vue` | 組員與合作頁 | 成員技能專長評級、週可用工時、任務分工分佈 | `projectStore` |
| `src/views/SettingsView.vue` | 專案設定頁 | 專案基本資料修改、雙軌成果審核開關、專案邀請碼產生、封存/刪除 | `projectStore`, `uiStore` |
| `src/views/ProfileView.vue` | 個人中心頁 | 個人基本資料檢視、修改職稱/工時/代表色/技能 | `authStore`, `uiStore` |
| `src/views/AuthView.vue` | 登入與註冊頁 | 登入/註冊模式切換、展示帳號快捷填入按鈕 | `authStore`, `uiStore` |
| `css/variables.css` | 設計變數 | Precision Teal 深淺主題、字體、陰影、圓角與間距 | 無 |
| `css/base.css` | 基礎樣式 | 標籤重置、滾動條樣式、按鈕 (`.btn-primary`, `.btn-secondary`)、表單控制項 | `variables.css` |
| `css/components.css` | 組件樣式 | `.navbar`, `.user-auth-badge`, `.btn-logout`, `.avatar`, `.badge`, `.card`, `.modal-*`, `.toast-*` | `variables.css` |
| `css/views.css` | 視圖樣式 | 專案卡片佈局、儀表板格線 (`.dashboard-grid`)、看板網格 (`.kanban-board-container`) | `variables.css` |
| `css/animations.css` | 動畫效果 | `@keyframes pulseHelp`, `@keyframes toastSlideIn`, `#confetti-canvas` | `variables.css` |

---

## Stitch 設計稿與 Vue 路由對照

| Stitch 桌面稿 | Stitch 手機稿 | 現有路由 |
| --- | --- | --- |
| `teamflow_2` | `teamflow_mobile_1` | `/projects` 專案總覽 |
| `teamflow_1` | `teamflow_mobile_2` | `/dashboard`、`/tasks`、`/my-tasks`、`/board`、`/members`、`/settings` |
| `teamflow_4` | `teamflow_mobile_3` | `/profile` 個人中心 |
| `teamflow_3` | `teamflow_mobile_4` | `/login` 登入、註冊及 Google 綁定確認 |

`/moru/connect`、編輯與加入專案的表單、通知、3D 路線圖及對話證據評分沿用共用色階、間距和控制項。任務清單預設依分區分組，兩種分組方式共用任務列，桌面右側顯示選取任務的狀態、資料與檢查清單。完整任務詳情可開啟工時、留言和編輯。分組方式、篩選與 AI 生成可在「篩選與分區管理」操作。

## 🔄 任務生命週期流轉與狀態校正 (Task Status Lifecycle)

```mermaid
flowchart LR
    A["待分派 (Backlog)<br/>無主責人"] -->|"🙋 接手 (指派組員)"| B["待處理 (To Do)<br/>已有人員接手"]
    B -->|"🚀 開始進行"| C["進行中 (In Progress)<br/>推進進度/填寫工時"]
    C -->|"⚠️ 遭遇瓶頸"| F["暫停/需協助 (Blocked)<br/>卡關求助專區置頂"]
    F -->|"🤝 排除障礙"| C
    C -->|"📤 提交成果審核"| D["待審核 (Review)<br/>雙軌審核機制把關"]
    D -->|"↩️ 退回修改 (附改善建議)"| C
    D -->|"✓ 審核通過結案"| E["已完成 (Done)<br/>觸發全螢幕彩帶慶祝 🎉"]
```

---

## 學校與班級

`src/stores/workspace.ts` 管理個人與班級團隊切換。專題清單與工作區依專題的 `classId` 顯示目前團隊的專題。`src/views/SchoolsView.vue` 獨立提供學校成員管理、班級建立與老師指派。`src/components/schools/ClassObservationPanel.vue` 可加入同校學生，並透過獨立的唯讀 API 顯示班級分工。

`server/schools.js` 管理學校身分、班級授權與首位管理員開通。`server/db.js` 的 v3 遷移新增學校資料及選填的專題班級參照。`server/provision-school.js` 由 TeamFlow 管理者開通學校與首位管理員，操作方式見 [README.md](README.md)。

## ⚡ 檔案閱讀與開發規範 (Developer Guidelines)

正式環境由 Vercel 提供 `dist/` 的 Vue 前端。`vercel.json` 將 `/api/*` 重寫到 Vercel Function `api/[...all].js`，由 `server.js` 處理請求，再透過 `server/db.js` 存取 Turso 資料庫。

本機開發時，Vite 在 `5174` 提供前端，並將 `/api` 請求代理到 `5173` 的 Node 後端。開發與驗證規範請見 [AGENTS.md](AGENTS.md)。啟動與資料庫設定請見 [README.md](README.md)。
