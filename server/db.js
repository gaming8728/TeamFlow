/**
 * ============================================================================
 * 模組名稱：後端 Turso (libSQL) 雲端資料庫引擎與 Schema 管理器
 * 檔案路徑：server/db.js
 * 核心職責：使用 @libsql/client 連線至 Turso 遠端分散式資料庫，
 *          管理 Users (bcrypt 加密)、Projects、Tasks、Phases、ProjectMembers、
 *          Sessions、InvisibleContributions、CollaborationNotes、AiLogs 與 Notifications
 *          之資料表建立、安全資料遷移與非同步查詢驅動器。
 * ============================================================================
 */

const { createClient } = require('@libsql/client');
const bcrypt = require('bcryptjs');

const TURSO_URL = process.env.TURSO_DATABASE_URL?.trim();
const TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN?.trim();

const missingTursoVariables = [
  !TURSO_URL && 'TURSO_DATABASE_URL',
  !TURSO_AUTH_TOKEN && 'TURSO_AUTH_TOKEN',
].filter(Boolean);

if (missingTursoVariables.length > 0) {
  throw new Error(`Missing Turso environment variables: ${missingTursoVariables.join(', ')}`);
}

const client = createClient({
  url: TURSO_URL,
  authToken: TURSO_AUTH_TOKEN,
});

/**
 * Normalizes query parameters passed either as spread args or single array
 */
function normalizeArgs(args) {
  if (args.length === 1 && Array.isArray(args[0])) {
    return args[0];
  }
  return args;
}

/**
 * Asynchronous Database Adapter Compatible with libSQL
 */
const db = {
  client,

  prepare(sql) {
    return {
      async get(...args) {
        const flatArgs = normalizeArgs(args);
        const rs = await client.execute({ sql, args: flatArgs });
        return rs.rows.length > 0 ? rs.rows[0] : undefined;
      },
      async all(...args) {
        const flatArgs = normalizeArgs(args);
        const rs = await client.execute({ sql, args: flatArgs });
        return rs.rows;
      },
      async run(...args) {
        const flatArgs = normalizeArgs(args);
        const rs = await client.execute({ sql, args: flatArgs });
        return {
          changes: rs.rowsAffected,
          lastInsertRowid: rs.lastInsertRowid
        };
      }
    };
  },

  async exec(sql) {
    return await client.executeMultiple(sql);
  },

  async batch(statements, mode = 'write') {
    return await client.batch(statements, mode);
  },

  async transaction(mode = 'write') {
    return await client.transaction(mode);
  }
};

/**
 * Initialize Database Tables and run safe migrations on Turso (單例 Promise 快取)
 */
let schemaReadyPromise = null;

function initSchema() {
  if (schemaReadyPromise) {
    return schemaReadyPromise;
  }

  schemaReadyPromise = ensureSchema().catch(err => {
    schemaReadyPromise = null;
    throw err;
  });
  return schemaReadyPromise;
}

async function ensureSchema() {
  for (let attempt = 0; ; attempt++) {
    try {
      return await migrateSchema();
    } catch (error) {
      // Another instance can be holding the migration write lock.
      if (error.code !== 'SQLITE_BUSY' || attempt >= 7) throw error;
      await new Promise(resolve => setTimeout(resolve, 50 * 2 ** attempt));
    }
  }
}

async function schemaVersion(connection) {
  const result = await connection.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('teamflow_schema_v1','teamflow_schema_v2','teamflow_schema_v3','teamflow_schema_v4','teamflow_schema_v5','teamflow_schema_v6') ORDER BY name DESC LIMIT 1");
  return result.rows[0]?.name;
}

async function migrateSchema() {
  if (await schemaVersion(client) === 'teamflow_schema_v6') return;
  const tx = await client.transaction('write');
  try {
    const version = await schemaVersion(tx);
    if (version === 'teamflow_schema_v6') return;
    if (version !== 'teamflow_schema_v5') {
      if (version !== 'teamflow_schema_v4') {
        if (!version) await createInitialSchema(tx);
        if (!version || version === 'teamflow_schema_v1') await createSyncRevisions(tx);
        if (version !== 'teamflow_schema_v3') await createSchoolSchema(tx);
        await createDirectMessageSchema(tx);
      }
      await tx.executeMultiple(`
        ALTER TABLE tasks ADD COLUMN worklogs_json TEXT;
        CREATE TABLE teamflow_schema_v5 (version INTEGER PRIMARY KEY);
      `);
    }
    await tx.executeMultiple(`
      CREATE TABLE canva_history_imports (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        import_id TEXT NOT NULL,
        member_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        snapshot_json TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        PRIMARY KEY (project_id, import_id)
      );
      CREATE TABLE teamflow_schema_v6 (version INTEGER PRIMARY KEY);
    `);
    await tx.commit();
  } finally {
    tx.close();
  }
}

