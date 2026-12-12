const { db, initSchema } = require('./db');

class CanvaHistoryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const invalidImport = () => new CanvaHistoryError(400, '版本紀錄格式不正確，請重新取得紀錄。');
const accessDenied = () => new CanvaHistoryError(403, '你目前無法存取這個專題的 Canva 版本紀錄。');
const DESIGN_ID = /^[A-Za-z0-9_-]{6,80}$/;
const IMPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RECENT_LIMIT = 8;

function field(value, limit) {
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u001f]/.test(value)) throw invalidImport();
  return value.trim();
}

function readSnapshot(body) {
  if (!body || body.version !== 1 || typeof body.importId !== 'string' || !IMPORT_ID.test(body.importId) ||
      typeof body.designId !== 'string' || !DESIGN_ID.test(body.designId) ||
      typeof body.reachedEnd !== 'boolean' || !Array.isArray(body.records) ||
      !body.records.length || body.records.length > 1000 || !Array.isArray(body.mappings) ||
      body.mappings.length > body.records.length) throw invalidImport();
  const records = [];
  const seen = new Set();
  for (const row of body.records) {
    const timestamp = field(row?.timestamp, 120);
    const author = field(row?.author, 160);
    const minute = row?.minute;
    if (!timestamp || (minute !== null && (!Number.isSafeInteger(minute) || Math.abs(minute) > 200_000_000))) {
      throw invalidImport();
    }
    const key = JSON.stringify([timestamp, author, minute]);
    if (seen.has(key)) continue;
    seen.add(key);
    records.push({ timestamp, author, minute });
  }
  const authors = new Set(records.map(record => record.author));
  const mappings = new Map();
  for (const pair of body.mappings) {
    const author = field(pair?.author, 160);
    const memberId = field(pair?.memberId, 128);
    if (!author || !memberId || !authors.has(author) || mappings.has(author)) throw invalidImport();
    mappings.set(author, memberId);
  }
  return {
    version: 1, importId: body.importId, designId: body.designId, reachedEnd: body.reachedEnd, records,
    mappings: Array.from(mappings, ([author, memberId]) => ({ author, memberId }))
  };
}

async function listCanvaHistory(projectId, userId, before) {
  if (before !== null && (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(Number(before)))) throw invalidImport();
  await initSchema();
  const rows = await db.prepare(`
    SELECT h.rowid AS cursor, h.snapshot_json, h.imported_at, u.name AS imported_by_name
    FROM canva_history_imports h
    LEFT JOIN users u ON u.id = h.member_id
    WHERE h.project_id = ? AND (? IS NULL OR h.rowid < ?)
      AND EXISTS (SELECT 1 FROM project_members WHERE project_id = h.project_id AND user_id = ?)
    ORDER BY h.rowid DESC LIMIT ?
  `).all(projectId, before, before === null ? null : Number(before), userId, RECENT_LIMIT + 1);
  const page = rows.slice(0, RECENT_LIMIT);
  return {
    imports: page.map(row => ({
      ...JSON.parse(row.snapshot_json), importedAt: row.imported_at, importedByName: row.imported_by_name
    })),
    nextCursor: rows.length > RECENT_LIMIT ? String(page.at(-1).cursor) : null
  };
}

async function saveCanvaHistory(projectId, userId, body) {
  const snapshot = readSnapshot(body);
  await initSchema();
  const saved = await db.prepare(`
    INSERT INTO canva_history_imports (project_id, import_id, member_id, snapshot_json, imported_at)
    SELECT ?, ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?)
      AND NOT EXISTS (
        SELECT 1 FROM json_each(?) AS mapping
        WHERE NOT EXISTS (
          SELECT 1 FROM project_members
          WHERE project_id = ? AND user_id = json_extract(mapping.value, '$.memberId')
        )
      )
    ON CONFLICT (project_id, import_id) DO NOTHING
  `).run(projectId, snapshot.importId, userId, JSON.stringify(snapshot), new Date().toISOString(),
    projectId, userId, JSON.stringify(snapshot.mappings), projectId);
  if (saved.changes) return;
  const membership = await db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  if (!membership) throw accessDenied();
  const existing = await db.prepare('SELECT member_id FROM canva_history_imports WHERE project_id = ? AND import_id = ?')
    .get(projectId, snapshot.importId);
  if (existing?.member_id === userId) return;
  if (existing) throw new CanvaHistoryError(409, '這批紀錄已由其他組員匯入。');
  throw new CanvaHistoryError(400, '指定的組員已不在專題中，請重新選擇。');
}

module.exports = { CanvaHistoryError, listCanvaHistory, saveCanvaHistory };
