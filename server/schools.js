const { createHash, randomBytes } = require('node:crypto');
const { db } = require('./db');

const STAFF_INVITE_LIFETIME = 7 * 24 * 60 * 60 * 1000;
const observationPermission = `
  SELECT c.id, c.name FROM school_classes c
  JOIN school_class_members cm ON cm.class_id = c.id
  JOIN school_members m ON m.school_id = c.school_id AND m.user_id = cm.user_id
  WHERE c.id = ? AND cm.user_id = ? AND m.role IN ('admin', 'teacher')
`;

class SchoolError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

const statement = (sql, ...args) => ({ sql, args });
const hashInvite = code => createHash('sha256').update(code).digest('hex');

async function get(tx, sql, ...args) {
  return (await tx.execute(statement(sql, ...args))).rows[0];
}

async function withWrite(work) {
  const tx = await db.transaction('write');
  try {
    const result = await work(tx);
    await tx.commit();
    return result;
  } finally {
    tx.close();
  }
}

function cleanName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 100) throw new SchoolError(400, '名稱須為 1 至 100 個字。');
  return name;
}

function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new SchoolError(400, '請輸入有效的電子信箱。');
  }
  return email;
}

async function requireAdmin(tx, schoolId, userId) {
  const admin = await get(tx,
    "SELECT 1 FROM school_members WHERE school_id = ? AND user_id = ? AND role = 'admin'", schoolId, userId);
  if (!admin) throw new SchoolError(403, '只有該校的管理員可以執行這項操作。');
}

async function issueAdminInvite(tx, schoolId, email) {
  await tx.execute(statement("DELETE FROM school_invites WHERE school_id = ? AND role = 'admin'", schoolId));
  const code = 'TFS-T-' + randomBytes(24).toString('base64url');
  const expiresAt = Date.now() + STAFF_INVITE_LIFETIME;
  await tx.execute(statement(`
    INSERT INTO school_invites (code_hash, school_id, email, role, expires_at) VALUES (?, ?, ?, 'admin', ?)
  `, hashInvite(code), schoolId, email, expiresAt));
  return { code, expiresAt: new Date(expiresAt).toISOString() };
}

async function provisionSchool(schoolId, nameValue, emailValue) {
  if (typeof schoolId !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(schoolId)) {
    throw new SchoolError(400, '學校代碼須為 2 至 64 個小寫英文字母、數字或連字號，且以字母或數字開頭。');
  }
  const name = cleanName(nameValue);
  const email = cleanEmail(emailValue);
  return withWrite(async tx => {
    const school = await get(tx, 'SELECT name FROM schools WHERE id = ?', schoolId);
    if (school && school.name !== name) throw new SchoolError(409, '此學校代碼已使用，請確認學校名稱與原設定相同。');
    if (await get(tx, "SELECT 1 FROM school_members WHERE school_id = ? AND role = 'admin'", schoolId)) {
      throw new SchoolError(409, '此學校已有管理員，請由管理員直接新增成員。');
    }
    await tx.execute(statement('INSERT INTO schools (id, name) VALUES (?, ?) ON CONFLICT(id) DO NOTHING', schoolId, name));
    return issueAdminInvite(tx, schoolId, email);
  });
}

async function setSchoolMember(schoolId, userId, emailValue, role) {
  const email = cleanEmail(emailValue);
  if (role !== 'teacher' && role !== 'student') throw new SchoolError(400, '請選擇老師或學生身分。');
  return withWrite(async tx => {
    await requireAdmin(tx, schoolId, userId);
    const member = await get(tx, `
      SELECT u.id, u.name, u.email, m.role FROM users u
      LEFT JOIN school_members m ON m.user_id = u.id AND m.school_id = ?
      WHERE u.email = ? COLLATE NOCASE
    `, schoolId, email);
    if (!member) throw new SchoolError(404, '找不到這個 TeamFlow 帳號，請對方先註冊。');
    if (member.role === 'admin') throw new SchoolError(409, '這個帳號是學校管理員。');
    if (member.role && member.role !== role) {
      const projectMembership = await get(tx, `
        SELECT 1 FROM project_members pm JOIN projects p ON p.id = pm.project_id
        JOIN school_classes c ON c.id = p.class_id
        WHERE c.school_id = ? AND pm.user_id = ? LIMIT 1
      `, schoolId, member.id);
      if (projectMembership) throw new SchoolError(409, '此成員仍參與班級專題。請先處理專題分工及成員關係，再變更身分。');
      await tx.execute(statement('DELETE FROM school_class_members WHERE school_id = ? AND user_id = ?', schoolId, member.id));
    }
    await tx.execute(statement(`
      INSERT INTO school_members (school_id, user_id, role) VALUES (?, ?, ?)
      ON CONFLICT(school_id, user_id) DO UPDATE SET role = excluded.role
    `, schoolId, member.id, role));
    return { id: member.id, name: member.name, email: member.email, role };
  });
}