async function createDirectMessageSchema(tx) {
  // Keep the historical migration so existing messages and notification references are preserved.
  await tx.executeMultiple(`
    CREATE TABLE direct_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
      created_at TEXT NOT NULL,
      CHECK(sender_id <> recipient_id)
    );
    CREATE INDEX idx_direct_messages_thread ON direct_messages(project_id, sender_id, recipient_id, id);
    ALTER TABLE notifications ADD COLUMN direct_message_id INTEGER REFERENCES direct_messages(id) ON DELETE CASCADE;
    CREATE INDEX idx_notifications_direct_message ON notifications(direct_message_id) WHERE direct_message_id IS NOT NULL;
    CREATE TABLE teamflow_schema_v4 (version INTEGER PRIMARY KEY);
  `);
}

async function createSchoolSchema(tx) {
  await tx.executeMultiple(`
    CREATE TABLE schools (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL
    );
    CREATE TABLE school_members (
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
      PRIMARY KEY (school_id, user_id)
    );
    CREATE INDEX idx_school_members_user ON school_members(user_id);
    CREATE TABLE school_classes (
      id TEXT PRIMARY KEY NOT NULL,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name TEXT NOT NULL COLLATE NOCASE,
      UNIQUE (school_id, name),
      UNIQUE (school_id, id)
    );
    CREATE TABLE school_class_members (
      school_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (class_id, user_id),
      FOREIGN KEY (school_id, class_id) REFERENCES school_classes(school_id, id) ON DELETE CASCADE,
      FOREIGN KEY (school_id, user_id) REFERENCES school_members(school_id, user_id) ON DELETE CASCADE
    );
    CREATE INDEX idx_school_class_members_user ON school_class_members(user_id, class_id);
    CREATE TABLE school_invites (
      code_hash TEXT PRIMARY KEY NOT NULL,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id TEXT,
      email TEXT COLLATE NOCASE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
      expires_at INTEGER,
      CHECK (
        (role = 'student' AND class_id IS NOT NULL AND email IS NULL AND expires_at IS NULL) OR
        (role IN ('admin', 'teacher') AND class_id IS NULL AND email IS NOT NULL AND expires_at IS NOT NULL)
      ),
      FOREIGN KEY (school_id, class_id) REFERENCES school_classes(school_id, id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX idx_school_invites_class ON school_invites(class_id) WHERE class_id IS NOT NULL;
    CREATE INDEX idx_school_invites_staff ON school_invites(school_id, email, role);
    ALTER TABLE projects ADD COLUMN class_id TEXT REFERENCES school_classes(id);
    CREATE INDEX idx_projects_class ON projects(class_id);
    CREATE TABLE teamflow_schema_v3 (version INTEGER PRIMARY KEY);
  `);
}

