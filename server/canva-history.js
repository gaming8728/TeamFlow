const { db, initSchema } = require('./db');
const { isCanvaPreviewImageUrl } = require('../src/utils/canva-preview-image.mjs');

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
const MAX_SCREENSHOT_BYTES = 120 * 1024;
const MAX_COMPARISONS = 8;

function readVisualScan(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value.reachedEnd !== 'boolean' || !Array.isArray(value.inspected) ||
      !Array.isArray(value.changed) || value.inspected.length > 1000 || value.changed.length > value.inspected.length ||
      value.inspected.some(page => !Number.isInteger(page) || page < 1 || page > 1000)) throw invalidImport();
  const inspected = new Set(value.inspected);
  if (value.changed.some(page => !inspected.has(page))) throw invalidImport();
  const pages = [...inspected].sort((a, b) => a - b);
  return { inspected: pages, changed: [...new Set(value.changed)].sort((a, b) => a - b),
    reachedEnd: value.reachedEnd && pages.length > 0 && pages.every((page, index) => page === index + 1) };
}

function field(value, limit) {
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u001f]/.test(value)) throw invalidImport();
  return value.trim();
}

function readRegions(regions) {
  if (!Array.isArray(regions) || regions.length > 12 || regions.some(region => !region ||
      ![region.left, region.top, region.right, region.bottom].every(value => Number.isInteger(value) && value >= 0 && value <= 100) ||
      region.left >= region.right || region.top >= region.bottom)) throw invalidImport();
  return regions.map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
}

function readScreenshot(value) {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(MAX_SCREENSHOT_BYTES / 3) ||
      value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw invalidImport();
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < 12 || bytes.length > MAX_SCREENSHOT_BYTES ||
      bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) throw invalidImport();
  return { inlineData: { mimeType: 'image/jpeg', data: value } };
}

function readSnapshot(body) {
  if (!body || body.version !== 1 || typeof body.importId !== 'string' || !IMPORT_ID.test(body.importId) ||
      (body.collectorRevision !== undefined && (!Number.isSafeInteger(body.collectorRevision) || body.collectorRevision < 1)) ||
      typeof body.designId !== 'string' || !DESIGN_ID.test(body.designId) ||
      typeof body.reachedEnd !== 'boolean' || !Array.isArray(body.records) ||
      !body.records.length || body.records.length > 1000 || !Array.isArray(body.mappings) ||
      body.mappings.length > 1000) throw invalidImport();
  const records = [];
  const seen = new Set();
  for (const row of body.records) {
    const timestamp = field(row?.timestamp, 120);
    const author = field(row?.author, 160);
    let authors;
    if (row.authors !== undefined) {
      if (author || !Array.isArray(row.authors) || row.authors.length < 2 || row.authors.length > 50) throw invalidImport();
      authors = row.authors.map(name => field(name, 160));
      if (authors.includes('') || new Set(authors).size !== authors.length) throw invalidImport();
    }
    const mappedMemberId = row?.mappedMemberId === undefined ? undefined : field(row.mappedMemberId, 128);
    if (mappedMemberId !== undefined && (author || authors || !mappedMemberId)) throw invalidImport();
    const minute = row?.minute;
    if (!timestamp || (minute !== null && (!Number.isSafeInteger(minute) || Math.abs(minute) > 200_000_000))) {
      throw invalidImport();
    }
    const key = JSON.stringify([timestamp, authors ? [...authors].sort() : author, minute]);
    if (seen.has(key)) continue;
    seen.add(key);
    let highlights;
    if (row.highlights !== undefined) {
      if (!Array.isArray(row.highlights) || row.highlights.length > 12) throw invalidImport();
      highlights = [];
      const unique = new Set();
      for (const highlight of row.highlights) {
        const label = field(highlight?.label, 120);
        const page = highlight?.page;
        const visual = highlight?.visual;
        if ((page !== null && (!Number.isInteger(page) || page < 1 || page > 1000)) || (page === null && !label) ||
            (visual !== undefined && visual !== true)) throw invalidImport();
        const id = JSON.stringify([page, label, visual]);
        if (!unique.has(id)) highlights.push({ page, label, ...(visual ? { visual } : {}) });
        unique.add(id);
      }
    }
    const visualScan = readVisualScan(row.visualScan);
    let changedPreview;
    if (row.changedPreview !== undefined) {
      const preview = row.changedPreview;
      if (!preview || typeof preview.hasHighlight !== 'boolean' ||
          (preview.imageUrl !== undefined && (preview.page === null || !isCanvaPreviewImageUrl(preview.imageUrl))) ||
          (preview.matchedThumbnail !== undefined && (preview.matchedThumbnail !== true || preview.page === null)) ||
          (preview.page !== null && (!Number.isInteger(preview.page) || preview.page < 1 || preview.page > 1000))) throw invalidImport();
      const regions = preview.regions === undefined ? undefined : readRegions(preview.regions);
      if (regions && preview.hasHighlight !== (regions.length > 0)) throw invalidImport();
      changedPreview = { page: preview.page, hasHighlight: preview.hasHighlight,
        ...(preview.imageUrl ? { imageUrl: preview.imageUrl } : {}),
        ...(preview.matchedThumbnail ? { matchedThumbnail: true } : {}),
        ...(regions ? { regions } : {}) };
    }
    let changedPages;
    if (row.changedPages !== undefined) {
      if (!Array.isArray(row.changedPages) || row.changedPages.length > 1000) throw invalidImport();
      const pages = new Set();
      changedPages = row.changedPages.map(item => {
        const page = item?.page;
        if (!Number.isInteger(page) || page < 1 || page > 1000 || pages.has(page)) throw invalidImport();
        pages.add(page);
        return { page, ...(item.regions === undefined ? {} : { regions: readRegions(item.regions) }) };
      }).sort((a, b) => a.page - b.page);
    }
    records.push({ timestamp, author, minute, ...(authors ? { authors } : {}), ...(mappedMemberId ? { mappedMemberId } : {}),
      ...(highlights ? { highlights } : {}), ...(visualScan ? { visualScan } : {}),
      ...(changedPreview ? { changedPreview } : {}), ...(changedPages ? { changedPages } : {}) });
  }
  const authors = new Set(records.flatMap(record => record.authors || [record.author]));
  const mappings = new Map();
  for (const pair of body.mappings) {
    const author = field(pair?.author, 160);
    const memberId = field(pair?.memberId, 128);
    if (!author || !memberId || !authors.has(author) || mappings.has(author)) throw invalidImport();
    mappings.set(author, memberId);
  }
  return {
    version: 1, importId: body.importId, designId: body.designId, reachedEnd: body.reachedEnd, records,
    ...(body.collectorRevision ? { collectorRevision: body.collectorRevision } : {}),
    mappings: Array.from(mappings, ([author, memberId]) => ({ author, memberId }))
  };
}