async function listSchoolMembers(schoolId, userId) {
  const [access, members] = await db.batch([
    statement("SELECT 1 FROM school_members WHERE school_id = ? AND user_id = ? AND role = 'admin'", schoolId, userId),
    statement(`
      SELECT u.id, u.name, u.email, m.role FROM school_members m JOIN users u ON u.id = m.user_id
      WHERE m.school_id = ? AND EXISTS (
        SELECT 1 FROM school_members a WHERE a.school_id = m.school_id AND a.user_id = ? AND a.role = 'admin'
      ) ORDER BY u.name, u.id
    `, schoolId, userId)
  ], 'read');
  if (!access.rows.length) throw new SchoolError(403, '只有該校的管理員可以查看成員清單。');
  return members.rows;
}

async function acceptInvite(userId, value) {
  const code = typeof value === 'string' ? value.trim() : '';
  if (!/^TFS-T-[A-Za-z0-9_-]{32}$/.test(code)) throw new SchoolError(404, '管理員開通碼無效或已失效。學生請由老師加入班級。');
  return withWrite(async tx => {
    const hash = hashInvite(code);
    const invite = await get(tx, "SELECT * FROM school_invites WHERE code_hash = ? AND role = 'admin'", hash);
    if (!invite || invite.expires_at <= Date.now()) {
      throw new SchoolError(404, '管理員開通碼無效或已失效。老師與學生請由管理員加入學校。');
    }
    const schoolId = invite.school_id;
    if (!await get(tx, 'SELECT 1 FROM users WHERE id = ? AND email = ? COLLATE NOCASE', userId, invite.email)) {
      throw new SchoolError(403, '請以收到管理員開通碼的電子信箱登入。');
    }
    if (await get(tx, "SELECT 1 FROM school_members WHERE school_id = ? AND role = 'admin'", schoolId)) {
      throw new SchoolError(409, '這所學校已開通管理員。');
    }
    const enrolled = await get(tx, 'SELECT 1 FROM school_members WHERE school_id = ? AND user_id = ?', schoolId, userId);
    if (enrolled) throw new SchoolError(409, '你的帳號已有該校身分。');
    await tx.execute(statement('DELETE FROM school_invites WHERE code_hash = ?', hash));
    await tx.execute(statement("INSERT INTO school_members (school_id, user_id, role) VALUES (?, ?, 'admin')", schoolId, userId));
    return { schoolId };
  });
}

async function createClass(schoolId, userId, value) {
  const name = cleanName(value);
  return withWrite(async tx => {
    await requireAdmin(tx, schoolId, userId);
    const id = 'class_' + randomBytes(12).toString('hex');
    const result = await tx.execute(statement(`
      INSERT INTO school_classes (id, school_id, name) VALUES (?, ?, ?)
      ON CONFLICT(school_id, name) DO NOTHING
    `, id, schoolId, name));
    if (!result.rowsAffected) throw new SchoolError(409, '該校已有同名班級。');
    return { id, name };
  });
}

async function setTeacherAssignment(classId, userId, teacherId, assigned) {
  return withWrite(async tx => {
    const classroom = await get(tx, 'SELECT school_id FROM school_classes WHERE id = ?', classId);
    if (!classroom) throw new SchoolError(404, '找不到班級。');
    const schoolId = classroom.school_id;
    await requireAdmin(tx, schoolId, userId);
    const teacher = await get(tx, `
      SELECT 1 FROM school_members WHERE school_id = ? AND user_id = ? AND role IN ('admin', 'teacher')
    `, schoolId, teacherId);
    if (!teacher) throw new SchoolError(400, '只能指派該校已加入的老師。');
    const sql = assigned
      ? 'INSERT INTO school_class_members (class_id, user_id, school_id) VALUES (?, ?, ?) ON CONFLICT(class_id, user_id) DO NOTHING'
      : 'DELETE FROM school_class_members WHERE class_id = ? AND user_id = ? AND school_id = ?';
    await tx.execute(statement(sql, classId, teacherId, schoolId));
  });
}

async function addClassStudent(classId, userId, emailValue) {
  const email = cleanEmail(emailValue);
  return withWrite(async tx => {
    const classroom = await get(tx, observationPermission, classId, userId);
    if (!classroom) {
      throw new SchoolError(403, '只有負責這個班級的老師可以加入學生。');
    }
    const student = await get(tx, `
      SELECT u.id, u.name, m.school_id FROM school_classes c
      JOIN school_members m ON m.school_id = c.school_id AND m.role = 'student'
      JOIN users u ON u.id = m.user_id
      WHERE c.id = ? AND u.email = ? COLLATE NOCASE
    `, classId, email);
    if (!student) throw new SchoolError(404, '找不到該校的學生帳號，請管理員先將對方加入學校並設為學生。');
    await tx.execute(statement(`
      INSERT INTO school_class_members (school_id, class_id, user_id) VALUES (?, ?, ?)
      ON CONFLICT(class_id, user_id) DO NOTHING
    `, student.school_id, classId, student.id));
    return { id: student.id, name: student.name };
  });
}