async function createSyncRevisions(tx) {
  const statements = [
    'ALTER TABLE projects ADD COLUMN summary_revision INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE projects ADD COLUMN detail_revision INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE project_members ADD COLUMN private_revision INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE users ADD COLUMN notification_revision INTEGER NOT NULL DEFAULT 0'
  ];
  function trigger(table, operation, body) {
    const action = operation.split(' ')[0].toLowerCase();
    statements.push(`CREATE TRIGGER sync_${table}_${action} AFTER ${operation} ON ${table}
      BEGIN ${body}; END`);
  }
  const detail = 'detail_revision = detail_revision + 1';
  const both = detail + ', summary_revision = summary_revision + 1';
  trigger('projects', 'UPDATE OF title, goal, description, status, start_date, due_date, require_review, created_by, invite_code',
    `UPDATE projects SET ${both} WHERE id = NEW.id`);
  trigger('users', 'UPDATE OF name, email, avatar, avatar_color, role, weekly_capacity_hours, skills_json, learning_goals_json',
    `UPDATE projects SET ${both} WHERE id IN (SELECT project_id FROM project_members WHERE user_id = NEW.id)`);
  for (const action of ['INSERT', 'DELETE', 'UPDATE']) {
    const row = action === 'DELETE' ? 'OLD' : 'NEW';
    for (const table of ['tasks', 'phases', 'project_members', 'collaboration_notes', 'ai_logs']) {
      let operation = action;
      let changes = detail;
      if (table === 'project_members') {
        changes = both;
        if (action === 'UPDATE') operation += ' OF member_role, weekly_capacity_hours, skills_json, learning_goals_json, joined_at';
      }
      if (table === 'tasks') {
        changes = action === 'UPDATE'
          ? detail + ", summary_revision = summary_revision + ((OLD.status IS 'done') <> (NEW.status IS 'done'))"
          : both;
      }
      trigger(table, operation, `UPDATE projects SET ${changes} WHERE id = ${row}.project_id`);
    }
    trigger('invisible_contributions', action, `UPDATE project_members SET private_revision = private_revision + 1
      WHERE project_id = ${row}.project_id AND user_id = ${row}.user_id`);
    trigger('notifications', action, `UPDATE users SET notification_revision = notification_revision + 1 WHERE id = ${row}.user_id`);
  }
  statements.push('CREATE TABLE teamflow_schema_v2 (version INTEGER PRIMARY KEY)');
  await tx.batch(statements);
}

