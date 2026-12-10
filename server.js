/**
 * ============================================================================
 * 模組名稱：前後端整合全端伺服器 (Fullstack Application Server & REST API)
 * 檔案路徑：server.js
 * 核心職責：整合 Node.js 原生 HTTP 伺服器、靜態前端資源託管、SQLite 資料庫 (node:sqlite)
 *          以及完整的 RESTful API 端點 (使用者 bcrypt 註冊/登入驗證、專案與任務 CRUD、權限隔離)。
 * 
 * 區塊導航索引 (Block Navigation Index)：
 * 1. [Line 25-50]  模組匯入、常數定義 (PORT: 5173, MIME_TYPES) 與 DB 連線
 * 2. [Line 52-95]  共用工具函式 (parseJsonBody, sendJson, getAuthUser, sanitizeUser)
 * 3. [Line 97-200] 身份驗證 API 路由 (/api/auth/register, /api/auth/login, /api/auth/me, /api/auth/logout)
 * 4. [Line 202-360]專案管理 API 路由 (GET /api/projects, POST /api/projects, GET /api/projects/:id, PUT, DELETE, join)
 * 5. [Line 362-460]任務管理 API 路由 (POST /api/projects/:id/tasks, PUT /api/tasks/:id, DELETE /api/tasks/:id)
 * 6. [Line 462-520]階段分區與留言 API 路由 (/api/projects/:id/phases, notes)
 * 7. [Line 522-570]前端靜態資源託管 (MIME-type 映射、SPA 路由 Fallback) 與伺服器監聽啟動
 * ============================================================================
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, initSchema } = require('./server/db.js');
const { generateJson, generatePhases, generateTasks } = require('./server/gemini');
const googleAuth = require('./server/google-auth');
const grades = require('./server/conversation-grades');
const moruLinks = require('./server/moru-links');
const schools = require('./server/schools');
const directMessages = require('./server/direct-messages');
const { hasMoruCredentials } = require('./server/moru-auth');

const PORT = 5173;
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

/**
 * Helper: Parse JSON Request Body (相容原生 HTTP 串流與 Vercel Serverless Function 預先解析)
 */
function parseJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object') return Promise.resolve(req.body);
    if (typeof req.body === 'string') {
      const trimmed = req.body.trim();
      if (!trimmed || trimmed === 'undefined' || trimmed === 'null') {
        return Promise.resolve({});
      }
      try {
        const parsed = JSON.parse(trimmed);
        return Promise.resolve(typeof parsed === 'object' && parsed !== null ? parsed : {});
      } catch (err) {
        // Fallback to stream parsing if string was invalid or partial
      }
    }
  }

  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
    });
    req.on('end', () => {
      const trimmed = (body || '').trim();
      // 空內容、純空白字元、null 或 undefined 均安全解析為空物件
      if (!trimmed || trimmed === 'undefined' || trimmed === 'null') {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(trimmed);
        resolve(typeof parsed === 'object' && parsed !== null ? parsed : {});
      } catch (err) {
        const snippet = trimmed.length > 80 ? trimmed.substring(0, 80) + '...' : trimmed;
        console.warn(`[JSON Parse Warning] ${req.method} ${req.url} - 請求內容非合法 JSON (${snippet})`);
        const parseErr = new Error('無效的 JSON 請求格式 (Invalid JSON)');
        parseErr.statusCode = 400;
        reject(parseErr);
      }
    });
    req.on('error', reject);
  });
}

/**
 * Helper: Send JSON Response
 */
function sendJson(res, statusCode, data, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    ...headers
  });
  res.end(JSON.stringify(data));
}

/**
 * ============================================================================
 * AI 大模型動態生成服務 (Gemini API & Dynamic Semantic Engine)
 * ============================================================================
 */
async function callGeminiApi(prompt, systemInstruction, apiKey) {
  // Checklist and keyword suggestions retain their existing local fallback.
  try {
    return await generateJson(prompt, systemInstruction, { apiKey });
  } catch {
    return null;
  }
}

/**
 * 智慧動態生成任務檢查清單 (依據任務標題、所屬分區與任務說明) (需求 9)
 */
async function generateChecklistDynamic(taskTitle, taskDescription, phaseTitle, phaseGoal, apiKey = null) {
  const prompt = `你是敏捷專案的技術主管。針對以下任務：
任務名稱：「${taskTitle}」
所屬分區：「${phaseTitle || '專案分區'}」
分區目標：「${phaseGoal || '達成階段里程碑'}」
任務說明：「${taskDescription || '無特別說明'}」

請針對此任務的技術與驗收細節，拆解出 3 到 6 項條理分明、可獨立勾選執行的步驟檢查清單 (Checklist items)。
每項檢查清單應為精簡的具體行動敘述（例如：「定義資料表關聯與建立索引結構」或「完成高保真 Mockup 並匯出設計元件標記」）。

請嚴格輸出符合以下 JSON 格式：
{
  "checklist": [
    "步驟一...",
    "步驟二...",
    "步驟三...",
    "步驟四..."
  ]
}`;

  const aiResult = await callGeminiApi(prompt, '你是一名嚴謹的技術指導，產出繁體中文 JSON 檢查清單。', apiKey);
  if (aiResult && Array.isArray(aiResult.checklist) && aiResult.checklist.length > 0) {
    return aiResult.checklist;
  }

  // 本地高階語意動態生成
  const cleanTitle = (taskTitle || '任務實作').trim();
  const fullContext = cleanTitle + ' ' + (taskDescription || '');
  const isDesign = /(設計|ui|ux|介面|原型|figma|視覺)/i.test(fullContext);
  const isBackend = /(api|後端|資料庫|sql|伺服器|架構|模組)/i.test(fullContext);
  const isFrontend = /(前端|畫面|組件|css|html|畫面|點擊)/i.test(fullContext);
  const isSpec = /(規格|需求|訪談|調研|文件|手冊|報告)/i.test(fullContext);

  if (isDesign) {
    return [
      `梳理「${cleanTitle}」的目標使用者流程與視覺層級規範`,
      `於 Figma 建立標準色票、字型階層與可複用組件庫`,
      `繪製高保真操作畫面並配置元件懸浮與點擊互動狀態`,
      `執行組內同儕介面走查，針對反饋微調間距與易讀性`,
      `匯出標註規格與切圖資源，登錄交付連結`
    ];
  }

  if (isBackend) {
    return [
      `確認「${cleanTitle}」之資料欄位模型與 API 請求/回應規格`,
      `撰寫關聯資料表 Schema，配置索引約束與外鍵關聯`,
      `實作後端 Controller 與 Service 業務處理邏輯`,
      `加入邊界條件檢核、防呆機制與標準錯誤代碼`,
      `執行本機端到端 API 呼叫測試並驗證回應結構`
    ];
  }

  if (isFrontend) {
    return [
      `分析「${cleanTitle}」所需的前端狀態流轉與視覺佈局結構`,
      `編寫語意化 HTML 骨幹並套用響應式 CSS 樣式規範`,
      `封裝資料綁定與事件監聽處理器，接入非同步 API`,
      `驗證跨尺寸裝置 (手機/平板/桌面) 排版一致性`,
      `測試極端長文字與空狀態視覺呈現`
    ];
  }

  if (isSpec) {
    return [
      `收集與歸納「${cleanTitle}」的利害關係人需求要點`,
      `撰寫條理清晰的章節大綱與專案功能邊界說明`,
      `繪製輔助示意圖表 (如流程圖、時序圖或線框圖)`,
      `組織小組共同檢閱會議並修正模糊用詞`,
      `定稿文件版本並匯出標準 PDF/Markdown 交付成果`
    ];
  }

  return [
    `確認「${cleanTitle}」之先備規格要求與驗收指標`,
    `擬定詳細執行步驟並準備所需之工具與參考資源`,
    `落實核心工作項目並進行階段性自我功能檢視`,
    `排查潛在異常與邊界問題，確保符合小組品質水準`,
    `上傳成果交付物或檔案連結，提請組員雙軌審查`
  ];
}

/**
 * 智慧動態生成所需專長關鍵字 (依據任務內容與說明) (需求 10)
 */
async function generateKeywordsDynamic(taskTitle, taskDescription, phaseTitle = '', apiKey = null) {
  const prompt = `你是技術主管。針對以下任務：
任務名稱：「${taskTitle}」
任務說明：「${taskDescription || ''}」
所屬分區：「${phaseTitle || ''}」

請分析此任務所需的最核心 2 到 4 項專業技能關鍵字標籤（例如：["UI設計", "Figma", "使用者研究"] 或 ["Node.js", "RESTful API", "資料庫設計"]）。
請嚴格輸出符合以下 JSON 格式：
{
  "keywords": ["技能一", "技能二", "技能三"]
}`;

  const aiResult = await callGeminiApi(prompt, '你是一名資深專案技術主管，產出繁體中文 JSON 關鍵字陣列。', apiKey);
  if (aiResult && Array.isArray(aiResult.keywords) && aiResult.keywords.length > 0) {
    return aiResult.keywords;
  }

  // 本地高階語意動態技能擷取
  const text = `${taskTitle} ${taskDescription} ${phaseTitle}`.toLowerCase();
  const skillDict = [
    { name: 'UI設計', pattern: /(ui|介面|版面|視覺|排版)/i },
    { name: 'UX研究', pattern: /(ux|體驗|易用性|旅程|調研|訪談)/i },
    { name: 'Figma', pattern: /(figma|原型|mockup|prototype)/i },
    { name: '前端開發', pattern: /(前端|frontend|html|css|javascript|vue|react)/i },
    { name: '後端開發', pattern: /(後端|backend|server|伺服器|node|express|python)/i },
    { name: 'API設計', pattern: /(api|rest|crud|端點|串接)/i },
    { name: '資料庫', pattern: /(資料庫|sql|sqlite|schema|erd|關聯)/i },
    { name: '測試驗收', pattern: /(測試|test|驗收|qa|除錯|debug)/i },
    { name: '規格制定', pattern: /(規格|srs|需求|分析|架構)/i },
    { name: '專案管理', pattern: /(專案|進度|時程|甘特圖|協調)/i },
    { name: '簡報文檔', pattern: /(簡報|文檔|報告|手冊|展示|slide)/i },
    { name: '雲端部署', pattern: /(部署|雲端|上線|devops|docker|環境)/i }
  ];

  const matched = [];
  skillDict.forEach(s => {
    if (s.pattern.test(text)) matched.push(s.name);
  });

  if (matched.length === 0) {
    matched.push('專案實作', '團隊協同');
  }

  return matched.slice(0, 4);
}

function sanitizeUser(userRow) {
  if (!userRow) return null;
  return {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    googleLinked: Boolean(userRow.google_sub),
    hasPassword: Boolean(userRow.password_enabled ?? !userRow.google_sub),
    role: userRow.role || '專案組員',
    avatar: userRow.avatar || null,
    avatarColor: userRow.avatar_color || '#6B8F77',
    weeklyCapacityHours: userRow.weekly_capacity_hours || 15,
    skills: JSON.parse(userRow.skills_json || '[]'),
    learningGoals: JSON.parse(userRow.learning_goals_json || '[]'),
    createdAt: userRow.created_at
  };
}

/**
 * Fast In-Memory Session Cache (有效減少跨國雲端資料庫往返延遲)
 */
const userSessionCache = new Map(); // token -> { user, expiresAt, cacheUntil }

/**
 * Helper: Authenticate User by Token (單一 JOIN 查詢 + 記憶體快取加速)
 */
async function getUserByToken(token) {
  if (!token || token.startsWith(googleAuth.codePrefix)) return null;
  const now = Date.now();
  const cached = userSessionCache.get(token);
  if (cached && cached.cacheUntil > now) {
    if (new Date(cached.expiresAt).getTime() > now) {
      return cached.user;
    } else {
      userSessionCache.delete(token);
      await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return null;
    }
  }

  // 透過單一 JOIN 查詢在 1 次資料庫往返內同時驗證 Session 與讀取使用者資料
  const row = await db.prepare(`
    SELECT u.*, s.expires_at as session_expires_at 
    FROM sessions s 
    JOIN users u ON s.user_id = u.id 
    WHERE s.token = ?
  `).get(token);

  if (!row) {
    userSessionCache.delete(token);
    return null;
  }

  if (new Date(row.session_expires_at).getTime() < now) {
    userSessionCache.delete(token);
    await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  const sanitized = sanitizeUser(row);
  userSessionCache.set(token, {
    user: sanitized,
    expiresAt: row.session_expires_at,
    cacheUntil: now + 15000 // 快取 15 秒，消除頻繁輪詢時的重複 DB 連線往返
  });

  return sanitized;
}

/**
 * Helper: Authenticate Request via Bearer Token
 */
function bearerToken(req) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.substring(7).trim();
}

async function getAuthUser(req) {
  return getUserByToken(bearerToken(req));
}

/**
 * Helper: Check if user has access to a project
 */
async function userHasProjectAccess(userId, projectId) {
  const memberRow = await db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  return !!memberRow;
}

/**
 * Project leadership is tied to the creator. Member roles are editable profile text.
 */
async function isProjectLeader(userId, projectId) {
  if (!userId || !projectId) return false;
  const projectRow = await db.prepare('SELECT created_by FROM projects WHERE id = ?').get(projectId);
  return projectRow?.created_by === userId;
}

function canChangeTaskAssignment(userId, leaderId, currentAssignee, nextAssignee, changesCollaborator) {
  if (userId === leaderId) return true;
  if (changesCollaborator) return false;
  return currentAssignee === nextAssignee
    || (!currentAssignee && nextAssignee === userId)
    || (currentAssignee === userId && !nextAssignee);
}

function projectInviteCode(project) {
  return project.invite_code || ('TF-' + project.id.replace(/^proj_/, '').substring(0, 8).toUpperCase());
}