async function listSchools(userId) {
  const [memberships, classes, assigned] = (await db.batch([
    statement(`
      SELECT s.id, s.name, m.role FROM schools s JOIN school_members m ON m.school_id = s.id
      WHERE m.user_id = ? ORDER BY s.name, s.id
    `, userId),
    statement(`
      SELECT c.id, c.school_id, c.name, cm.user_id IS NOT NULL AS assigned
      FROM school_members m
      JOIN school_classes c ON c.school_id = m.school_id
      LEFT JOIN school_class_members cm ON cm.class_id = c.id AND cm.user_id = m.user_id
      WHERE m.user_id = ? AND (m.role = 'admin' OR cm.user_id IS NOT NULL)
      ORDER BY c.name, c.id
    `, userId),
    statement(`
      SELECT cm.class_id, cm.user_id FROM school_members self
      JOIN school_class_members cm ON cm.school_id = self.school_id
      JOIN school_members staff ON staff.school_id = cm.school_id AND staff.user_id = cm.user_id
      WHERE self.user_id = ? AND self.role = 'admin' AND staff.role IN ('admin', 'teacher')
    `, userId)
  ], 'read')).map(result => result.rows);
  return memberships.map(school => ({
    id: school.id,
    name: school.name,
    role: school.role,
    classes: classes.filter(row => row.school_id === school.id).map(row => ({
      id: row.id,
      name: row.name,
      canObserve: school.role !== 'student' && Boolean(row.assigned),
      teacherIds: assigned.filter(item => item.class_id === row.id).map(item => item.user_id)
    }))
  }));
}

async function observeClass(classId, userId) {
  const [classes, students, projects, members, tasks] = (await db.batch([
    statement(observationPermission, classId, userId),
    statement(`
      WITH permitted AS (${observationPermission})
      SELECT u.id, u.name FROM permitted c JOIN school_class_members cm ON cm.class_id = c.id
      JOIN school_members m ON m.school_id = cm.school_id AND m.user_id = cm.user_id AND m.role = 'student'
      JOIN users u ON u.id = cm.user_id ORDER BY u.name, u.id
    `, classId, userId),
    statement(`
      WITH permitted AS (${observationPermission})
      SELECT p.id, p.title, p.status, p.due_date FROM projects p JOIN permitted c ON c.id = p.class_id
      ORDER BY p.title, p.id
    `, classId, userId),
    statement(`
      WITH permitted AS (${observationPermission})
      SELECT p.id AS project_id, u.id, u.name FROM projects p JOIN permitted c ON c.id = p.class_id
      JOIN project_members pm ON pm.project_id = p.id JOIN users u ON u.id = pm.user_id
      ORDER BY pm.joined_at, u.id
    `, classId, userId),
    statement(`
      WITH permitted AS (${observationPermission})
      SELECT p.id AS project_id, t.id, t.title, t.status, t.due_date, t.assignee_id, t.collaborator_id,
             (t.status <> 'done' AND COALESCE(t.due_date, '') <> ''
               AND date(t.due_date) < date('now', '+8 hours')) AS overdue
      FROM projects p JOIN permitted c ON c.id = p.class_id JOIN tasks t ON t.project_id = p.id
      ORDER BY t.due_date IS NULL OR t.due_date = '', t.due_date, t.created_at, t.id
    `, classId, userId)
  ], 'read')).map(result => result.rows);
  if (!classes.length) throw new SchoolError(403, '只有負責這個班級的老師可以查看分組。');
  const groups = new Map(projects.map(row => [row.id, {
    id: row.id, title: row.title, status: row.status, dueDate: row.due_date || '', members: [], tasks: []
  }]));
  for (const member of members) groups.get(member.project_id).members.push({ id: member.id, name: member.name });
  for (const task of tasks) groups.get(task.project_id).tasks.push({
    id: task.id, title: task.title, status: task.status, dueDate: task.due_date || '',
    assigneeId: task.assignee_id, collaboratorId: task.collaborator_id, overdue: Boolean(task.overdue)
  });
  return { id: classes[0].id, name: classes[0].name, students, groups: Array.from(groups.values(), group => ({
    ...group,
    completedCount: group.tasks.filter(task => task.status === 'done').length,
    overdueCount: group.tasks.filter(task => task.overdue).length,
    blockedCount: group.tasks.filter(task => task.status === 'blocked').length
  })) };
}

async function requireClassStudent(tx, classId, userId) {
  const student = await get(tx, `
    SELECT 1 FROM school_class_members cm JOIN school_members m
      ON m.school_id = cm.school_id AND m.user_id = cm.user_id
    WHERE cm.class_id = ? AND cm.user_id = ? AND m.role = 'student'
  `, classId, userId);
  if (!student) throw new SchoolError(403, '只有已加入該班的學生可以建立班級專題。');
}

module.exports = {
  SchoolError, withWrite, provisionSchool, setSchoolMember, listSchoolMembers, acceptInvite, createClass,
  setTeacherAssignment, addClassStudent, listSchools, observeClass, requireClassStudent
};