async function createInitialSchema(tx) {
  await tx.executeMultiple(`
    -- 1. Users Table (密碼使用 bcrypt 雜湊加密)
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT,
      avatar_color TEXT,
      weekly_capacity_hours REAL DEFAULT 15,
      skills_json TEXT DEFAULT '[]',
      learning_goals_json TEXT DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    -- 2. Sessions Table (使用者工作階段 Token)
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    -- 3. Projects Table (專案基本資料)
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      invite_code TEXT UNIQUE,
      title TEXT NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'active',
      start_date TEXT,
      due_date TEXT,
      require_review INTEGER DEFAULT 1,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    -- 4. Project Members Table (多對多參與成員關聯與權限隔離)
    CREATE TABLE IF NOT EXISTS project_members (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      member_role TEXT,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (project_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS moru_link_codes (
      code_hash TEXT PRIMARY KEY NOT NULL,
      member_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_challenge TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_moru_link_codes_expiry ON moru_link_codes(expires_at);

    CREATE TABLE IF NOT EXISTS moru_link_revocations (
      operation_id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      execution_token TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS moru_account_links (
      member_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE
    );

    -- 5. Phases Table (專案階段分區)
    CREATE TABLE IF NOT EXISTS phases (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      goal TEXT,
      phase_order INTEGER DEFAULT 1
    );

    -- 6. Tasks Table (任務與看板項目)
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      phase_id TEXT,
      title TEXT NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'backlog',
      priority TEXT DEFAULT 'medium',
      difficulty TEXT DEFAULT 'medium',
      estimated_hours REAL DEFAULT 2,
      actual_hours REAL DEFAULT 0,
      progress INTEGER DEFAULT 0,
      due_date TEXT,
      assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      collaborator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      required_skills_json TEXT DEFAULT '[]',
      checklist_json TEXT DEFAULT '[]',
      blocker_json TEXT DEFAULT 'null',
      reviews_json TEXT DEFAULT '[]',
      comments_json TEXT DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS moru_submissions (
      submission_id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      member_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT,
      lease_until INTEGER NOT NULL,
      result_json TEXT,
      graded_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_moru_project ON moru_submissions(project_id);
    CREATE INDEX IF NOT EXISTS idx_moru_project_member ON moru_submissions(project_id, member_id);

    -- 7. Invisible Contributions Table (幕後付出)
    CREATE TABLE IF NOT EXISTS invisible_contributions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT,
      hours REAL NOT NULL,
      category TEXT NOT NULL,
      description TEXT,
      date TEXT NOT NULL
    );

    -- 8. Collaboration Notes Table (協同留言)
    CREATE TABLE IF NOT EXISTS collaboration_notes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author_name TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- 9. AI History Logs Table (AI 歷程 Log)
    CREATE TABLE IF NOT EXISTS ai_logs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      action_type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      details_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    -- 10. Notifications Table
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT,
      task_id TEXT,
      sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      sender_name TEXT,
      sender_avatar TEXT,
      sender_color TEXT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- 11. High Performance Indexes (高頻查詢欄位 B-Tree 索引，大幅降低 Turso 掃描時間)
    CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee_id ON tasks(assignee_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_updated_at ON tasks(updated_at);
    CREATE INDEX IF NOT EXISTS idx_pm_user_id ON project_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_pm_project_id ON project_members(project_id);
    CREATE INDEX IF NOT EXISTS idx_phases_project_order ON phases(project_id, phase_order);
    CREATE INDEX IF NOT EXISTS idx_notif_user_unread ON notifications(user_id, is_read, created_at);
    CREATE INDEX IF NOT EXISTS idx_inv_project_user ON invisible_contributions(project_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_notes_project ON collaboration_notes(project_id);
    CREATE INDEX IF NOT EXISTS idx_ai_logs_project ON ai_logs(project_id);
  `);

  // Safe Alter Table Column Migrations
  const columnMigrations = [
    'ALTER TABLE projects ADD COLUMN invite_code TEXT;',
    'ALTER TABLE projects ADD COLUMN goal TEXT;',
    'ALTER TABLE invisible_contributions ADD COLUMN task_id TEXT;',
    'ALTER TABLE phases ADD COLUMN goal TEXT;',
    'ALTER TABLE users ADD COLUMN avatar TEXT;',
    'ALTER TABLE users ADD COLUMN google_sub TEXT;',
    'ALTER TABLE users ADD COLUMN password_enabled INTEGER;',
    'ALTER TABLE project_members ADD COLUMN weekly_capacity_hours REAL;',
    'ALTER TABLE project_members ADD COLUMN skills_json TEXT;',
    'ALTER TABLE project_members ADD COLUMN learning_goals_json TEXT;',
    "ALTER TABLE tasks ADD COLUMN activities_json TEXT DEFAULT '[]';",
    "ALTER TABLE tasks ADD COLUMN comments_json TEXT DEFAULT '[]';"
  ];

  const { rows } = await tx.execute(`
    SELECT m.name AS table_name, c.name AS column_name
    FROM sqlite_master AS m JOIN pragma_table_info(m.name) AS c
    WHERE m.type = 'table'
  `);
  const existing = new Set(rows.map(row => row.table_name + '.' + row.column_name));
  const missingColumns = columnMigrations.filter(sql => {
    const [, table, column] = /^ALTER TABLE (\w+) ADD COLUMN (\w+)/.exec(sql);
    return !existing.has(table + '.' + column);
  });

  await tx.batch([
    ...missingColumns,
    'CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique ON users (google_sub);',
    `UPDATE users
    SET password_enabled = CASE WHEN google_sub IS NULL THEN 1 ELSE 0 END,
        password_hash = CASE WHEN google_sub IS NULL THEN password_hash ELSE '' END
    WHERE password_enabled IS NULL`,
    `UPDATE tasks
    SET status = 'done', progress = 100
    WHERE status = 'review'
      AND project_id IN (SELECT id FROM projects WHERE require_review = 0)`
  ]);

  await seedInitialData(tx);
  await tx.execute('CREATE TABLE teamflow_schema_v1 (version INTEGER PRIMARY KEY)');
}

/**
 * Seed initial users and demo project if users table is empty
 */