async function listCanvaHistory(projectId, userId, before, designId = null) {
  if (before !== null && (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(Number(before)))) throw invalidImport();
  if (designId !== null && !DESIGN_ID.test(designId)) throw invalidImport();
  await initSchema();
  const rows = await db.prepare(`
    SELECT h.rowid AS cursor, h.snapshot_json, h.imported_at, u.name AS imported_by_name,
      h.member_id = ? OR p.created_by = pm.user_id AS can_edit_mappings
    FROM canva_history_imports h
    LEFT JOIN users u ON u.id = h.member_id
    JOIN projects p ON p.id = h.project_id
    JOIN project_members pm ON pm.project_id = h.project_id AND pm.user_id = ?
    WHERE h.project_id = ? AND (? IS NULL OR h.rowid < ?)
      AND (? IS NULL OR json_extract(h.snapshot_json, '$.designId') = ?)
    ORDER BY h.rowid DESC LIMIT ?
  `).all(userId, userId, projectId, before, before === null ? null : Number(before), designId, designId, RECENT_LIMIT + 1);
  const page = rows.slice(0, RECENT_LIMIT);
  return {
    imports: page.map(row => ({
      ...JSON.parse(row.snapshot_json), importedAt: row.imported_at, importedByName: row.imported_by_name,
      canEditMappings: Boolean(row.can_edit_mappings)
    })),
    nextCursor: rows.length > RECENT_LIMIT ? String(page.at(-1).cursor) : null
  };
}