function readProjectInvite(input) {
  let code = typeof input === 'string' ? input.trim() : '';
  if (code.includes('?') || code.includes('#')) {
    const suffix = code.slice(code.search(/[?#]/));
    const [query, fragment] = suffix.split('#', 2);
    const params = new URLSearchParams(query);
    const hash = new URLSearchParams(fragment);
    code = (hash.get('invite') ?? params.get('invite') ?? params.get('code') ?? '').trim();
  }
  if (code && !/^TF-/i.test(code)) {
    try {
      let decoded = Buffer.from(code, 'base64').toString('utf8');
      if (decoded.startsWith('%')) decoded = decodeURIComponent(decoded);
      const legacy = JSON.parse(decoded);
      if (typeof legacy?.inviteCode === 'string') code = legacy.inviteCode.trim();
    } catch {
      // Plain codes can also be entered without the TF- prefix.
    }
  }
  return code;
}

/**
 * Helper: Deduplicate Activity Logs (Filter duplicate activities within 3s window)
 */
function deduplicateActivities(activitiesList) {
  if (!Array.isArray(activitiesList)) return [];
  const result = [];
  const seenIds = new Set();
  const timesByActor = new Map();
  const windowMs = 3000;

  for (const act of activitiesList) {
    if (!act || typeof act !== 'object') continue;
    if (act.id && seenIds.has(act.id)) continue;

    const time = new Date(act.date || 0).getTime();
    if (Number.isFinite(time)) {
      let timesByAction = timesByActor.get(act.actorId);
      if (!timesByAction) {
        timesByAction = new Map();
        timesByActor.set(act.actorId, timesByAction);
      }
      let times = timesByAction.get(act.action);
      if (!times) {
        times = new Map();
        timesByAction.set(act.action, times);
      }

      // Each bucket holds at most one accepted entry. Only adjacent buckets can overlap the window.
      const bucket = Math.floor(time / windowMs);
      const previous = times.get(bucket - 1) ?? -Infinity;
      const next = times.get(bucket + 1) ?? Infinity;
      if (times.has(bucket) || Math.abs(time - previous) < windowMs || Math.abs(time - next) < windowMs) continue;
      times.set(bucket, time);
    }
    if (act.id) seenIds.add(act.id);
    result.push(act);
  }
  return result;
}

async function readBatch(statements) {
  const results = await db.batch(statements, 'read');
  return results.map(result => result.rows);
}

/**
 * Helper: Build full project object for frontend
 */
async function getFullProject(projectId, requestingUserId = null) {

  const [[projectRow], memberRows, phaseRows, taskRows, noteRows, aiLogRows] = await readBatch([
    { sql: 'SELECT p.*, c.school_id FROM projects p LEFT JOIN school_classes c ON c.id = p.class_id WHERE p.id = ?', args: [projectId] },
    { sql: `
      SELECT u.id, u.name, u.email, u.avatar, u.avatar_color,
             COALESCE(pm.member_role, u.role, '專案組員') as role,
             COALESCE(pm.weekly_capacity_hours, u.weekly_capacity_hours, 15) as weekly_capacity_hours,
             COALESCE(pm.skills_json, u.skills_json, '[]') as skills_json,
             COALESCE(pm.learning_goals_json, u.learning_goals_json, '[]') as learning_goals_json
      FROM project_members pm
      JOIN users u ON pm.user_id = u.id
      WHERE pm.project_id = ?
      ORDER BY pm.joined_at ASC
    `, args: [projectId] },
    { sql: 'SELECT * FROM phases WHERE project_id = ? ORDER BY phase_order ASC', args: [projectId] },
    { sql: 'SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at DESC', args: [projectId] },
    { sql: 'SELECT * FROM collaboration_notes WHERE project_id = ? ORDER BY created_at DESC', args: [projectId] },
    { sql: 'SELECT * FROM ai_logs WHERE project_id = ? ORDER BY created_at DESC', args: [projectId] }
  ]);

  if (!projectRow) return null;

  const members = memberRows.map(m => ({
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.role || '專案組員',
    avatar: m.avatar || null,
    avatarColor: m.avatar_color || '#6B8F77',
    weeklyCapacityHours: Number(m.weekly_capacity_hours) || 15,
    skills: JSON.parse(m.skills_json || '[]'),
    learningGoals: JSON.parse(m.learning_goals_json || '[]')
  }));

  const phases = phaseRows.map(p => ({
    id: p.id,
    projectId: p.project_id,
    title: p.title,
    goal: p.goal || '',
    order: p.phase_order
  }));

  const tasks = taskRows.map(t => ({
    id: t.id,
    projectId: t.project_id,
    phaseId: t.phase_id,
    title: t.title,
    description: t.description || '',
    status: t.status,
    priority: t.priority,
    difficulty: t.difficulty,
    estimatedHours: t.estimated_hours,
    actualHours: t.actual_hours,
    progress: t.progress,
    dueDate: t.due_date || '',
    assigneeId: t.assignee_id || '',
    collaboratorId: t.collaborator_id || '',
    requiredSkills: JSON.parse(t.required_skills_json || '[]'),
    checklist: JSON.parse(t.checklist_json || '[]'),
    blocker: JSON.parse(t.blocker_json || 'null'),
    reviews: JSON.parse(t.reviews_json || '[]'),
    comments: JSON.parse(t.comments_json || '[]'),
    activities: JSON.parse(t.activities_json || '[]'),
    createdAt: t.created_at,
    updatedAt: t.updated_at
  }));

  const collaborationNotes = noteRows.map(n => ({
    id: n.id,
    projectId: n.project_id,
    author: n.author_name,
    content: n.content,
    createdAt: n.created_at
  }));

  const aiLogs = aiLogRows.map(l => ({
    id: l.id,
    projectId: l.project_id,
    actionType: l.action_type,
    title: l.title,
    summary: l.summary,
    details: JSON.parse(l.details_json || '{}'),
    createdAt: l.created_at
  }));

  const taskCount = tasks.length;
  const doneTasksCount = tasks.filter(t => t.status === 'done').length;
  const progress = taskCount > 0 ? Math.round((doneTasksCount / taskCount) * 100) : 0;

  return {
    id: projectRow.id,
    classId: projectRow.class_id,
    schoolId: projectRow.school_id,
    inviteCode: projectInviteCode(projectRow),
    title: projectRow.title,
    description: projectRow.description || '',
    goal: projectRow.goal ?? projectRow.description ?? '',
    canManagePhases: memberRows.some(member => member.id === requestingUserId),
    status: projectRow.status,
    startDate: projectRow.start_date || '',
    dueDate: projectRow.due_date || '',
    requireReview: Boolean(projectRow.require_review),
    createdBy: projectRow.created_by,
    createdAt: projectRow.created_at,
    taskCount,
    progress,
    members,
    phases,
    tasks,
    collaborationNotes,
    aiLogs,
    aiRecommendationLogs: aiLogs
  };
}

// ============================================================================
// Real-time Collaboration Event Bus (Server-Sent Events)
// ============================================================================
const sseClients = new Set();
const sseTickets = new Map(); // ticket -> { userId, expiresAt }

function cleanExpiredTickets() {
  const now = Date.now();
  for (const [t, data] of sseTickets.entries()) {
    if (data.expiresAt <= now) {
      sseTickets.delete(t);
    }
  }
}
function broadcastSyncEvent(eventData) {
  if (sseClients.size === 0) return;
  const payload = `data: ${JSON.stringify(eventData)}\n\n`;
  for (const client of sseClients) {
    if (eventData.targetUserId && client.userId !== eventData.targetUserId) continue;
    try {
      if (!client.res.destroyed && !client.res.writableEnded) {
        client.res.write(payload);
        if (typeof client.res.flush === 'function') {
          client.res.flush();
        }
      } else {
        sseClients.delete(client);
      }
    } catch (e) {
      sseClients.delete(client);
    }
  }
}

/**
 * Main HTTP Server Request Handler
 */
async function handleRequest(req, res) {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost:5173'}`);
  const pathname = parsedUrl.pathname;
  const method = req.method.toUpperCase();

  if (pathname.startsWith('/api/') && method !== 'OPTIONS') {
    try {
      await initSchema();
    } catch (error) {
      console.error('[Turso Init Error]', error);
      sendJson(res, 503, { success: false, error: '資料庫暫時無法使用，請稍後再試。' });
      return;
    }
  }

  const authorizeMoru = pathname === '/api/moru/link/authorize';
  const exchangeMoru = pathname === '/api/moru/link/exchange';
  const listMoruProjects = pathname === '/api/moru/projects';
  const revokeMoru = pathname === '/api/moru/link/revoke';
  const profileMoruLink = pathname === '/api/profile/moru-link';
  if (authorizeMoru || exchangeMoru || listMoruProjects || revokeMoru || profileMoruLink) {
    const headers = { 'Cache-Control': 'no-store' };
    const allowedMethods = profileMoruLink ? ['GET', 'DELETE'] : ['POST'];
    if (!allowedMethods.includes(method)) {
      const allow = allowedMethods.join(', ');
      sendJson(res, 405, { error: '請使用 ' + allow + '。', code: 'method_not_allowed' }, { ...headers, Allow: allow });
      return;
    }
    try {
      let result;
      if (authorizeMoru || profileMoruLink) {
        const user = await getAuthUser(req);
        if (!user) throw new grades.GradeError(401, 'login_required', '請先登入 TeamFlow。');
        if (authorizeMoru) result = await moruLinks.authorize(user.id, await grades.readBody(req));
        else if (method === 'GET') result = await moruLinks.getLinkStatus(user.id);
        else result = await moruLinks.revokeOwnLink(user.id);
      } else {
        if (!hasMoruCredentials(req)) {
          throw new grades.GradeError(401, 'invalid_service_credentials', 'Moru 服務憑證無效。');
        }
        const body = await grades.readBody(req);
        if (exchangeMoru) result = await moruLinks.exchange(body);
        else if (revokeMoru) result = await moruLinks.revoke(body);
        else result = await moruLinks.listProjects(body);
      }
      sendJson(res, 200, result, headers);
    } catch (err) {
      if (err instanceof grades.GradeError) {
        sendJson(res, err.status, { error: err.message, code: err.code }, headers);
      } else {
        console.error('[Moru link] Request failed', err.name);
        sendJson(res, 503, { error: 'Moru 帳號綁定暫時無法使用。', code: 'service_unavailable' }, headers);
      }
    }
    return;
  }

  const moruContextRoute = pathname === '/api/moru/project-context' && method === 'POST';
  const moruGradeRoute = pathname === '/api/moru/conversation-grades';
  const gradeRoute = ['GET', 'POST'].includes(method) && pathname.match(/^\/api\/projects\/([^/]+)\/(?:conversation-grades|moru-grades)$/);
  if (moruContextRoute || moruGradeRoute || gradeRoute) {
    const headers = { 'Cache-Control': 'no-store' };
    const deadline = Date.now() + 55_000;
    try {
      if (moruContextRoute) {
        sendJson(res, 200, await grades.projectContext(req), headers);
        return;
      }
      if (moruGradeRoute) {
        if (method !== 'POST') {
          sendJson(res, 405, { error: '請使用 POST。', code: 'method_not_allowed' }, { ...headers, Allow: 'POST' });
          return;
        }
        if (!hasMoruCredentials(req)) {
          throw new grades.GradeError(401, 'invalid_service_credentials', 'Moru 服務憑證無效。');
        }
        sendJson(res, 200, await grades.submitMoruGrade(await grades.readBody(req), deadline), headers);
        return;
      }
      const user = await getAuthUser(req);
      if (!user) throw new grades.GradeError(401, 'login_required', '請先登入 TeamFlow。');
      let projectId;
      try {
        projectId = decodeURIComponent(gradeRoute[1]);
      } catch {
        throw new grades.GradeError(400, 'invalid_project', '專題識別碼無效。');
      }
      if (!grades.isId(projectId) || !grades.isId(user.id)) {
        throw new grades.GradeError(400, 'invalid_id', '專題或成員識別碼無效。');
      }
      if (!await userHasProjectAccess(user.id, projectId)) throw grades.noAccess();
      const result = method === 'POST'
        ? await grades.submitGrade(await grades.readBody(req), projectId, user.id, deadline)
        : await grades.listGrades(projectId, user.id, parsedUrl.searchParams.get('before'));
      sendJson(res, 200, result, headers);
    } catch (err) {
      if (err instanceof grades.GradeError) {
        if (err.status >= 500) console.warn('[Conversation grades]', err.code);
        sendJson(res, err.status, { error: err.message, code: err.code }, headers);
      } else {
        console.error('[Conversation grades] Request failed', err.name);
        sendJson(res, 503, { error: '對話評分暫時無法使用，請稍後再試。', code: 'service_unavailable' }, headers);
      }
    }
    return;
  }

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Credentials': 'true'
    });
    res.end();
    return;
  }

  // ==========================================================================
  // API ROUTE HANDLER
  // ==========================================================================
  if (pathname.startsWith('/api/')) {
    try {
      if (pathname === '/api/public/activity-summary' && method === 'GET') {
        const totals = await db.prepare(`
          SELECT COUNT(*) AS total_tasks,
                 COUNT(CASE WHEN status = 'done' THEN 1 END) AS completed_tasks,
                 (SELECT COUNT(DISTINCT user_id) FROM project_members) AS member_count
          FROM tasks
        `).get();
        sendJson(res, 200, {
          totalTasks: Number(totals.total_tasks),
          completedTasks: Number(totals.completed_tasks),
          memberCount: Number(totals.member_count)
        }, { 'Cache-Control': 'public, max-age=0, s-maxage=60' });
        return;
      }

      // 0.0 Issue Short-lived One-time Ticket for SSE: POST /api/sync/ticket
      if (pathname === '/api/sync/ticket' && method === 'POST') {
        const authUser = await getAuthUser(req);
        if (!authUser) {
          sendJson(res, 401, { success: false, error: '未授權存取，無法發行連線 Ticket！' });
          return;
        }
        cleanExpiredTickets();
        const ticket = 'sct_' + crypto.randomBytes(16).toString('hex');
        sseTickets.set(ticket, {
          userId: authUser.id,
          expiresAt: Date.now() + 30000 // 30 秒短效一次性
        });
        sendJson(res, 200, { success: true, ticket });
        return;
      }

      // 0.1 Real-time Collaboration SSE Stream: GET /api/sync/events
      if (pathname === '/api/sync/events' && method === 'GET') {
        const ticketParam = parsedUrl.searchParams.get('ticket');
        let user = null;

        // 優先以短效一次性 Ticket 驗證（用完即焚）
        if (ticketParam && sseTickets.has(ticketParam)) {
          const ticketData = sseTickets.get(ticketParam);
          sseTickets.delete(ticketParam);
          if (ticketData && ticketData.expiresAt > Date.now()) {
            const rawUser = await db.prepare('SELECT * FROM users WHERE id = ?').get(ticketData.userId);
            if (rawUser) user = sanitizeUser(rawUser);
          }
        }

        // 備援方案 1：Authorization Header
        if (!user) {
          const authHeader = req.headers['authorization'];
          if (authHeader && authHeader.startsWith('Bearer ')) {
            user = await getUserByToken(authHeader.substring(7).trim());
          }
        }

        // 備援方案 2：HttpOnly Cookie (teamflow_token)
        if (!user && req.headers.cookie) {
          const match = req.headers.cookie.match(/teamflow_token=([^;]+)/);
          if (match) user = await getUserByToken(match[1].trim());
        }

        // 備援方案 3：舊版 Query token 相容
        if (!user) {
          const queryToken = parsedUrl.searchParams.get('token');
          if (queryToken) user = await getUserByToken(queryToken);
        }

        if (!user) {
          sendJson(res, 401, { success: false, error: 'SSE 連線認證失敗：未提供有效之連線 Ticket 或憑證！' });
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
          'Access-Control-Allow-Origin': '*'
        });
        if (typeof res.flushHeaders === 'function') {
          res.flushHeaders();
        }
        if (req.socket) {
          req.socket.setNoDelay(true);
        }

        // Send retry directive and initial connect ping to establish instant tunnel flow
        res.write('retry: 1500\n\n');
        res.write(`: open connection padding ${' '.repeat(1024)}\n\n`);
        res.write(`data: ${JSON.stringify({ type: 'CONNECTED', userId: user ? user.id : null, time: Date.now() })}\n\n`);
        if (typeof res.flush === 'function') {
          res.flush();
        }

        const client = {
          id: crypto.randomBytes(8).toString('hex'),
          userId: user ? user.id : null,
          res
        };
        sseClients.add(client);

        let heartbeat = null;
        let safeTimeout = null;

        const cleanupClient = () => {
          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
          if (safeTimeout) {
            clearTimeout(safeTimeout);
            safeTimeout = null;
          }
          sseClients.delete(client);
        };

        // 心跳機制（每 6 秒一次）
        heartbeat = setInterval(() => {
          try {
            if (!client.res.destroyed && !client.res.writableEnded) {
              client.res.write(': ping\n\n');
              if (typeof client.res.flush === 'function') {
                client.res.flush();
              }
            } else {
              cleanupClient();
            }
          } catch (e) {
            cleanupClient();
          }
        }, 6000);

        // Vercel Serverless Function 逾時保護（預設 15 秒限制，設定 9 秒安全上限以優雅結束回應，避免 15s Task timed out 報錯）
        const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
        const maxDurationMs = isServerless ? 9000 : 55000;

        safeTimeout = setTimeout(() => {
          try {
            if (!client.res.destroyed && !client.res.writableEnded) {
              // 發送連線優雅循環指示，並安全結束 HTTP 回應 (狀態碼 200)
              client.res.write(`data: ${JSON.stringify({ type: 'CYCLE', message: 'SSE connection cycle reached safe limit.' })}\n\n`);
              if (typeof client.res.flush === 'function') {
                client.res.flush();
              }
              client.res.end();
            }
          } catch (e) {
            // 忽略結束時可能已斷開的錯誤
          } finally {
            cleanupClient();
          }
        }, maxDurationMs);

        req.on('close', () => {
          cleanupClient();
        });
        return;
      }
      if (method === 'GET' && (pathname === '/api/auth/google/start' || pathname === '/api/auth/google/callback')) {
        const settings = googleAuth.config();
        if (!settings) return googleAuth.redirect(res, '/login?google=unavailable');
        if (pathname.endsWith('/start')) {
          const start = googleAuth.start(settings);
          return googleAuth.redirect(res, start.url, [start.stateCookie, googleAuth.clearConfirmation(settings)]);
        }
        await googleAuth.callback(req, res, parsedUrl, settings);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/google/session') {
        const settings = googleAuth.config();
        const cacheHeaders = { 'Cache-Control': 'no-store' };
        if (!settings) {
          sendJson(res, 503, { success: false, error: 'Google 登入尚未設定。' }, cacheHeaders);
          return;
        }
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
          sendJson(res, 415, { success: false, error: 'Google 登入請求格式不正確。' }, cacheHeaders);
          return;
        }
        const session = await googleAuth.exchange(req);
        const headers = { ...cacheHeaders, 'Set-Cookie': googleAuth.clearHandoff(settings) };
        if (!session) {
          sendJson(res, 401, { success: false, error: 'Google 登入已過期，請重新開始。' }, headers);
          return;
        }
        sendJson(res, 200, { success: true, token: session.token, user: sanitizeUser(session.user) }, headers);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/google/confirm') {
        const settings = googleAuth.config();
        const cacheHeaders = { 'Cache-Control': 'no-store' };
        if (!settings) {
          sendJson(res, 503, { success: false, error: 'Google 登入尚未設定。' }, cacheHeaders);
          return;
        }
        if (req.headers.origin !== settings.origin || req.headers['content-type']?.split(';')[0] !== 'application/json') {
          sendJson(res, 403, { success: false, error: '請從 TeamFlow 登入頁確認 Google 綁定。' }, cacheHeaders);
          return;
        }
        const { confirm, password } = await parseJsonBody(req);
        if (typeof confirm !== 'boolean') {
          sendJson(res, 400, { success: false, error: '請選擇是否綁定 Google 帳號。' }, cacheHeaders);
          return;
        }
        const result = await googleAuth.confirmLink(req, settings, confirm, password);
        const headers = result.retry ? cacheHeaders : { ...cacheHeaders, 'Set-Cookie': googleAuth.clearConfirmation(settings) };
        if (result.error) {
          sendJson(res, result.status, { success: false, error: result.error }, headers);
        } else if (result.cancelled) {
          sendJson(res, 200, { success: true }, headers);
        } else {
          sendJson(res, 200, { success: true, token: result.token, user: sanitizeUser(result.user) }, headers);
        }
        return;
      }

      // 1. Auth: Register
      if (pathname === '/api/auth/register' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { name, email, password, role, avatarColor, weeklyCapacityHours } = body;

        if (!name || !email || !password) {
          sendJson(res, 400, { success: false, error: '姓名、Email 與密碼為必填欄位！' });
          return;
        }

        if (password.length < 6) {
          sendJson(res, 400, { success: false, error: '密碼長度至少需 6 個字元！' });
          return;
        }

        if (weeklyCapacityHours !== undefined && (isNaN(Number(weeklyCapacityHours)) || Number(weeklyCapacityHours) < 1)) {
          sendJson(res, 400, { success: false, error: '每週可用承載工時必須至少為 1 小時！' });
          return;
        }

        const cleanEmail = email.trim().toLowerCase();
        const userId = 'user_' + crypto.randomBytes(8).toString('hex');
        const passwordHash = bcrypt.hashSync(password, 10);
        const now = new Date().toISOString();

        const inserted = await db.prepare(`
          INSERT INTO users (id, name, email, password_hash, role, avatar_color, weekly_capacity_hours, skills_json, learning_goals_json, created_at, password_enabled)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
          ON CONFLICT (email) DO NOTHING
          RETURNING id
        `).get(
          userId,
          name.trim(),
          cleanEmail,
          passwordHash,
          role ? role.trim() : '專案組員',
          avatarColor || '#6B8F77',
          Number(weeklyCapacityHours) || 15,
          '[]',
          '[]',
          now
        );
        if (!inserted) {
          sendJson(res, 409, { success: false, error: '此 Email 已被註冊，請使用原本的登入方式。' });
          return;
        }

        // Generate session token
        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        await db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
          token,
          userId,
          now,
          expiresAt
        );

        const newUser = sanitizeUser(await db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
        sendJson(res, 201, { success: true, token, user: newUser });
        return;
      }

      // 2. Auth: Login
      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { email, password } = body;

        if (!email || !password) {
          sendJson(res, 400, { success: false, error: '請輸入 Email 與密碼！' });
          return;
        }

        const cleanEmail = email.trim().toLowerCase();
        const userRow = await db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
        if (!userRow) {
          sendJson(res, 401, { success: false, error: '帳號或密碼錯誤，請確認後重試！' });
          return;
        }

        const isMatch = Boolean(userRow.password_enabled ?? !userRow.google_sub)
          && bcrypt.compareSync(password, userRow.password_hash);
        if (!isMatch) {
          sendJson(res, 401, { success: false, error: '帳號或密碼錯誤，請確認後重試！' });
          return;
        }

        const token = crypto.randomBytes(32).toString('hex');
        const now = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        await db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
          token,
          userRow.id,
          now,
          expiresAt
        );

        sendJson(res, 200, { success: true, token, user: sanitizeUser(userRow) });
        return;
      }

      // 3. Auth: Current User Profile
      if (pathname === '/api/auth/me' && method === 'GET') {
        const user = await getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { success: false, error: '未登入或認證工作階段已過期！' });
          return;
        }
        sendJson(res, 200, { success: true, user });
        return;
      }

      // 4. Auth: Logout
      if (pathname === '/api/auth/logout' && method === 'POST') {
        const authHeader = req.headers['authorization'];
        if (authHeader && authHeader.startsWith('Bearer ')) {
          const token = authHeader.substring(7).trim();
          userSessionCache.delete(token);
          await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
        }
        sendJson(res, 200, { success: true, message: '已成功登出！' });
        return;
      }

      // 5. Auth: Update User Profile (支援 PUT /api/auth/me 與 PUT /api/auth/profile)
      if ((pathname === '/api/auth/me' || pathname === '/api/auth/profile') && method === 'PUT') {
        const user = await getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { success: false, error: '未授權存取，請重新登入！' });
          return;
        }
        const body = await parseJsonBody(req);
        const { name, role, avatar, avatarColor, weeklyCapacityHours, skills, learningGoals } = body;

        const resolvedAvatarColor = avatarColor || body.avatar_color || null;
        const resolvedCapacity = weeklyCapacityHours !== undefined ? Number(weeklyCapacityHours) : (body.weekly_capacity_hours !== undefined ? Number(body.weekly_capacity_hours) : null);

        if (resolvedCapacity !== null && (isNaN(resolvedCapacity) || resolvedCapacity < 1)) {
          sendJson(res, 400, { success: false, error: '每週可用承載工時必須至少為 1 小時！' });
          return;
        }

        const resolvedSkills = skills !== undefined ? (typeof skills === 'string' ? skills : JSON.stringify(skills)) : (body.skills_json ? (typeof body.skills_json === 'string' ? body.skills_json : JSON.stringify(body.skills_json)) : null);
        const resolvedGoals = learningGoals !== undefined ? (typeof learningGoals === 'string' ? learningGoals : JSON.stringify(learningGoals)) : (body.learning_goals_json ? (typeof body.learning_goals_json === 'string' ? body.learning_goals_json : JSON.stringify(body.learning_goals_json)) : null);

        await db.prepare(`
          UPDATE users SET
            name = COALESCE(?, name),
            role = COALESCE(?, role),
            avatar = COALESCE(?, avatar),
            avatar_color = COALESCE(?, avatar_color),
            weekly_capacity_hours = COALESCE(?, weekly_capacity_hours),
            skills_json = COALESCE(?, skills_json),
            learning_goals_json = COALESCE(?, learning_goals_json)
          WHERE id = ?
        `).run(
          name ? name.trim() : null,
          role ? role.trim() : null,
          avatar !== undefined ? avatar : null,
          resolvedAvatarColor,
          resolvedCapacity,
          resolvedSkills,
          resolvedGoals,
          user.id
        );

        const updatedUser = sanitizeUser(await db.prepare('SELECT * FROM users WHERE id = ?').get(user.id));
        const authHeader = req.headers['authorization'];
        if (authHeader && authHeader.startsWith('Bearer ')) {
          userSessionCache.delete(authHeader.substring(7).trim());
        }
        sendJson(res, 200, { success: true, user: updatedUser });
        return;
      }

      if (method === 'GET' && pathname === '/api/sync/status') {
        const token = bearerToken(req);
        const versions = token && !token.startsWith(googleAuth.codePrefix) ? await db.prepare(`
          SELECT u.notification_revision, p.id, p.summary_revision, p.detail_revision, pm.private_revision
          FROM sessions s JOIN users u ON u.id = s.user_id
          LEFT JOIN project_members pm ON pm.user_id = u.id
          LEFT JOIN projects p ON p.id = pm.project_id
          WHERE s.token = ? AND julianday(s.expires_at) > julianday('now') ORDER BY pm.project_id
        `).all(token) : [];
        if (!versions.length) {
          sendJson(res, 401, { success: false, error: '未登入或憑證已過期，請重新登入！' });
          return;
        }
        sendJson(res, 200, {
          notifications: versions[0]?.notification_revision ?? 0,
          projects: versions.filter(row => row.id).map(row => ({
            id: row.id, summary: row.summary_revision, detail: row.detail_revision, personal: row.private_revision
          }))
        }, { 'Cache-Control': 'private, no-store' });
        return;
      }

      // Check Authentication for all other API endpoints
      const authUser = await getAuthUser(req);
      if (!authUser) {
        sendJson(res, 401, { success: false, error: '未登入或憑證已過期，請重新登入！' });
        return;
      }

      if (pathname === '/api/schools' && method === 'GET') {
        sendJson(res, 200, { schools: await schools.listSchools(authUser.id) }, { 'Cache-Control': 'private, no-store' });
        return;
      }

      const schoolRoute = pathname.match(/^\/api\/schools\/([\w-]+)\/(members|classes)$/);
      if (schoolRoute) {
        const [, schoolId, action] = schoolRoute;
        const headers = { 'Cache-Control': 'private, no-store' };
        if (action === 'members' && method === 'GET') {
          sendJson(res, 200, { members: await schools.listSchoolMembers(schoolId, authUser.id) }, headers);
          return;
        }
        if (action === 'members' && method === 'PUT') {
          const body = await parseJsonBody(req);
          sendJson(res, 200, await schools.setSchoolMember(schoolId, authUser.id, body?.email, body?.role), headers);
          return;
        }
        if (action === 'classes' && method === 'POST') {
          const body = await parseJsonBody(req);
          sendJson(res, 201, await schools.createClass(schoolId, authUser.id, body?.name), headers);
          return;
        }
      }

      const observationWorkspace = pathname.match(/^\/api\/school-classes\/([\w-]+)\/projects\/([\w-]+)\/workspace$/);
      if (observationWorkspace && method === 'GET') {
        const [, classId, projectId] = observationWorkspace;
        const role = await schools.classProjectRole(classId, projectId, authUser.id);
        const headers = { 'Cache-Control': 'private, no-store' };
        if (!role) {
          sendJson(res, 403, { error: '你無法檢視這個班級專題。' }, headers);
          return;
        }
        const project = await getFullProject(projectId, authUser.id);
        if (!project || project.classId !== classId) {
          sendJson(res, 404, { error: '找不到這個班級專題。' }, headers);
          return;
        }
        delete project.inviteCode;
        delete project.collaborationNotes;
        project.aiLogs = [];
        project.aiRecommendationLogs = [];
        project.canManagePhases = false;
        for (const member of project.members) delete member.email;
        if (role === 'admin') {
          for (const task of project.tasks) {
            task.comments = [];
            task.activities = (task.activities || []).filter(activity => activity.type !== 'comment');
          }
        }
        sendJson(res, 200, { project, canComment: role === 'teacher' || role === 'student' }, headers);
        return;
      }

      const classProjectRoute = pathname.match(/^\/api\/school-classes\/([\w-]+)\/projects\/([\w-]+)$/);
      if (classProjectRoute) {
        const [, classId, projectId] = classProjectRoute;
        const headers = { 'Cache-Control': 'private, no-store' };
        if (method === 'GET') {
          sendJson(res, 200, await schools.observeClassProject(classId, projectId, authUser.id), headers);
          return;
        }
        sendJson(res, 405, { success: false, error: '此操作不適用於班級專題。' }, { ...headers, Allow: 'GET' });
        return;
      }

      const deleteClassRoute = pathname.match(/^\/api\/school-classes\/([\w-]+)$/);
      if (deleteClassRoute && method === 'DELETE') {
        await schools.deleteClass(deleteClassRoute[1], authUser.id);
        sendJson(res, 200, { success: true }, { 'Cache-Control': 'private, no-store' });
        return;
      }

      const classRoute = pathname.match(/^\/api\/school-classes\/([\w-]+)\/(observation|students(?:\/([\w-]+))?|teachers\/([\w-]+))$/);
      if (classRoute) {
        const [, classId, action, studentId, teacherId] = classRoute;
        const headers = { 'Cache-Control': 'private, no-store' };
        if (action === 'observation' && method === 'GET') {
          sendJson(res, 200, await schools.observeClass(classId, authUser.id), headers);
          return;
        }
        if (action === 'students' && method === 'PUT') {
          const body = await parseJsonBody(req);
          sendJson(res, 200, await schools.addClassStudent(classId, authUser.id, body?.email), headers);
          return;
        }
        if (studentId && method === 'DELETE') {
          await schools.removeClassStudent(classId, authUser.id, studentId);
          sendJson(res, 200, { success: true }, headers);
          return;
        }
        if (teacherId && (method === 'PUT' || method === 'DELETE')) {
          await schools.setTeacherAssignment(classId, authUser.id, teacherId, method === 'PUT');
          sendJson(res, 200, { success: true }, headers);
          return;
        }
      }

      if (method === 'POST' && (pathname === '/api/auth/google/link/start' || pathname === '/api/auth/google/link/complete')) {
        const settings = googleAuth.config();
        const headers = { 'Cache-Control': 'no-store' };
        if (!settings) {
          sendJson(res, 503, { success: false, error: 'Google 登入尚未設定。' }, headers);
          return;
        }
        const token = req.headers.authorization.substring(7).trim();
        if (pathname.endsWith('/start')) {
          if (!authUser.hasPassword || authUser.googleLinked) {
            sendJson(res, 409, { success: false, error: '此帳號目前無法新增 Google 綁定。' }, headers);
            return;
          }
          const start = googleAuth.start(settings, token);
          sendJson(res, 200, { success: true, url: start.url }, { ...headers, 'Set-Cookie': start.stateCookie });
          return;
        }

        const result = await googleAuth.link(req, settings, authUser.id, token);
        const responseHeaders = { ...headers, 'Set-Cookie': googleAuth.clearLink(settings) };
        if (!result.user) {
          sendJson(res, result.status, { success: false, error: result.error }, responseHeaders);
          return;
        }
        userSessionCache.delete(token);
        sendJson(res, 200, { success: true, user: sanitizeUser(result.user) }, responseHeaders);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/password') {
        const { password } = await parseJsonBody(req);
        const headers = { 'Cache-Control': 'no-store' };
        if (typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
          sendJson(res, 400, { success: false, error: '密碼至少 6 個字元，且不得超過 72 位元組。' }, headers);
          return;
        }
        if (!authUser.googleLinked || authUser.hasPassword) {
          sendJson(res, 409, { success: false, error: '此帳號無法設定首次登入密碼。' }, headers);
          return;
        }
        const token = req.headers.authorization.substring(7).trim();
        const passwordHash = await bcrypt.hash(password, 10);
        const user = await db.prepare(`
          UPDATE users SET password_hash = ?, password_enabled = 1
          WHERE id = ? AND google_sub IS NOT NULL AND password_enabled = 0
            AND EXISTS (SELECT 1 FROM sessions WHERE token = ? AND user_id = ? AND expires_at > ?)
          RETURNING *
        `).get(passwordHash, authUser.id, token, authUser.id, new Date().toISOString());
        if (!user) {
          sendJson(res, 409, { success: false, error: '此帳號已有密碼，或登入工作階段已失效。' }, headers);
          return;
        }
        userSessionCache.delete(token);
        sendJson(res, 200, { success: true, user: sanitizeUser(user) }, headers);
        return;
      }

      // ======================================================================
      // 5.1 Notifications: List
      // ======================================================================
      if (pathname === '/api/direct-messages/contacts' && method === 'GET') {
        const contacts = await directMessages.listContacts(authUser.id);
        sendJson(res, 200, { contacts }, { 'Cache-Control': 'private, no-store' });
        return;
      }

      const directThread = pathname.match(/^\/api\/direct-messages\/([\w-]+)\/([\w-]+)$/);
      if (directThread && ['GET', 'POST', 'PUT'].includes(method)) {
        const [, projectId, peerId] = directThread;
        const headers = { 'Cache-Control': 'private, no-store' };
        const forbidden = () => sendJson(res, 403, { error: '你和對方必須是同一專題的組員，才能使用私訊。' }, headers);
        if (method === 'GET') {
          const before = Number(parsedUrl.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
          if (!Number.isSafeInteger(before) || before < 1) {
            sendJson(res, 400, { error: '無法讀取這一頁私訊。' }, headers);
            return;
          }
          const thread = await directMessages.listMessages(projectId, authUser.id, peerId, before);
          if (!thread) return forbidden();
          sendJson(res, 200, thread, headers);
          return;
        }

        const body = await parseJsonBody(req);
        if (method === 'PUT') {
          if (!Number.isSafeInteger(body?.through) || body.through < 1) {
            sendJson(res, 400, { error: '無法標示私訊為已讀。' }, headers);
            return;
          }
          await directMessages.markRead(projectId, authUser.id, peerId, body.through);
          sendJson(res, 200, { success: true }, headers);
          return;
        }
        const text = typeof body?.text === 'string' ? body.text.trim() : '';
        if (!text || text.length > 2000) {
          sendJson(res, 400, { error: '私訊須為 1 至 2000 個字。' }, headers);
          return;
        }
        const result = await directMessages.sendMessage(projectId, authUser, peerId, text);
        if (!result) return forbidden();
        broadcastSyncEvent({ type: 'NOTIFICATION_CREATED', targetUserId: peerId, notification: result.notification });
        sendJson(res, 201, { message: result.message }, headers);
        return;
      }

      if (pathname === '/api/notifications' && method === 'GET') {
        const [notifs, counts] = await readBatch([
          { sql: 'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', args: [authUser.id] },
          { sql: 'SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0', args: [authUser.id] }
        ]);
        const unreadCount = counts[0].cnt;

        sendJson(res, 200, {
          success: true,
          notifications: notifs.map(n => ({
            id: n.id,
            userId: n.user_id,
            projectId: n.project_id,
            taskId: n.task_id,
            senderId: n.sender_id,
            senderName: n.sender_name,
            senderAvatar: n.sender_avatar,
            senderColor: n.sender_color,
            directMessageId: n.direct_message_id,
            title: n.title,
            content: n.content,
            isRead: Boolean(n.is_read),
            createdAt: n.created_at
          })),
          unreadCount
        }, { 'Cache-Control': 'private, no-store' });
        return;
      }

      // 5.2 Notifications: Mark Read All
      if (pathname === '/api/notifications/read-all' && method === 'PUT') {
        await db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0 AND direct_message_id IS NULL').run(authUser.id);
        sendJson(res, 200, { success: true, message: '已全部標示為已讀！' });
        return;
      }

      // 5.3 Notifications: Mark Single Read
      const notifReadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (notifReadMatch && method === 'PUT') {
        const notifId = notifReadMatch[1];
        await db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ? AND is_read = 0').run(notifId, authUser.id);
        sendJson(res, 200, { success: true, message: '已標示為已讀！' });
        return;
      }

      // 6. Projects: List (Only projects current user belongs to - 高效單次查詢消除 N+1)
      if (pathname === '/api/projects' && method === 'GET') {
        const visibleProject = `(
          EXISTS (SELECT 1 FROM project_members own WHERE own.project_id = p.id AND own.user_id = ?)
          OR EXISTS (
            SELECT 1 FROM school_classes c
            JOIN school_members sm ON sm.school_id = c.school_id AND sm.user_id = ? AND sm.role = 'teacher'
            JOIN school_class_members cm ON cm.class_id = c.id AND cm.user_id = sm.user_id
            WHERE c.id = p.class_id
          )
        )`;
        const [projectRows, taskStatsRows, memberRows] = await readBatch([
          { sql: `
              SELECT p.id, p.class_id, c.school_id, p.invite_code, p.title, p.description, p.goal, p.status,
                     p.start_date, p.due_date, p.require_review, p.created_by, p.created_at
              FROM projects p
              LEFT JOIN school_classes c ON c.id = p.class_id
              WHERE ${visibleProject}
              ORDER BY p.created_at DESC
            `, args: [authUser.id, authUser.id] },
          { sql: `
              SELECT project_id,
                     COUNT(*) as total_tasks,
                     SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as done_tasks,
                     MAX(COALESCE(updated_at, created_at)) AS latest_task_update
              FROM tasks
              WHERE project_id IN (SELECT p.id FROM projects p WHERE ${visibleProject})
              GROUP BY project_id
            `, args: [authUser.id, authUser.id] },
          { sql: `
              SELECT pm.project_id, u.id, u.name, u.email, u.avatar, u.avatar_color,
                     COALESCE(pm.member_role, u.role, '專案組員') as role
              FROM project_members pm
              JOIN users u ON pm.user_id = u.id
              WHERE pm.project_id IN (SELECT p.id FROM projects p WHERE ${visibleProject})
              ORDER BY pm.joined_at ASC
            `, args: [authUser.id, authUser.id] }
        ]);

        const statsMap = new Map();
        for (const s of taskStatsRows) {
          statsMap.set(s.project_id, {
            total: Number(s.total_tasks) || 0,
            done: Number(s.done_tasks) || 0,
            updatedAt: s.latest_task_update
          });
        }

        // 批次查詢成員清單 (頭像與名稱)
        const membersMap = new Map();
        for (const m of memberRows) {
          if (!membersMap.has(m.project_id)) {
            membersMap.set(m.project_id, []);
          }
          membersMap.get(m.project_id).push({
            id: m.id,
            name: m.name,
            email: m.email,
            role: m.role || '專案組員',
            avatar: m.avatar || null,
            avatarColor: m.avatar_color || '#6B8F77'
          });
        }

        const projects = projectRows.map(p => {
          const stats = statsMap.get(p.id) || { total: 0, done: 0 };
          const progress = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
          const members = membersMap.get(p.id) || [];

          return {
            id: p.id,
            classId: p.class_id,
            schoolId: p.school_id,
            inviteCode: projectInviteCode(p),
            title: p.title,
            description: p.description || '',
            goal: p.goal ?? p.description ?? '',
            canManagePhases: p.created_by === authUser.id || members.some(member => member.id === authUser.id),
            status: p.status,
            startDate: p.start_date || '',
            dueDate: p.due_date || '',
            requireReview: Boolean(p.require_review),
            createdBy: p.created_by,
            createdAt: p.created_at,
            updatedAt: stats.updatedAt || p.created_at,
            taskCount: stats.total,
            completedTaskCount: stats.done,
            progress,
            members,
            tasks: [],
            phases: []
          };
        });

        sendJson(res, 200, { success: true, projects });
        return;
      }

      // 7. Projects: Create
      if (pathname === '/api/projects' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { title, goal, description, startDate, dueDate = body.targetEndDate, requireReview, phases, classId } = body;

        if (!title || !title.trim()) {
          sendJson(res, 400, { success: false, error: '專案名稱為必填！' });
          return;
        }

        if (startDate && dueDate) {
          if (new Date(dueDate) < new Date(startDate)) {
            sendJson(res, 400, { success: false, error: '預計結案日期 (dueDate) 不得早於起始日期 (startDate)！' });
            return;
          }
        }

        if ((goal != null && typeof goal !== 'string') || (description != null && typeof description !== 'string')) {
          sendJson(res, 400, { success: false, error: '專案目標與簡介必須是文字。' });
          return;
        }
        if (classId != null && (typeof classId !== 'string' || !classId.trim())) {
          sendJson(res, 400, { success: false, error: '班級格式不正確。' });
          return;
        }

        const projId = 'proj_' + crypto.randomBytes(8).toString('hex');
        const inviteCode = 'TF-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const now = new Date().toISOString();

        const statements = [
          { sql: `
            INSERT INTO projects (id, invite_code, title, description, goal, status, start_date, due_date, require_review, created_by, created_at, class_id)
            VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)
          `, args: [projId, inviteCode, title.trim(), description?.trim() ?? '', goal?.trim() ?? null,
            startDate || '', dueDate || '', requireReview !== false ? 1 : 0, authUser.id, now, classId ?? null] },
          { sql: 'INSERT INTO project_members (project_id, user_id, member_role, joined_at) VALUES (?, ?, ?, ?)',
            args: [projId, authUser.id, authUser.role || '專案負責人', now] }
        ];

        const phaseList = Array.isArray(phases) ? phases : [];
        for (const [index, phase] of phaseList.entries()) {
          statements.push({
            sql: 'INSERT INTO phases (id, project_id, title, goal, phase_order) VALUES (?, ?, ?, ?, ?)',
            args: ['phase_' + crypto.randomBytes(6).toString('hex'), projId,
              typeof phase === 'string' ? phase : phase.title, phase.goal || '', phase.order || index + 1]
          });
        }
        if (classId) {
          await schools.withWrite(async tx => {
            await schools.requireClassStudent(tx, classId, authUser.id);
            await tx.batch(statements);
          });
        } else {
          await db.batch(statements);
        }

        const createdProject = await getFullProject(projId, authUser.id);
        sendJson(res, 201, { success: true, project: createdProject });
        return;
      }

      // 8. Projects: Join via Invite Code
      if (pathname === '/api/projects/join' && method === 'POST') {
        const body = await parseJsonBody(req);
        const code = readProjectInvite(body.inviteCode);
        if (!code) {
          sendJson(res, 400, { success: false, error: '請輸入專案邀請代碼！' });
          return;
        }

        const prefixedCode = /^TF-/i.test(code) ? code : 'TF-' + code;
        const matchingProject = `
          SELECT id, class_id FROM projects
          WHERE invite_code COLLATE NOCASE IN (?, ?)
             OR ((invite_code IS NULL OR invite_code = '')
                 AND upper('TF-' || substr(CASE WHEN substr(id, 1, 5) = 'proj_' THEN substr(id, 6) ELSE id END, 1, 8)) = upper(?))
          ORDER BY CASE WHEN invite_code COLLATE NOCASE IN (?, ?) THEN 0 ELSE 1 END, id
          LIMIT 1
        `;
        const codeArgs = [code, prefixedCode, prefixedCode, code, prefixedCode];
        const allowedClass = `(p.class_id IS NULL OR EXISTS (
          SELECT 1 FROM school_class_members cm
          JOIN school_members sm ON sm.school_id = cm.school_id AND sm.user_id = cm.user_id
          WHERE cm.class_id = p.class_id AND cm.user_id = ? AND sm.role = 'student'
        ))`;

        // Validate the current invitation and insert the membership in one statement.
        const added = await db.prepare(`
          INSERT INTO project_members (project_id, user_id, member_role, joined_at)
          SELECT p.id, ?, ?, ? FROM (${matchingProject}) AS p WHERE ${allowedClass}
          ON CONFLICT (project_id, user_id) DO NOTHING
          RETURNING project_id
        `).get(authUser.id, authUser.role || '專案組員', new Date().toISOString(), ...codeArgs, authUser.id);
        const projectId = added?.project_id ?? (await db.prepare(`
          SELECT p.id FROM (${matchingProject}) AS p
          JOIN project_members AS m ON m.project_id = p.id AND m.user_id = ?
          WHERE ${allowedClass}
        `).get(...codeArgs, authUser.id, authUser.id))?.id;
        if (!projectId) {
          const matchedProject = await db.prepare(`SELECT class_id FROM (${matchingProject}) AS p`).get(...codeArgs);
          if (matchedProject?.class_id) {
            sendJson(res, 403, { success: false, error: '未加入該專題所屬班級，無法加入專題。' });
            return;
          }
          sendJson(res, 404, { success: false, error: '無效的邀請碼' });
          return;
        }

        const project = await getFullProject(projectId, authUser.id);
        if (!project) {
          sendJson(res, 404, { success: false, error: '專案已不存在。' });
          return;
        }
        if (added) {
          broadcastSyncEvent({
            type: 'PROJECT_MUTATED',
            projectId,
            updatedBy: authUser.id,
            timestamp: new Date().toISOString()
          });
        }
        sendJson(res, 200, { success: true, project, message: `已成功加入專案「${project.title}」！` });
        return;
      }

      const resetInviteMatch = pathname.match(/^\/api\/projects\/([^/]+)\/reset-invite-code$/);
      if (resetInviteMatch && method === 'POST') {
        const projectId = resetInviteMatch[1];
        if (!(await isProjectLeader(authUser.id, projectId))) {
          sendJson(res, 403, { success: false, error: '僅專案組長可重新生成邀請碼！' });
          return;
        }

        for (let attempt = 0; attempt < 4; attempt++) {
          const inviteCode = 'TF-' + crypto.randomBytes(8).toString('hex').toUpperCase();
          const updated = await db.prepare(`
            UPDATE projects SET invite_code = ?
            WHERE id = ? AND created_by = ?
              AND NOT EXISTS (SELECT 1 FROM projects WHERE invite_code = ? COLLATE NOCASE)
            RETURNING invite_code
          `).get(inviteCode, projectId, authUser.id, inviteCode);
          if (updated) {
            broadcastSyncEvent({
              type: 'PROJECT_MUTATED',
              projectId,
              updatedBy: authUser.id,
              timestamp: new Date().toISOString()
            });
            sendJson(res, 200, { success: true, inviteCode: updated.invite_code });
            return;
          }
        }
        sendJson(res, 409, { success: false, error: '無法重新生成邀請碼，請重新載入專案後再試。' });
        return;
      }

      const leaveProjectMatch = pathname.match(/^\/api\/projects\/([^/]+)\/membership$/);
      if (leaveProjectMatch && method === 'DELETE') {
        const projectId = leaveProjectMatch[1];
        const userId = authUser.id;
        if (await isProjectLeader(userId, projectId)) {
          sendJson(res, 403, { success: false, error: '專案組長無法退出專案。' });
          return;
        }

        const now = new Date().toISOString();
        const [, membership] = await db.batch([{
          sql: `
            UPDATE tasks
            SET status = CASE WHEN assignee_id = ? THEN 'backlog' ELSE status END,
                assignee_id = CASE WHEN assignee_id = ? THEN NULL ELSE assignee_id END,
                collaborator_id = CASE WHEN collaborator_id = ? THEN NULL ELSE collaborator_id END,
                updated_at = ?
            WHERE project_id = ? AND status IS NOT 'done' AND (assignee_id = ? OR collaborator_id = ?)
              AND EXISTS (SELECT 1 FROM project_members WHERE project_id = tasks.project_id AND user_id = ?)
          `,
          args: [userId, userId, userId, now, projectId, userId, userId, userId]
        }, {
          sql: 'DELETE FROM project_members WHERE project_id = ? AND user_id = ?',
          args: [projectId, userId]
        }], 'write');
        if (membership.rowsAffected) {
          broadcastSyncEvent({
            type: 'PROJECT_MUTATED',
            action: 'leave',
            projectId,
            updatedBy: userId,
            timestamp: now
          });
        }
        sendJson(res, 200, { success: true });
        return;
      }

      // Dynamic Project routes /api/projects/:id
      const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (projectMatch) {
        const projId = projectMatch[1];

        // Permission check
        if (!(await userHasProjectAccess(authUser.id, projId))) {
          sendJson(res, 403, { success: false, error: '您尚未加入此專案，無權限存取！' });
          return;
        }

        if ((method === 'PUT' || method === 'DELETE') && !(await isProjectLeader(authUser.id, projId))) {
          sendJson(res, 403, { success: false, error: '僅專案組長可修改或刪除專案！' });
          return;
        }

        if (method === 'GET') {
          const project = await getFullProject(projId, authUser.id);
          if (!project) {
            sendJson(res, 404, { success: false, error: '專案不存在' });
            return;
          }
          sendJson(res, 200, { success: true, project });
          return;
        }

        if (method === 'PUT') {
          const body = await parseJsonBody(req);
          if ((body.goal != null && typeof body.goal !== 'string') || (body.description != null && typeof body.description !== 'string')) {
            sendJson(res, 400, { success: false, error: '專案目標與簡介必須是文字。' });
            return;
          }

          const currentProj = await db.prepare('SELECT start_date, due_date FROM projects WHERE id = ?').get(projId);
          const effectiveStartDate = body.startDate !== undefined ? body.startDate : (currentProj ? currentProj.start_date : '');
          const dueDate = body.dueDate ?? body.targetEndDate;
          const effectiveDueDate = dueDate !== undefined ? dueDate : (currentProj ? currentProj.due_date : '');

          if (effectiveStartDate && effectiveDueDate) {
            if (new Date(effectiveDueDate) < new Date(effectiveStartDate)) {
              sendJson(res, 400, { success: false, error: '預計結案日期 (dueDate) 不得早於起始日期 (startDate)！' });
              return;
            }
          }

          const statements = [{ sql: `
            UPDATE projects SET
              title = COALESCE(?, title),
              description = COALESCE(?, description),
              goal = COALESCE(?, goal),
              status = COALESCE(?, status),
              start_date = COALESCE(?, start_date),
              due_date = COALESCE(?, due_date),
              require_review = COALESCE(?, require_review)
            WHERE id = ?
          `, args: [
            body.title || null,
            body.description?.trim() ?? null,
            body.goal?.trim() ?? null,
            body.status || null,
            body.startDate !== undefined ? body.startDate : null,
            dueDate ?? null,
            body.requireReview !== undefined ? (body.requireReview ? 1 : 0) : null,
            projId
          ] }];
          if (body.requireReview === false) {
            statements.push({
              sql: "UPDATE tasks SET status = 'done', progress = 100, updated_at = ? WHERE project_id = ? AND status = 'review'",
              args: [new Date().toISOString(), projId]
            });
          }
          await db.batch(statements, 'write');
          broadcastSyncEvent({
            type: 'PROJECT_MUTATED',
            projectId: projId,
            updatedBy: authUser.id,
            timestamp: new Date().toISOString()
          });

          sendJson(res, 200, { success: true, project: await getFullProject(projId, authUser.id) });
          return;
        }

        if (method === 'DELETE') {
          await db.prepare('DELETE FROM projects WHERE id = ?').run(projId);
          sendJson(res, 200, { success: true, message: '專案已成功刪除！' });
          return;
        }
      }

      // 8.5 Tasks: Batch Create /api/projects/:id/tasks/batch
      const batchTasksMatch = pathname.match(/^\/api\/projects\/([^/]+)\/tasks\/batch$/);
      if (batchTasksMatch && method === 'POST') {
        const projId = batchTasksMatch[1];
        if (!(await userHasProjectAccess(authUser.id, projId))) {
          sendJson(res, 403, { success: false, error: '無權限操作此專案任務！' });
          return;
        }

        const body = await parseJsonBody(req);
        const { tasks } = body;
        if (!Array.isArray(tasks) || tasks.length === 0) {
          sendJson(res, 400, { success: false, error: '任務清單不能為空！' });
          return;
        }

        const project = await db.prepare('SELECT require_review, created_by FROM projects WHERE id = ?').get(projId);
        if (tasks.some(task => !canChangeTaskAssignment(authUser.id, project?.created_by, null, task.assigneeId || null, Boolean(task.collaboratorId)))) {
          sendJson(res, 403, { success: false, error: '只有組長可以把任務分派給其他成員或指定協作者。' });
          return;
        }
        if (tasks.some(task => task.status === 'review' || (project?.require_review && task.status === 'done'))) {
          sendJson(res, 409, { success: false, error: '新任務須先完成工作，再依專案審核規則結案。' });
          return;
        }

        const createdTasks = [];
        const batchStatements = [];
        const hasCompletedTask = tasks.some(task => task.status === 'done');
        for (const t of tasks) {
          const taskId = 'task_' + crypto.randomBytes(8).toString('hex');
          const now = new Date().toISOString();
          const finalStatus = t.status || (t.assigneeId ? 'todo' : 'backlog');
          const progress = finalStatus === 'done' ? 100 : 0;
          batchStatements.push({
            sql: `
              INSERT INTO tasks (
                id, project_id, phase_id, title, description, status, priority, difficulty,
                estimated_hours, actual_hours, progress, due_date, assignee_id, collaborator_id,
                required_skills_json, checklist_json, blocker_json, reviews_json, comments_json, created_at, updated_at
              )
              SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
              WHERE ? = 0 OR EXISTS (SELECT 1 FROM projects WHERE id = ? AND require_review = 0)
            `,
            args: [
              taskId,
              projId,
              t.phaseId || null,
              (t.title || '新任務').trim(),
              t.description || '',
              finalStatus,
              t.priority || 'medium',
              t.difficulty || 'medium',
              Number(t.estimatedHours) || 3,
              0,
              progress,
              t.dueDate || '',
              t.assigneeId || null,
              t.collaboratorId || null,
              JSON.stringify(t.requiredSkills || []),
              JSON.stringify(t.checklist || []),
              'null',
              '[]',
              '[]',
              now,
              now,
              Number(hasCompletedTask),
              projId
            ]
          });

          createdTasks.push({
            id: taskId,
            projectId: projId,
            phaseId: t.phaseId || null,
            title: (t.title || '新任務').trim(),
            description: t.description || '',
            status: finalStatus,
            priority: t.priority || 'medium',
            difficulty: t.difficulty || 'medium',
            estimatedHours: Number(t.estimatedHours) || 3,
            actualHours: 0,
            progress,
            dueDate: t.dueDate || '',
            assigneeId: t.assigneeId || null,
            collaboratorId: t.collaboratorId || null,
            requiredSkills: t.requiredSkills || [],
            checklist: t.checklist || [],
            blocker: null,
            reviews: [],
            comments: [],
            createdAt: now,
            updatedAt: now
          });
        }

        const inserted = await db.batch(batchStatements, 'write');
        if (inserted.some(row => row.rowsAffected === 0)) {
          sendJson(res, 409, { success: false, error: '專案已啟用審核，請更新後再試。' });
          return;
        }
        sendJson(res, 201, { success: true, tasks: createdTasks });
        broadcastSyncEvent({
          type: 'TASK_MUTATED',
          projectId: projId,
          action: 'create',
          updatedBy: authUser.id,
          timestamp: new Date().toISOString()
        });
        return;
      }

      // 9. Tasks: Create /api/projects/:id/tasks
      const projectTasksMatch = pathname.match(/^\/api\/projects\/([^/]+)\/tasks$/);
      if (projectTasksMatch && method === 'POST') {
        const projId = projectTasksMatch[1];
        if (!(await userHasProjectAccess(authUser.id, projId))) {
          sendJson(res, 403, { success: false, error: '無權限操作此專案任務！' });
          return;
        }

        const body = await parseJsonBody(req);
        const {
          title, phaseId, description, status, priority, difficulty,
          estimatedHours, dueDate, assigneeId, collaboratorId, requiredSkills, checklist
        } = body;

        if (!title || !title.trim()) {
          sendJson(res, 400, { success: false, error: '任務名稱為必填！' });
          return;
        }

        const project = await db.prepare('SELECT require_review, created_by FROM projects WHERE id = ?').get(projId);
        if (!canChangeTaskAssignment(authUser.id, project?.created_by, null, assigneeId || null, Boolean(collaboratorId))) {
          sendJson(res, 403, { success: false, error: '只有組長可以把任務分派給其他成員或指定協作者。' });
          return;
        }
        if (status === 'review' || (project?.require_review && status === 'done')) {
          sendJson(res, 409, { success: false, error: '新任務須先完成工作，再依專案審核規則結案。' });
          return;
        }

        const taskId = 'task_' + crypto.randomBytes(8).toString('hex');
        const now = new Date().toISOString();
        const finalStatus = status || (assigneeId ? 'todo' : 'backlog');
        const progress = finalStatus === 'done' ? 100 : 0;

        const inserted = await db.prepare(`
          INSERT INTO tasks (
            id, project_id, phase_id, title, description, status, priority, difficulty,
            estimated_hours, actual_hours, progress, due_date, assignee_id, collaborator_id,
            required_skills_json, checklist_json, blocker_json, reviews_json, comments_json, created_at, updated_at
          )
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE ? <> 'done' OR EXISTS (SELECT 1 FROM projects WHERE id = ? AND require_review = 0)
        `).run(
          taskId,
          projId,
          phaseId || null,
          title.trim(),
          description || '',
          finalStatus,
          priority || 'medium',
          difficulty || 'medium',
          Number(estimatedHours) || 2,
          0,
          progress,
          dueDate || '',
          assigneeId || null,
          collaboratorId || null,
          JSON.stringify(requiredSkills || []),
          JSON.stringify(checklist || []),
          'null',
          '[]',
          '[]',
          now,
          now,
          finalStatus,
          projId
        );
        if (!inserted.changes) {
          sendJson(res, 409, { success: false, error: '專案已啟用審核，請更新後再試。' });
          return;
        }

        sendJson(res, 201, {
          success: true,
          task: {
            id: taskId,
            projectId: projId,
            phaseId: phaseId || null,
            title: title.trim(),
            description: description || '',
            status: finalStatus,
            priority: priority || 'medium',
            difficulty: difficulty || 'medium',
            estimatedHours: Number(estimatedHours) || 2,
            actualHours: 0,
            progress,
            dueDate: dueDate || '',
            assigneeId: assigneeId || null,
            collaboratorId: collaboratorId || null,
            requiredSkills: requiredSkills || [],
            checklist: checklist || [],
            blocker: null,
            reviews: [],
            comments: [],
            activities: [],
            createdAt: now,
            updatedAt: now
          }
        });

        broadcastSyncEvent({
          type: 'TASK_MUTATED',
          projectId: projId,
          taskId,
          action: 'create',
          updatedBy: authUser.id,
          timestamp: now
        });
        return;
      }

      // 9.5 Tasks: Add Comment & Activity Log /api/tasks/:id/comments
      const taskCommentsMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/comments$/);
      if (taskCommentsMatch && (method === 'GET' || method === 'POST')) {
        const taskId = taskCommentsMatch[1];
        const commentsColumn = method === 'GET' ? ', t.comments_json' : '';
        const taskRow = await db.prepare(`
          SELECT t.project_id, t.title, t.assignee_id, p.title AS project_title, p.created_by AS project_leader,
            EXISTS (${schools.assignedTeacherForTask}) AS assigned_teacher,
            EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ?) AS project_member
            ${commentsColumn}
          FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ?
        `).get(authUser.id, authUser.id, taskId);
        if (!taskRow) {
          sendJson(res, 404, { success: false, error: '找不到該任務！' });
          return;
        }

        if (!taskRow.project_member && !taskRow.assigned_teacher) {
          sendJson(res, 403, { success: false, error: '無權限操作此任務！' });
          return;
        }

        if (method === 'GET') {
          const comments = JSON.parse(taskRow.comments_json || '[]').map(comment => ({
            id: comment.id, authorName: comment.authorName || comment.author, authorRole: comment.authorRole,
            date: comment.date, text: comment.text, attachmentName: comment.attachment?.name
          }));
          sendJson(res, 200, { comments }, { 'Cache-Control': 'private, no-store' });
          return;
        }

        const body = await parseJsonBody(req);
        const trimmedText = typeof body.text === 'string' ? body.text.trim() : '';
        const teacherComment = !taskRow.project_member && Boolean(taskRow.assigned_teacher);
        if (teacherComment && (!trimmedText || trimmedText.length > 2000 || body.attachment)) {
          sendJson(res, 400, { success: false, error: '老師的任務留言須為 1 至 2000 個字。' });
          return;
        }
        if (!trimmedText && !body.attachment) {
          sendJson(res, 400, { success: false, error: '留言內容或附件不可為空！' });
          return;
        }

        const now = new Date().toISOString();
        const commentId = 'cmt_' + crypto.randomBytes(6).toString('hex');
        const activityId = 'act_' + crypto.randomBytes(6).toString('hex');

        const newComment = {
          id: commentId,
          memberId: authUser.id,
          authorName: authUser.name,
          ...(teacherComment && { authorRole: 'teacher' }),
          authorAvatar: authUser.avatar || null,
          authorColor: authUser.avatar_color || '#6B8F77',
          text: trimmedText,
          attachment: body.attachment || null,
          mentions: !teacherComment && Array.isArray(body.mentions) ? body.mentions : [],
          date: now
        };

        const newActivity = {
          id: activityId,
          type: 'comment',
          actorId: authUser.id,
          actorName: authUser.name,
          actorAvatar: authUser.avatar || null,
          actorColor: authUser.avatar_color || '#6B8F77',
          action: body.attachment ? `發表了留言並上傳附件：${body.attachment.name}` : '發表了討論留言',
          details: trimmedText.slice(0, 100),
          date: now
        };

        const statements = [{
          sql: `UPDATE tasks SET
            comments_json = json_insert(COALESCE(NULLIF(comments_json, ''), '[]'), '$[#]', json(?)),
            activities_json = json_insert(COALESCE(NULLIF(activities_json, ''), '[]'), '$[#]', json(?)),
            updated_at = ? WHERE id = ?`,
          args: [JSON.stringify(newComment), JSON.stringify(newActivity), now, taskId]
        }];
        const mentionedUserIds = new Set(newComment.mentions);
        const mentionMatches = trimmedText.match(/@([\w\u4e00-\u9fa5]+)/g) || [];
        if (mentionMatches.length) {
          const members = await db.prepare(`
            SELECT u.id, u.name, u.email FROM project_members pm
            JOIN users u ON u.id = pm.user_id WHERE pm.project_id = ?
          `).all(taskRow.project_id);
          for (const mention of mentionMatches) {
            const name = mention.slice(1);
            const member = members.find(m => m.name === name || m.email?.split('@')[0] === name);
            if (member) mentionedUserIds.add(member.id);
          }
        }

        const recipients = new Set(mentionedUserIds);
        if (taskRow.assignee_id) recipients.add(taskRow.assignee_id);
        else if (teacherComment) recipients.add(taskRow.project_leader);
        recipients.delete(authUser.id);
        const notifications = [];
        for (const userId of recipients) {
          const mentioned = mentionedUserIds.has(userId);
          const excerpt = trimmedText.slice(0, 80);
          const notification = {
            id: 'notif_' + crypto.randomBytes(8).toString('hex'),
            userId, projectId: taskRow.project_id, taskId, senderId: authUser.id,
            senderName: authUser.name, senderAvatar: authUser.avatar || null,
            senderColor: authUser.avatar_color || '#6B8F77',
            title: authUser.name + (mentioned ? ' 在任務中提及了你' : ' 於你的任務中回覆留言'),
            content: mentioned
              ? `在專案「${taskRow.project_title}」的任務「${taskRow.title}」留言中提及了你：\n"${excerpt}"`
              : `在任務「${taskRow.title}」發表了留言：\n"${excerpt}"`,
            isRead: false, createdAt: now
          };
          notifications.push(notification);
          statements.push({
            sql: `INSERT INTO notifications (id, user_id, project_id, task_id, sender_id, sender_name,
              sender_avatar, sender_color, title, content, is_read, created_at)
              SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ? WHERE EXISTS (SELECT 1 FROM tasks WHERE id = ?)
              ${teacherComment ? 'AND EXISTS (SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?)' : ''}`,
            args: [notification.id, userId, taskRow.project_id, taskId, authUser.id, authUser.name,
              notification.senderAvatar, notification.senderColor, notification.title, notification.content, now, taskId,
              ...(teacherComment ? [taskRow.project_id, userId] : [])]
          });
        }
        const [updated, ...deliveries] = teacherComment ? await schools.withWrite(async tx => {
          const { rows } = await tx.execute({
            sql: `SELECT 1 FROM projects p WHERE p.id = ? AND EXISTS (${schools.assignedTeacherForTask})`,
            args: [taskRow.project_id, authUser.id]
          });
          if (!rows.length) throw new schools.SchoolError(403, '你已無法在這個班級專題的任務留言。');
          return tx.batch(statements);
        }) : await db.batch(statements, 'write');
        if (!updated.rowsAffected) {
          sendJson(res, 404, { success: false, error: '找不到該任務！' });
          return;
        }
        notifications.forEach((notification, index) => {
          if (deliveries[index].rowsAffected) {
            broadcastSyncEvent({ type: 'NOTIFICATION_CREATED', targetUserId: notification.userId, notification });
          }
        });

        // Broadcast real-time sync event
        broadcastSyncEvent({
          type: 'TASK_MUTATED',
          projectId: taskRow.project_id,
          taskId,
          action: 'comment',
          updatedBy: authUser.id,
          timestamp: now
        });

        sendJson(res, 201, {
          success: true,
          message: '留言已發布！',
          comment: newComment,
          activity: newActivity
        });
        return;
      }

      // 9.6 Tasks: Delete Comment /api/tasks/:taskId/comments/:commentId (需求 3: 留言刪除權限)
      const taskCommentDeleteMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/comments\/([^/]+)$/);
      if (taskCommentDeleteMatch && method === 'DELETE') {
        const taskId = taskCommentDeleteMatch[1];
        const commentId = taskCommentDeleteMatch[2];
        const taskRow = await db.prepare(`
          SELECT t.project_id, t.comments_json, t.activities_json,
            EXISTS (
              SELECT 1 FROM projects p
              WHERE p.id = t.project_id AND EXISTS (${schools.assignedTeacherForTask})
            ) AS assigned_teacher
          FROM tasks t WHERE t.id = ?
        `).get(authUser.id, taskId);
        if (!taskRow) {
          sendJson(res, 404, { success: false, error: '找不到該任務！' });
          return;
        }

        const existingComments = JSON.parse(taskRow.comments_json || '[]');
        const existingActivities = JSON.parse(taskRow.activities_json || '[]');
        const targetComment = existingComments.find(c => c.id === commentId);
        if (!targetComment) {
          sendJson(res, 404, { success: false, error: '找不到該留言！' });
          return;
        }

        const assignedTeacher = Boolean(taskRow.assigned_teacher);
        if (!assignedTeacher && !(await userHasProjectAccess(authUser.id, taskRow.project_id))) {
          sendJson(res, 403, { success: false, error: '無權限操作此任務！' });
          return;
        }
        const isLeader = await isProjectLeader(authUser.id, taskRow.project_id);
        if (!isLeader && targetComment.memberId !== authUser.id) {
          sendJson(res, 403, { success: false, error: '權限不足：一般成員僅能刪除自己的留言，專案組長方可刪除所有人的留言！' });
          return;
        }

        const updatedComments = existingComments.filter(c => c.id !== commentId);
        const deleteActivity = {
          id: 'act_' + crypto.randomBytes(6).toString('hex'),
          type: 'activity',
          actorId: authUser.id,
          actorName: authUser.name,
          actorAvatar: authUser.avatar || null,
          actorColor: authUser.avatar_color || '#6B8F77',
          action: `刪除了一則留言`,
          date: new Date().toISOString()
        };
        existingActivities.push(deleteActivity);

        await db.prepare('UPDATE tasks SET comments_json = ?, activities_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(updatedComments), JSON.stringify(existingActivities), new Date().toISOString(), taskId);

        broadcastSyncEvent({
          type: 'task_comment_deleted',
          projectId: taskRow.project_id,
          taskId,
          commentId,
          updatedBy: authUser.id,
          timestamp: new Date().toISOString()
        });

        sendJson(res, 200, { success: true, message: '留言已成功刪除！', commentId });
        return;
      }

      const taskReviewMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/reviews$/);
      if (taskReviewMatch && method === 'POST') {
        const taskId = taskReviewMatch[1];
        const { result, feedback } = await parseJsonBody(req);
        if (!['approved', 'rejected'].includes(result) || (feedback != null && typeof feedback !== 'string')) {
          sendJson(res, 400, { success: false, error: '請提供有效的審核結果及意見。' });
          return;
        }

        // Retry when another reviewer updates the same task before this write.
        for (let attempt = 0; attempt < 5; attempt++) {
          const task = await db.prepare('SELECT project_id, status, assignee_id, reviews_json, updated_at FROM tasks WHERE id = ?').get(taskId);
          if (!task || !(await userHasProjectAccess(authUser.id, task.project_id))) {
            sendJson(res, 403, { success: false, error: '無權限審核此任務！' });
            return;
          }
          if (!task.assignee_id || task.assignee_id === authUser.id) {
            sendJson(res, 403, { success: false, error: '任務必須有主責人，且主責人不可審核自己的任務！' });
            return;
          }
          if (task.status !== 'review') {
            sendJson(res, 409, { success: false, error: '此任務已不在待審核狀態，請更新後再試。' });
            return;
          }

          const now = new Date().toISOString();
          const reviews = JSON.parse(task.reviews_json || '[]').filter(review => review.reviewerId !== authUser.id);
          reviews.push({
            id: 'rev_' + crypto.randomBytes(8).toString('hex'),
            reviewerId: authUser.id,
            reviewerName: authUser.name,
            result,
            comment: feedback?.trim() || (result === 'approved' ? '審核通過結案！' : '請重新檢視交付物品質。'),
            date: now
          });
          const saved = await db.prepare(`
            WITH decision AS (
              SELECT CASE
                WHEN ? = 'rejected' THEN 'inprogress'
                WHEN NOT EXISTS (
                  SELECT 1 FROM project_members AS member
                  WHERE member.project_id = ? AND member.user_id <> ?
                    AND NOT EXISTS (
                      SELECT 1 FROM json_each(?) AS review
                      WHERE json_extract(review.value, '$.reviewerId') = member.user_id
                        AND json_extract(review.value, '$.result') = 'approved'
                    )
                ) THEN 'done'
                ELSE 'review'
              END AS next_status
            )
            UPDATE tasks
            SET reviews_json = ?, status = (SELECT next_status FROM decision),
                progress = CASE WHEN (SELECT next_status FROM decision) = 'done' THEN 100 ELSE progress END,
                updated_at = ?
            WHERE id = ? AND status = 'review' AND assignee_id = ?
              AND reviews_json IS ? AND updated_at IS ?
              AND EXISTS (SELECT 1 FROM projects WHERE projects.id = tasks.project_id AND require_review = 1)
            RETURNING status, progress
          `).get(
            result, task.project_id, task.assignee_id, JSON.stringify(reviews),
            JSON.stringify(reviews), now, taskId, task.assignee_id, task.reviews_json, task.updated_at
          );
          if (!saved) continue;

          broadcastSyncEvent({
            type: 'TASK_MUTATED',
            projectId: task.project_id,
            taskId,
            action: 'update',
            updatedBy: authUser.id,
            timestamp: now
          });
          sendJson(res, 200, { success: true, task: { ...saved, reviews, updatedAt: now } });
          return;
        }
        sendJson(res, 409, { success: false, error: '任務已由其他組員更新，請重新載入後再試。' });
        return;
      }

      // 10. Tasks: Update /api/tasks/:id
      const claimMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/claim$/);
      if (claimMatch && method === 'POST') {
        const taskId = claimMatch[1];
        const { status } = await parseJsonBody(req);
        if (status !== 'todo' && status !== 'inprogress') {
          sendJson(res, 400, { success: false, error: '請選擇待處理或進行中。' });
          return;
        }
        const now = new Date().toISOString();
        const membership = 'EXISTS (SELECT 1 FROM project_members WHERE project_id = tasks.project_id AND user_id = ?)';
        const [write, read] = await db.batch([{
          sql: `UPDATE tasks SET assignee_id = ?, status = ?, updated_at = ?
            WHERE id = ? AND status = 'backlog' AND NULLIF(assignee_id, '') IS NULL AND ${membership}`,
          args: [authUser.id, status, now, taskId, authUser.id]
        }, {
          sql: `SELECT project_id, assignee_id, status, updated_at FROM tasks WHERE id = ? AND ${membership}`,
          args: [taskId, authUser.id]
        }], 'write');
        const row = read.rows[0];
        if (!row) {
          sendJson(res, 404, { success: false, error: '找不到可存取的任務。' });
          return;
        }
        const task = { id: taskId, assigneeId: row.assignee_id, status: row.status, updatedAt: row.updated_at };
        if (!write.rowsAffected) {
          sendJson(res, 409, { success: false, error: '此任務目前無法接手。', task });
          return;
        }
        broadcastSyncEvent({ type: 'TASK_MUTATED', projectId: row.project_id, taskId, action: 'claim', updatedBy: authUser.id, timestamp: now });
        sendJson(res, 200, { success: true, task });
        return;
      }

      const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
      if (taskMatch) {
        const taskId = taskMatch[1];
        const currentTask = await db.prepare(`
          SELECT t.project_id, t.status, t.assignee_id, t.collaborator_id, t.reviews_json, t.updated_at,
                 p.require_review, p.created_by, pm.user_id AS member_id
          FROM tasks t JOIN projects p ON p.id = t.project_id
          LEFT JOIN project_members pm ON pm.project_id = t.project_id AND pm.user_id = ?
          WHERE t.id = ?
        `).get(authUser.id, taskId);
        if (!currentTask) {
          sendJson(res, 404, { success: false, error: '找不到該任務！' });
          return;
        }
        if (!currentTask.member_id) {
          sendJson(res, 403, { success: false, error: '無權限操作此任務！' });
          return;
        }
        if (method === 'PUT') {
          const body = await parseJsonBody(req);
          const now = new Date().toISOString();
          const nextStatus = body.status ?? currentTask.status;
          const statusChanged = nextStatus !== currentTask.status;
          const assigneeId = statusChanged && nextStatus === 'backlog'
            ? null
            : (body.assigneeId === undefined ? currentTask.assignee_id : body.assigneeId || null);
          const collaboratorChanged = body.collaboratorId !== undefined && (body.collaboratorId || null) !== currentTask.collaborator_id;
          if (authUser.id === currentTask.created_by && currentTask.assignee_id && currentTask.assignee_id !== authUser.id
              && statusChanged && ['inprogress', 'review', 'done'].includes(currentTask.status)) {
            sendJson(res, 403, { success: false, error: '組長不能撤回其他成員進行中、待審核或已完成的任務；請由任務負責人調整，或透過正式審核流程退回。' });
            return;
          }
          if (authUser.id === currentTask.created_by && statusChanged
              && ['inprogress', 'review'].includes(nextStatus) && assigneeId !== authUser.id) {
            sendJson(res, 403, { success: false, error: '組長只能調整任務負責人；「進行中」與「提審」須由任務負責人操作。' });
            return;
          }
          if ((body.expectedAssigneeId !== undefined && (body.expectedAssigneeId || null) !== (currentTask.assignee_id || null))
              || (body.updatedAt && body.updatedAt !== currentTask.updated_at && assigneeId !== currentTask.assignee_id)) {
            sendJson(res, 409, { success: false, error: '負責人已變更，請確認最新分工。' });
            return;
          }
          if (!canChangeTaskAssignment(authUser.id, currentTask.created_by, currentTask.assignee_id, assigneeId, collaboratorChanged)) {
            sendJson(res, 403, { success: false, error: '只有組長可以變更其他成員的任務分派或指定協作者。' });
            return;
          }
          if (currentTask.require_review && statusChanged && nextStatus === 'done') {
            sendJson(res, 409, { success: false, error: '須由所有其他組員審核通過，任務才會結案。' });
            return;
          }
          if (currentTask.status === 'review' && (statusChanged ? nextStatus !== 'inprogress' : assigneeId !== currentTask.assignee_id)) {
            sendJson(res, 409, { success: false, error: '待審核任務須先撤回至進行中。' });
            return;
          }
          if (statusChanged && nextStatus === 'review') {
            if (!currentTask.require_review || currentTask.status !== 'inprogress' || !assigneeId) {
              sendJson(res, 409, { success: false, error: '只有啟用審核的專案中，已指派且進行中的任務才能提審。' });
              return;
            }
            if (!(await userHasProjectAccess(assigneeId, currentTask.project_id))) {
              sendJson(res, 409, { success: false, error: '請先指派專案組員負責此任務。' });
              return;
            }
            const reviewer = await db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id <> ?').get(currentTask.project_id, assigneeId);
            if (!reviewer) {
              sendJson(res, 409, { success: false, error: '目前沒有其他組員可審核，請先邀請組員加入。' });
              return;
            }
          }

          // 活動紀錄寫入去重：防範短時間內重複寫入一模一樣的 Activity Log
          let existingActivities = Array.isArray(body.activities) ? body.activities : null;
          if (body.activityLog) {
            const newAct = {
              id: 'act_' + crypto.randomBytes(6).toString('hex'),
              type: body.activityLog.type || 'status',
              actorId: authUser.id,
              actorName: authUser.name,
              actorAvatar: authUser.avatar || null,
              actorColor: authUser.avatar_color || '#6B8F77',
              action: body.activityLog.action || '更新了任務',
              details: body.activityLog.details || '',
              date: now
            };
            if (!existingActivities) {
              const history = await db.prepare('SELECT activities_json FROM tasks WHERE id = ?').get(taskId);
              existingActivities = JSON.parse(history?.activities_json || '[]');
            }
            existingActivities.push(newAct);
          }
          const updatedActivitiesJson = existingActivities === null
            ? null
            : JSON.stringify(deduplicateActivities(existingActivities));

          const saved = await db.prepare(`
            UPDATE tasks SET
              title = COALESCE(?, title),
              phase_id = CASE WHEN ? = 1 THEN ? ELSE phase_id END,
              description = COALESCE(?, description),
              status = COALESCE(?, status),
              priority = COALESCE(?, priority),
              difficulty = COALESCE(?, difficulty),
              estimated_hours = COALESCE(?, estimated_hours),
              actual_hours = COALESCE(?, actual_hours),
              progress = COALESCE(?, progress),
              due_date = COALESCE(?, due_date),
              assignee_id = ?,
              collaborator_id = CASE WHEN ? = 1 THEN ? ELSE collaborator_id END,
              required_skills_json = COALESCE(?, required_skills_json),
              checklist_json = COALESCE(?, checklist_json),
              blocker_json = COALESCE(?, blocker_json),
              reviews_json = COALESCE(?, reviews_json),
              comments_json = COALESCE(?, comments_json),
              activities_json = COALESCE(?, activities_json),
              updated_at = ?
            WHERE id = ? AND status IS ? AND assignee_id IS ? AND collaborator_id IS ? AND reviews_json IS ? AND updated_at IS ?
              AND EXISTS (SELECT 1 FROM project_members WHERE project_id = tasks.project_id AND user_id = ?)
              AND EXISTS (SELECT 1 FROM projects WHERE projects.id = tasks.project_id AND require_review IS ?)
            RETURNING status, progress, reviews_json
          `).get(
            body.title || null,
            body.phaseId !== undefined ? 1 : 0,
            body.phaseId || null,
            body.description !== undefined ? body.description : null,
            body.status || null,
            body.priority || null,
            body.difficulty || null,
            body.estimatedHours !== undefined ? Number(body.estimatedHours) : null,
            body.actualHours !== undefined ? Number(body.actualHours) : null,
            nextStatus === 'done' ? 100 : (body.progress !== undefined ? Number(body.progress) : null),
            body.dueDate !== undefined ? body.dueDate : null,
            assigneeId,
            body.collaboratorId !== undefined ? 1 : 0,
            body.collaboratorId || null,
            body.requiredSkills ? JSON.stringify(body.requiredSkills) : null,
            body.checklist ? JSON.stringify(body.checklist) : null,
            body.blocker !== undefined ? JSON.stringify(body.blocker) : null,
            statusChanged && nextStatus === 'review' ? '[]' : null,
            body.comments ? JSON.stringify(body.comments) : null,
            updatedActivitiesJson,
            now,
            taskId, currentTask.status, currentTask.assignee_id, currentTask.collaborator_id, currentTask.reviews_json,
            currentTask.updated_at, authUser.id, currentTask.require_review
          );
          if (!saved) {
            sendJson(res, 409, { success: false, error: '任務或審核設定已更新，請重新載入後再試。' });
            return;
          }

          broadcastSyncEvent({
            type: 'TASK_MUTATED',
            projectId: currentTask.project_id,
            taskId,
            action: 'update',
            updatedBy: authUser.id,
            timestamp: now
          });

          sendJson(res, 200, {
            success: true,
            message: '任務更新成功！',
            task: {
              status: saved.status,
              progress: saved.progress,
              reviews: JSON.parse(saved.reviews_json || '[]'),
              ...(updatedActivitiesJson ? { activities: JSON.parse(updatedActivitiesJson) } : {}),
              updatedAt: now
            }
          });
          return;
        }

        if (method === 'DELETE') {
          await db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
          broadcastSyncEvent({
            type: 'TASK_MUTATED',
            projectId: currentTask.project_id,
            taskId,
            action: 'delete',
            updatedBy: authUser.id,
            timestamp: new Date().toISOString()
          });
          sendJson(res, 200, { success: true, message: '任務已刪除！' });
          return;
        }
      }

      // 11. Phases: Save & Delete
      const projectPhasesMatch = pathname.match(/^\/api\/projects\/([^/]+)\/phases$/);
      if (projectPhasesMatch && method === 'POST') {
        const projId = projectPhasesMatch[1];
        if (!(await userHasProjectAccess(authUser.id, projId))) {
          sendJson(res, 403, { success: false, error: '無權限操作此專案階段！' });
          return;
        }

        const body = await parseJsonBody(req);

        // Support batch creation
        if (Array.isArray(body.phases)) {
          const batchStatements = [];
          const createdPhases = [];
          body.phases.forEach((p, idx) => {
            const pTitle = typeof p === 'string' ? p : p.title;
            const pGoal = (typeof p === 'object' && p.goal) ? p.goal.trim() : '';
            if (pTitle && pTitle.trim()) {
              const pid = (typeof p === 'object' && p.id) ? p.id : 'phase_' + crypto.randomBytes(6).toString('hex');
              const pOrder = (typeof p === 'object' && p.order !== undefined) ? Number(p.order) : (idx + 1);
              batchStatements.push({
                sql: `
                  INSERT INTO phases (id, project_id, title, goal, phase_order)
                  VALUES (?, ?, ?, ?, ?)
                `,
                args: [pid, projId, pTitle.trim(), pGoal, pOrder]
              });
              createdPhases.push({ id: pid, projectId: projId, title: pTitle.trim(), goal: pGoal, order: pOrder });
            }
          });
          if (batchStatements.length > 0) {
            await db.batch(batchStatements, 'write');
          }
          sendJson(res, 200, { success: true, phases: createdPhases });
          return;
        }

        const { id, title, goal, order } = body;
        if (!title || !title.trim()) {
          sendJson(res, 400, { success: false, error: '階段名稱為必填！' });
          return;
        }

        const phaseId = id || 'phase_' + crypto.randomBytes(6).toString('hex');
        const phaseGoal = goal ? goal.trim() : '';
        const saved = await db.prepare(`
          INSERT INTO phases (id, project_id, title, goal, phase_order)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            goal = excluded.goal,
            phase_order = excluded.phase_order
          WHERE phases.project_id = excluded.project_id
        `).run(phaseId, projId, title.trim(), phaseGoal, Number(order) || 1);
        if (!saved.changes) {
          sendJson(res, 409, { success: false, error: '此分區編號已由其他專題使用。' });
          return;
        }

        sendJson(res, 200, { success: true, phase: { id: phaseId, projectId: projId, title, goal: phaseGoal, order } });
        return;
      }

      const phaseMatch = pathname.match(/^\/api\/phases\/([^/]+)$/);
      if (phaseMatch && (method === 'PUT' || method === 'DELETE')) {
        const phaseId = phaseMatch[1];
        const phaseRow = await db.prepare('SELECT project_id FROM phases WHERE id = ?').get(phaseId);
        if (!phaseRow) {
          if (method === 'PUT') sendJson(res, 404, { success: false, error: '找不到此分區。' });
          else sendJson(res, 200, { success: true, message: '階段已刪除或不存在！' });
          return;
        }

        if (!(await userHasProjectAccess(authUser.id, phaseRow.project_id))) {
          sendJson(res, 403, { success: false, error: '無權限操作此專案階段！' });
          return;
        }

        const projectId = phaseRow.project_id;
        if (method === 'PUT') {
          const { title, goal, order } = await parseJsonBody(req);
          if (typeof title !== 'string' || !title.trim()) {
            sendJson(res, 400, { success: false, error: '階段名稱為必填！' });
            return;
          }
          const phase = await db.prepare(`
            UPDATE phases SET title = ?, goal = COALESCE(?, goal), phase_order = COALESCE(?, phase_order)
            WHERE id = ? AND project_id = ?
            RETURNING id, project_id AS projectId, title, goal, phase_order AS "order"
          `).get(title.trim(), typeof goal === 'string' ? goal.trim() : null, order == null ? null : Number(order) || 1, phaseId, projectId);
          if (!phase) {
            sendJson(res, 404, { success: false, error: '找不到此分區。' });
            return;
          }
          sendJson(res, 200, { success: true, phase });
          return;
        }

        await db.batch([
          { sql: 'DELETE FROM tasks WHERE phase_id = ? AND project_id = ?', args: [phaseId, projectId] },
          { sql: 'DELETE FROM phases WHERE id = ? AND project_id = ?', args: [phaseId, projectId] }
        ], 'write');
        sendJson(res, 200, { success: true, message: '階段分區及所屬任務已成功刪除！' });
        return;
      }

      // 13. Collaboration Notes: Add
      const notesMatch = pathname.match(/^\/api\/projects\/([^/]+)\/notes$/);
      if (notesMatch && method === 'POST') {
        const projId = notesMatch[1];
        if (!(await userHasProjectAccess(authUser.id, projId))) {
          sendJson(res, 403, { success: false, error: '無權限操作！' });
          return;
        }
        const body = await parseJsonBody(req);
        const { content } = body;
        const noteId = 'note_' + crypto.randomBytes(6).toString('hex');
        const now = new Date().toISOString();

        await db.prepare(`
          INSERT INTO collaboration_notes (id, project_id, user_id, author_name, content, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          noteId,
          projId,
          authUser.id,
          authUser.name,
          content ? content.trim() : '',
          now
        );

        sendJson(res, 201, { success: true, message: '留言已發佈！' });
        return;
      }

      // 13.5 Project Member Profile Update: PUT /api/projects/:id/members/:userId (需求 4 & 5)
      const memberUpdateMatch = pathname.match(/^\/api\/projects\/([^/]+)\/members\/([^/]+)$/);
      if (memberUpdateMatch && method === 'PUT') {
        const projId = memberUpdateMatch[1];
        const targetUserId = memberUpdateMatch[2];

        if (!(await userHasProjectAccess(authUser.id, projId))) {
          sendJson(res, 403, { success: false, error: '無權限操作此專案成員！' });
          return;
        }

        // 嚴格落實權限控管：即使身為組長，也僅能編輯自己的組員檔案，嚴禁修改其他組員之檔案
        if (authUser.id !== targetUserId) {
          sendJson(res, 403, { success: false, error: '權限限制：即使身為組長，也僅能編輯自己的組員檔案，無法修改他人檔案！' });
          return;
        }

        const body = await parseJsonBody(req);
        const { role, weeklyCapacityHours, skills, learningGoals } = body;

        if (weeklyCapacityHours !== undefined && (isNaN(Number(weeklyCapacityHours)) || Number(weeklyCapacityHours) < 1)) {
          sendJson(res, 400, { success: false, error: '每週可用承載工時必須至少為 1 小時！' });
          return;
        }

        await db.prepare(`
          UPDATE project_members SET
            member_role = COALESCE(?, member_role),
            weekly_capacity_hours = COALESCE(?, weekly_capacity_hours),
            skills_json = COALESCE(?, skills_json),
            learning_goals_json = COALESCE(?, learning_goals_json)
          WHERE project_id = ? AND user_id = ?
        `).run(
          role !== undefined ? (role ? role.trim() : '專案組員') : null,
          weeklyCapacityHours !== undefined ? Number(weeklyCapacityHours) : null,
          skills !== undefined ? JSON.stringify(skills) : null,
          learningGoals !== undefined ? JSON.stringify(learningGoals) : null,
          projId,
          targetUserId
        );

        sendJson(res, 200, { success: true, project: await getFullProject(projId, authUser.id) });
        return;
      }

      // 13.6 AI History Logs: Add /api/projects/:id/ai-logs (需求 7)
      const aiLogsMatch = pathname.match(/^\/api\/projects\/([^/]+)\/ai-logs$/);
      if (aiLogsMatch && method === 'POST') {
        const projId = aiLogsMatch[1];
        if (!(await userHasProjectAccess(authUser.id, projId))) {
          sendJson(res, 403, { success: false, error: '無權限記錄此專案 AI 歷程！' });
          return;
        }
        const body = await parseJsonBody(req);
        const { actionType, title, summary, details } = body;
        const logId = 'ailog_' + crypto.randomBytes(6).toString('hex');
        const now = new Date().toISOString();

        await db.prepare(`
          INSERT INTO ai_logs (id, project_id, action_type, title, summary, details_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          logId,
          projId,
          actionType || 'ai_action',
          title || 'AI 操作紀錄',
          summary || '',
          JSON.stringify(details || {}),
          now
        );

        sendJson(res, 201, { success: true, logId });
        return;
      }

      const aiPlanRoutes = ['/api/ai/generate-phases', '/api/ai/generate-tasks', '/api/ai/generate-all-tasks'];
      if (method === 'POST' && aiPlanRoutes.includes(pathname)) {
        const { projectId, phaseId } = await parseJsonBody(req);
        if (typeof projectId !== 'string' || !projectId) {
          sendJson(res, 400, { success: false, error: '請指定要規劃的專案。' });
          return;
        }

        if (!(await userHasProjectAccess(authUser.id, projectId))) {
          sendJson(res, 403, { success: false, error: '只有專案成員能使用此專案的 AI 規劃。' });
          return;
        }
        const project = await db.prepare('SELECT title, goal, description FROM projects WHERE id = ?').get(projectId);
        if (!project) {
          sendJson(res, 404, { success: false, error: '專案不存在。' });
          return;
        }

        const phases = await db.prepare('SELECT id, title, goal, phase_order FROM phases WHERE project_id = ? ORDER BY phase_order, id').all(projectId);
        if (pathname === '/api/ai/generate-phases') {
          sendJson(res, 200, { success: true, source: 'gemini', phases: await generatePhases(project, phases) });
          return;
        }

        const selectedPhases = pathname === '/api/ai/generate-tasks' ? phases.filter(phase => phase.id === phaseId) : phases;
        if (!selectedPhases.length) {
          sendJson(res, 400, { success: false, error: '請先建立或選擇此專案的階段分區。' });
          return;
        }

        const tasks = await db.prepare('SELECT phase_id, title FROM tasks WHERE project_id = ? ORDER BY created_at DESC, id').all(projectId);
        sendJson(res, 200, { success: true, source: 'gemini', tasks: await generateTasks(project, selectedPhases, tasks) });
        return;
      }

      // 16. AI Dynamic Generation: Checklist /api/ai/generate-checklist (需求 9)
      if (pathname === '/api/ai/generate-checklist' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { taskTitle, taskDescription, phaseTitle, phaseGoal, apiKey } = body;

        const checklist = await generateChecklistDynamic(
          (taskTitle || '').trim() || '任務實作',
          (taskDescription || '').trim(),
          (phaseTitle || '').trim(),
          (phaseGoal || '').trim(),
          apiKey
        );
        sendJson(res, 200, { success: true, checklist });
        return;
      }

      // 17. AI Dynamic Generation: Keywords /api/ai/generate-keywords (需求 10)
      if (pathname === '/api/ai/generate-keywords' && method === 'POST') {
        const body = await parseJsonBody(req);
        const { taskTitle, taskDescription, phaseTitle, apiKey } = body;

        const keywords = await generateKeywordsDynamic(
          (taskTitle || '').trim() || '任務',
          (taskDescription || '').trim(),
          (phaseTitle || '').trim(),
          apiKey
        );
        sendJson(res, 200, { success: true, keywords });
        return;
      }

      // 404 for Unknown API
      sendJson(res, 404, { success: false, error: `API endpoint ${method} ${pathname} not found` });
      return;
    } catch (err) {
      const status = err.statusCode || 500;
      if (err instanceof schools.SchoolError) {
        sendJson(res, status, { success: false, error: err.message }, { 'Cache-Control': 'private, no-store' });
      } else if (status === 400 || (pathname.startsWith('/api/ai/') && [429, 502, 503, 504].includes(status))) {
        sendJson(res, status, { success: false, error: err.message });
      } else {
        console.error('[API Error]', err);
        sendJson(res, 500, { success: false, error: '內部伺服器錯誤: ' + err.message });
      }
      return;
    }
  }

  // ==========================================================================
  // STATIC FILE SERVER (支援 Vue 3 dist/ 打包產物優先託管與 SPA Fallback)
  // ==========================================================================
  let reqPath = pathname;
  if (reqPath === '/') reqPath = '/index.html';

  const distDir = path.join(__dirname, 'dist');
  const hasDist = fs.existsSync(distDir) && fs.existsSync(path.join(distDir, 'index.html'));
  const staticRoot = hasDist ? distDir : __dirname;

  const filePath = path.join(staticRoot, reqPath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        // Fallback to index.html for SPA client-side routes
        fs.readFile(path.join(staticRoot, 'index.html'), (spaErr, spaContent) => {
          if (spaErr) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('404 Not Found');
          } else {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(spaContent);
          }
        });
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('500 Internal Server Error: ' + err.code);
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    }
  });
}

const server = http.createServer(handleRequest);

process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]', reason);
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[TeamFlow Server] Running with Turso (libSQL) Cloud Database:`);
    console.log(`  - Local:   http://localhost:${PORT}/`);
    console.log(`  - Network: http://192.168.1.105:${PORT}/`);
  });
}

module.exports = handleRequest;