async function seedInitialData(tx) {
  if ((await tx.execute('SELECT 1 FROM users LIMIT 1')).rows.length) return;
  const statements = [];
  const insert = sql => (...args) => statements.push({ sql, args });

  console.log('[Turso] Seeding initial users and demo project...');

  const defaultPassword = 'TeamFlow@2026';
  const passwordHash = bcrypt.hashSync(defaultPassword, 10);
  const now = new Date().toISOString();

  const userLinId = 'user_lin_001';
  const userChangId = 'user_chang_002';
  const userChenId = 'user_chen_003';

  const insertUser = insert(`
    INSERT INTO users (id, name, email, password_hash, role, avatar_color, weekly_capacity_hours, skills_json, learning_goals_json, created_at, password_enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  insertUser(
    userLinId,
    '林宜靜',
    'lin@teamflow.app',
    passwordHash,
    '組長兼 UI 設計',
    '#6B8F77',
    16,
    JSON.stringify([
      { name: 'Figma 介面設計', level: 5 },
      { name: '使用者調研', level: 4 },
      { name: '簡報製作', level: 4 }
    ]),
    JSON.stringify(['前端切版實務', '資料庫基礎']),
    now
  );

  insertUser(
    userChangId,
    '張皓宇',
    'chang@teamflow.app',
    passwordHash,
    '前端核心開發',
    '#687E96',
    18,
    JSON.stringify([
      { name: 'JavaScript / Vue', level: 4 },
      { name: 'CSS 視覺動畫', level: 3 },
      { name: 'API 串接', level: 4 }
    ]),
    JSON.stringify(['UI/UX 設計概念', '自動化測試']),
    now
  );

  insertUser(
    userChenId,
    '陳柏翰',
    'chen@teamflow.app',
    passwordHash,
    '後端與資料整理',
    '#8E7AA8',
    14,
    JSON.stringify([
      { name: 'Node.js / Express', level: 4 },
      { name: '資料庫設計', level: 3 },
      { name: '技術文件撰寫', level: 4 }
    ]),
    JSON.stringify(['雲端部署架構', '前端基礎']),
    now
  );

  // Insert Demo Project
  const projId = 'proj_campus_demo';
  const plusDays = (d) => {
    const target = new Date();
    target.setDate(target.getDate() + d);
    return target.toISOString().split('T')[0];
  };

  const insertProject = insert(`
    INSERT INTO projects (id, invite_code, title, description, status, start_date, due_date, require_review, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertProject(
    projId,
    'TF-CAMPUS',
    '智慧校園生活服務 App 專題實作',
    '本專題旨在解決校園二手書交換與學餐排隊問題，打造高互動性、現代簡約體驗的行動應用平台。',
    'active',
    plusDays(-7),
    plusDays(21),
    1,
    userLinId,
    now
  );

  // Add all 3 users as project members
  const insertMember = insert(`
    INSERT INTO project_members (project_id, user_id, member_role, joined_at)
    VALUES (?, ?, ?, ?)
  `);
  insertMember(projId, userLinId, '組長兼 UI 設計', now);
  insertMember(projId, userChangId, '前端核心開發', now);
  insertMember(projId, userChenId, '後端與資料整理', now);

  // Insert Phases
  const phase1Id = 'phase_1_req';
  const phase2Id = 'phase_2_ui';
  const phase3Id = 'phase_3_dev';
  const insertPhase = insert(`
    INSERT INTO phases (id, project_id, title, phase_order)
    VALUES (?, ?, ?, ?)
  `);
  insertPhase(phase1Id, projId, '第一階段：需求調研與架構規劃', 1);
  insertPhase(phase2Id, projId, '第二階段：UI 設計與原型製作', 2);
  insertPhase(phase3Id, projId, '第三階段：核心功能實作與整合', 3);

  // Insert Tasks
  const insertTask = insert(`
    INSERT INTO tasks (
      id, project_id, phase_id, title, description, status, priority, difficulty,
      estimated_hours, actual_hours, progress, due_date, assignee_id, collaborator_id,
      required_skills_json, checklist_json, blocker_json, reviews_json, comments_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertTask(
    'task_001',
    projId,
    phase1Id,
    '校園二手書使用者痛點問卷調查與深度訪談',
    '針對大一到大四學生發放 150 份問卷，並進行 5 位深度訪談，分析二手書交易核心痛點。',
    'done',
    'high',
    'medium',
    8,
    8.5,
    100,
    plusDays(-2),
    userLinId,
    userChangId,
    JSON.stringify(['使用者調研', '數據整理']),
    JSON.stringify([
      { id: 'chk_1', text: '設計問卷題目並審閱', completed: true },
      { id: 'chk_2', text: '發放問卷達到 100 份有效樣本', completed: true },
      { id: 'chk_3', text: '產出洞察分析圖表報告', completed: true }
    ]),
    'null',
    JSON.stringify([{ id: 'rev_1', reviewerId: userChangId, result: 'approved', comment: '調研完整且數據具說服力', date: now }]),
    JSON.stringify([{ id: 'cmt_1', author: '林宜靜', text: '已收到 162 份問卷回饋，準備彙整報告！', date: now }]),
    now,
    now
  );

  await tx.batch(statements);
}

module.exports = {
  db,
  initSchema
};
