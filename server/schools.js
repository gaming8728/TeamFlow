const { randomBytes } = require('node:crypto');
const { db } = require('./db');

const observationPermission = `
  SELECT c.id, c.name FROM school_classes c
  JOIN school_members m ON m.school_id = c.school_id
  WHERE c.id = ? AND m.user_id = ? AND (
    m.role = 'admin' OR (m.role = 'teacher' AND EXISTS (
      SELECT 1 FROM school_class_members cm WHERE cm.class_id = c.id AND cm.user_id = m.user_id
    ))
  )
`;

class SchoolError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

const statement = (sql, ...args) => ({ sql, args });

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
      SELECT 1 FROM school_members WHERE school_id = ? AND user_id = ? AND role = 'teacher'
    `, schoolId, teacherId);
    if (!teacher) throw new SchoolError(400, '只能指派該校已加入的老師。');
    const sql = assigned
      ? 'INSERT INTO school_class_members (class_id, user_id, school_id) VALUES (?, ?, ?) ON CONFLICT(class_id, user_id) DO NOTHING'
      : 'DELETE FROM school_class_members WHERE class_id = ? AND user_id = ? AND school_id = ?';
    await tx.execute(statement(sql, classId, teacherId, schoolId));
  });
}

async function deleteClass(classId, userId) {
  await withWrite(async tx => {
    const classroom = await get(tx, 'SELECT school_id FROM school_classes WHERE id = ?', classId);
    if (!classroom) throw new SchoolError(404, '找不到班級。');
    await requireAdmin(tx, classroom.school_id, userId);
    if (await get(tx, 'SELECT 1 FROM projects WHERE class_id = ? LIMIT 1', classId)) {
      throw new SchoolError(409, '此班級仍有專題。請先處理這些專題，再刪除班級。');
    }
    await tx.execute(statement('DELETE FROM school_classes WHERE id = ?', classId));
  });
}

async function addClassStudent(classId, userId, emailValue) {
  const email = cleanEmail(emailValue);
  return withWrite(async tx => {
    const classroom = await get(tx, observationPermission, classId, userId);
    if (!classroom) {
      throw new SchoolError(403, '只有本校管理員或負責該班的老師可以加入學生。');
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

async function removeClassStudent(classId, userId, studentId) {
  return withWrite(async tx => {
    if (!await get(tx, observationPermission, classId, userId)) {
      throw new SchoolError(403, '只有本校管理員或負責該班的老師可以移出學生。');
    }
    const student = await get(tx, `
      SELECT m.school_id FROM school_classes c
      JOIN school_members m ON m.school_id = c.school_id AND m.role = 'student'
      WHERE c.id = ? AND m.user_id = ?
    `, classId, studentId);
    if (!student) throw new SchoolError(404, '找不到該校的學生帳號。');

    const projectMembership = await get(tx, `
      SELECT 1 FROM projects p JOIN project_members pm ON pm.project_id = p.id
      WHERE p.class_id = ? AND pm.user_id = ? LIMIT 1
    `, classId, studentId);
    if (projectMembership) {
      throw new SchoolError(409, '此學生仍參與本班專題。請先處理專題成員關係，再移出班級。');
    }
    await tx.execute(statement(
      'DELETE FROM school_class_members WHERE class_id = ? AND school_id = ? AND user_id = ?',
      classId, student.school_id, studentId
    ));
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
      WHERE self.user_id = ? AND self.role = 'admin' AND staff.role = 'teacher'
    `, userId)
  ], 'read')).map(result => result.rows);
  const byClassName = new Intl.Collator('zh-TW', { numeric: true });
  classes.sort((a, b) => byClassName.compare(a.name, b.name) || a.id.localeCompare(b.id));
  return memberships.map(school => ({
    id: school.id,
    name: school.name,
    role: school.role,
    classes: classes.filter(row => row.school_id === school.id).map(row => ({
      id: row.id,
      name: row.name,
      canObserve: school.role === 'admin' || (school.role === 'teacher' && Boolean(row.assigned)),
      teacherIds: assigned.filter(item => item.class_id === row.id).map(item => item.user_id)
    }))
  }));
}