async function readContributionEvidence(projectId, designId, { importId, changes, includeHighlights = false, backgroundDecisions = [] }) {
  if (typeof importId !== 'string' || !IMPORT_ID.test(importId) ||
      !Array.isArray(changes) || changes.length > 24 || typeof includeHighlights !== 'boolean' ||
      !Array.isArray(backgroundDecisions) || backgroundDecisions.length > 1000 ||
      (!includeHighlights && backgroundDecisions.length)) throw invalidImport();
  const row = await db.prepare(
    'SELECT snapshot_json FROM canva_history_imports WHERE project_id = ? AND import_id = ?'
  ).get(projectId, importId);
  const snapshot = row && JSON.parse(row.snapshot_json);
  if (!snapshot || snapshot.designId !== designId) {
    throw new CanvaHistoryError(400, '請選擇這份 Canva 簡報在目前專題中的版本紀錄。');
  }
  const members = await db.prepare('SELECT user_id FROM project_members WHERE project_id = ?').all(projectId);
  const byMember = new Map(members.map(({ user_id }) => [user_id, { memberId: user_id, changes: [] }]));
  const mappings = new Map(snapshot.mappings.map(({ author, memberId }) => [author, byMember.get(memberId)]));
  const memberForRecord = record => record && (record.mappedMemberId ? byMember.get(record.mappedMemberId) : mappings.get(record.author));
  const seen = new Set();
  let comparisonCount = 0;
  for (const change of changes) {
    const { recordIndex, page } = change || {};
    const text = change?.description;
    const description = field(typeof text === 'string' ? text.replace(/[\r\n\t]/g, ' ') : text, 240);
    const record = Number.isInteger(recordIndex) && snapshot.records[recordIndex];
    const member = memberForRecord(record);
    const key = JSON.stringify([recordIndex, page, change?.comparison === undefined ? description : null]);
    if (!member || !Number.isSafeInteger(page) || page < 1 || page > 1000 ||
        (!description && change?.comparison === undefined) || seen.has(key)) {
      throw new CanvaHistoryError(400, '請為已對應組員的版本填寫有效頁碼及改動內容，並移除重複項目。');
    }
    seen.add(key);
    let comparison;
    if (change.comparison !== undefined) {
      const previous = snapshot.records[recordIndex + 1];
      if (!previous || (++comparisonCount > MAX_COMPARISONS) ||
          (record.minute !== null && previous.minute !== null && previous.minute > record.minute)) {
        throw new CanvaHistoryError(400, '請選擇有前一個版本的紀錄進行比較。每次最多附上 8 組截圖。');
      }
      const before = readScreenshot(change.comparison?.before);
      const after = readScreenshot(change.comparison?.after);
      if (before.inlineData.data === after.inlineData.data) {
        throw new CanvaHistoryError(400, '前後版本使用了相同截圖，請確認各選一張對應畫面。');
      }
      comparison = { before, after, beforeTimestamp: previous.timestamp, ref: comparisonCount };
    }
    member.changes.push({ page, description, timestamp: record.timestamp, comparison });
  }
  let confirmedBackgrounds = [];
  let unconfirmedBackgroundPages = [];
  let jointEdits = [];
  if (includeHighlights) {
    const byUser = new Map();
    const { canvaEditedPages, canvaPageAttributions, canvaBackgroundCandidates, canvaContentAttributions } = await import('../src/utils/canva-attribution.mjs');
    const memberIds = new Map([...mappings].flatMap(([author, member]) => member ? [[author, member.memberId]] : []));
    jointEdits = snapshot.records.filter(record => record.authors?.length).map(record => ({
      timestamp: record.timestamp,
      participants: record.authors.map(author => ({ author, memberId: memberIds.get(author) })),
      pages: canvaEditedPages(record)
    }));
    const pages = canvaPageAttributions(snapshot.records.map(record => ({
      ...record, mappedMemberId: memberForRecord(record)?.memberId
    })), memberIds);
    const candidates = canvaBackgroundCandidates(pages);
    const eligible = new Set(candidates.map(candidate => candidate.memberId));
    const decisions = new Map();
    for (const item of backgroundDecisions) {
      if (!eligible.has(item?.memberId) || !['background', 'page-edit'].includes(item.action) || decisions.has(item.memberId)) {
        throw new CanvaHistoryError(400, '共用底圖的確認內容已變動，請重新讀取版本紀錄。');
      }
      decisions.set(item.memberId, item.action);
    }
    confirmedBackgrounds = candidates.filter(({ memberId }) => decisions.get(memberId) === 'background');
    unconfirmedBackgroundPages = candidates.filter(({ memberId }) => !decisions.has(memberId)).flatMap(({ pages }) => pages);
    for (const { memberId, pages, timestamp } of confirmedBackgrounds) {
      byUser.set(byMember.get(memberId), new Map([['background', {
        page: pages[0], timestamp, description: '', source: 'background', backgroundPages: pages
      }]]));
    }
    const originalPages = new Map(pages.map(item => [item.page, item]));
    for (const { page, scope, editors, creator } of canvaContentAttributions(pages, candidates, decisions)) {
      if (creator?.memberId) {
        const member = byMember.get(creator.memberId);
        const items = byUser.get(member) || new Map();
        items.set(`creation:${page}`, {
          page, timestamp: creator.timestamp, description: '', source: 'creation',
            modifiedByOthers: originalPages.get(page).sharedVersion ||
              originalPages.get(page).editors.some(editor => editor.memberId !== creator.memberId)
        });
        byUser.set(member, items);
      }
      for (const editor of editors) {
        const member = byMember.get(editor.memberId);
        if (!member || (!editor.regions.length && !editor.marked)) continue;
        const items = byUser.get(member) || new Map();
        items.set(`page:${page}`, {
          page, timestamp: editor.timestamp, description: '',
          ...(editor.regions.length ? {
            source: 'scan',
            location: scope === 'single' ? { scope } : { scope, regions: editor.regions.slice(0, 12) }
          } : { source: 'page-edit' })
        });
        byUser.set(member, items);
      }
    }
    for (const record of snapshot.records) {
      const { timestamp, highlights } = record;
      const member = memberForRecord(record);
      if (!member || !highlights?.length) continue;
      let items = byUser.get(member);
      if (!items) {
        items = new Map();
        byUser.set(member, items);
      }
      for (const { page, label, visual } of highlights) {
        if (visual || !page || !label) continue;
        const key = JSON.stringify([page, label]);
        if (!items.has(key)) items.set(key, { page, description: label, timestamp, source: 'highlight' });
      }
    }
    for (const [member, items] of byUser) {
      member.changes.push(...items.values());
    }
  }
  const assessedMembers = [...byMember.values()];
  const contentPages = new Set(assessedMembers.flatMap(member => member.changes.flatMap(change => change.source === 'background' ? [] : [change.page])));
  const backgroundOnlyPages = [...new Set(confirmedBackgrounds.flatMap(item => item.pages))]
    .filter(page => !contentPages.has(page)).sort((a, b) => a - b);
  return { importId, reachedEnd: snapshot.reachedEnd, members: assessedMembers, jointEdits,
    backgroundOnlyPages, unconfirmedBackgroundPages: [...new Set(unconfirmedBackgroundPages)].sort((a, b) => a - b) };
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
    projectId, userId, JSON.stringify([...snapshot.mappings, ...snapshot.records.filter(record => record.mappedMemberId)
      .map(record => ({ memberId: record.mappedMemberId }))]), projectId);
  if (saved.changes) return;
  const membership = await db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  if (!membership) throw accessDenied();
  const existing = await db.prepare('SELECT member_id FROM canva_history_imports WHERE project_id = ? AND import_id = ?')
    .get(projectId, snapshot.importId);
  if (existing?.member_id === userId) return;
  if (existing) throw new CanvaHistoryError(409, '這批紀錄已由其他組員匯入。');
  throw new CanvaHistoryError(400, '指定的組員已不在專題中，請重新選擇。');
}

async function updateCanvaRecordMappings(projectId, userId, body) {
  const { importId, changes } = body || {};
  if (typeof importId !== 'string' || !IMPORT_ID.test(importId) ||
      !Array.isArray(changes) || !changes.length || changes.length > 1000) throw invalidImport();
  await initSchema();
  const row = await db.prepare(`
    SELECT h.snapshot_json FROM canva_history_imports h
    JOIN projects p ON p.id = h.project_id
    JOIN project_members pm ON pm.project_id = h.project_id AND pm.user_id = ?
    WHERE h.project_id = ? AND h.import_id = ? AND (h.member_id = pm.user_id OR p.created_by = pm.user_id)
  `).get(userId, projectId, importId);
  if (!row) throw accessDenied();
  const snapshot = JSON.parse(row.snapshot_json);
  const seen = new Set();
  const selected = [];
  for (const change of changes) {
    const { recordIndex } = change || {};
    const record = Number.isInteger(recordIndex) && snapshot.records[recordIndex];
    if (!record || record.author || record.authors || seen.has(recordIndex)) throw invalidImport();
    seen.add(recordIndex);
    const memberId = field(change.memberId, 128);
    if (memberId) {
      record.mappedMemberId = memberId;
      selected.push(memberId);
    } else {
      delete record.mappedMemberId;
    }
  }
  const saved = await db.prepare(`
    UPDATE canva_history_imports SET snapshot_json = ?
    WHERE project_id = ? AND import_id = ? AND snapshot_json = ?
      AND EXISTS (SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?
        AND (canva_history_imports.member_id = user_id OR EXISTS (
          SELECT 1 FROM projects p WHERE p.id = canva_history_imports.project_id AND p.created_by = user_id
        )))
      AND NOT EXISTS (
        SELECT 1 FROM json_each(?) AS selected
        WHERE NOT EXISTS (SELECT 1 FROM project_members WHERE project_id = ? AND user_id = selected.value)
      )
  `).run(JSON.stringify(snapshot), projectId, importId, row.snapshot_json, projectId, userId, JSON.stringify(selected), projectId);
  if (!saved.changes) throw new CanvaHistoryError(409, '版本紀錄或專題組員已變動，請重新載入後再對應。');
}

module.exports = { CanvaHistoryError, listCanvaHistory, saveCanvaHistory, readContributionEvidence, updateCanvaRecordMappings };