async function observeClass(classId, userId) {
  const [classes, students, projects, members, tasks] = (await db.batch([
    statement(observationPermission, classId, userId),
    statement(`
      WITH permitted AS (${observationPermission})
      SELECT u.id, u.name, u.email FROM permitted c JOIN school_class_members cm ON cm.class_id = c.id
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
  if (!classes.length) throw new SchoolError(403, '只有本校管理員或負責該班的老師可以查看分組。');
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

// Class observation never grants membership in the editable project workspace.
const classProjectAccess = `
  SELECT p.id, p.title, p.description, p.goal, p.status, p.due_date, c.name AS class_name,
    CASE
      WHEN sm.role = 'admin' THEN 'admin'
      WHEN cm.user_id IS NOT NULL AND sm.role = 'teacher' THEN 'teacher'
      WHEN cm.user_id IS NOT NULL AND sm.role = 'student' AND pm.user_id IS NOT NULL THEN 'student'
    END AS viewer_role
  FROM projects p JOIN school_classes c ON c.id = p.class_id
  JOIN school_members sm ON sm.school_id = c.school_id AND sm.user_id = ?
  LEFT JOIN school_class_members cm ON cm.class_id = c.id AND cm.user_id = sm.user_id
  LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = sm.user_id
  WHERE p.class_id = ? AND p.id = ?
`;

async function observeClassProject(classId, projectId, userId) {
  const args = [userId, classId, projectId];
  const permitted = `WITH permitted AS (SELECT * FROM (${classProjectAccess}) WHERE viewer_role IS NOT NULL)`;
  const [[project], members, phases, tasks] = (await db.batch([
    statement(`${permitted} SELECT * FROM permitted`, ...args),
    statement(`${permitted} SELECT u.id, u.name
      FROM permitted p JOIN project_members pm ON pm.project_id = p.id JOIN users u ON u.id = pm.user_id
      ORDER BY pm.joined_at, u.id`, ...args),
    statement(`${permitted} SELECT ph.id, ph.title, ph.goal FROM permitted p JOIN phases ph ON ph.project_id = p.id
      ORDER BY ph.phase_order, ph.id`, ...args),
    statement(`${permitted} SELECT t.id, t.phase_id, t.title, t.description, t.status, t.due_date,
             t.assignee_id, t.collaborator_id, t.progress, t.checklist_json, t.blocker_json
      FROM permitted p JOIN tasks t ON t.project_id = p.id
      ORDER BY t.due_date IS NULL OR t.due_date = '', t.due_date, t.created_at, t.id`, ...args)
  ], 'read')).map(result => result.rows);
  if (!project) throw new SchoolError(403, '你無法檢視這個班級專題。');

  return {
    id: project.id, className: project.class_name, title: project.title, description: project.description || '',
    goal: project.goal || '', status: project.status, dueDate: project.due_date || '',
    canDiscussTasks: project.viewer_role !== 'admin',
    members, phases,
    tasks: tasks.map(task => ({
      id: task.id, phaseId: task.phase_id, title: task.title, description: task.description || '',
      status: task.status, dueDate: task.due_date || '', assigneeId: task.assignee_id,
      collaboratorId: task.collaborator_id, progress: task.progress || 0,
      checklist: JSON.parse(task.checklist_json || '[]'), blocker: JSON.parse(task.blocker_json || 'null')
    }))
  };
}

const assignedTeacherForTask = `
  SELECT 1 FROM school_class_members cm JOIN school_members m
    ON m.school_id = cm.school_id AND m.user_id = cm.user_id
  WHERE cm.class_id = p.class_id AND cm.user_id = ? AND m.role = 'teacher'
`;

async function classProjectRole(classId, projectId, userId) {
  return (await db.prepare(classProjectAccess).get(userId, classId, projectId))?.viewer_role;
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
  SchoolError, withWrite, setSchoolMember, listSchoolMembers, createClass, deleteClass,
  setTeacherAssignment, addClassStudent, removeClassStudent, listSchools, observeClass,
  observeClassProject, classProjectRole, assignedTeacherForTask, requireClassStudent
};
