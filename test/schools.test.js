const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { test } = require('node:test');

process.env.TURSO_DATABASE_URL = 'file::memory:';
process.env.TURSO_AUTH_TOKEN = 'local-test';

test('school migration preserves existing project rows', async () => {
  const modulePath = require.resolve('../server/db');
  const { db, initSchema } = require(modulePath);
  try {
    await db.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY);
      CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT);
      INSERT INTO projects VALUES ('old-project', 'Existing group');
      CREATE TABLE teamflow_schema_v2 (version INTEGER PRIMARY KEY);
    `);
    await initSchema();
    const project = await db.prepare('SELECT title, class_id FROM projects WHERE id = ?').get('old-project');
    assert.equal(project.title, 'Existing group');
    assert.equal(project.class_id, null);
    assert.ok(await db.prepare("SELECT name FROM sqlite_master WHERE name = 'teamflow_schema_v3'").get());
  } finally {
    db.client.close();
    delete require.cache[modulePath];
  }
});

test('school onboarding, classroom assignments and student project boundaries', async t => {
  const { db, initSchema } = require('../server/db');
  const { provisionSchool } = require('../server/schools');
  await initSchema();
  const schedule = global.setInterval;
  const timers = t.mock.method(global, 'setInterval', (...args) => schedule(...args).unref());
  const server = createServer(require('../server'));
  timers.mock.restore();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    db.client.close();
  });
  const ids = ['admin', 'teacher', 'leader', 'student', 'other-class', 'outsider', 'other-admin', 'other-teacher'];
  const email = id => id + '@example.test';
  for (const id of ids) {
    await db.prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, id, email(id), '', '2026-01-01');
    await db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(id, id, '2026-01-01', '2099-01-01');
  }
  async function request(path, user, body, method = body ? 'POST' : 'GET', expected = body ? 201 : 200) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method,
      headers: { ...(user && { Authorization: 'Bearer ' + user }), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json();
    const context = `${method} ${path} (${user}): ${data.error ?? ''}`;
    if (Array.isArray(expected)) {
      assert.ok(expected.includes(response.status), context);
      return response.status;
    }
    assert.equal(response.status, expected, context);
    return data;
  }
  const join = (user, code, expected = 200) => request('/schools/join', user, { code }, 'POST', expected);
  const assign = (classId, teacher, admin = 'admin', method = 'PUT', expected = 200) =>
    request(`/school-classes/${classId}/teachers/${teacher}`, admin, undefined, method, expected);
  const enroll = (classId, teacher, student, status = 200) =>
    request(`/school-classes/${classId}/students`, teacher, { email: email(student) }, 'PUT', status);
  const setMember = (schoolId, admin, account, role, status = 200) =>
    request(`/schools/${schoolId}/members`, admin, { email: email(account), role }, 'PUT', status);
  const observe = (classId, user, expected = 200) =>
    request(`/school-classes/${classId}/observation`, user, undefined, 'GET', expected);
  let classA;
  let classB;

  await t.test('provisions the school and allows only its admin to directly set member roles', async () => {
    const previous = await provisionSchool('sample-school', 'Sample school', email('admin'));
    await db.prepare('UPDATE school_invites SET expires_at = ? WHERE code_hash = ?')
      .run(Date.now() - 1000, createHash('sha256').update(previous.code).digest('hex'));
    await join('admin', previous.code, 404);
    const first = await provisionSchool('sample-school', 'Sample school', email('admin'));
    await join('admin', previous.code, 404);
    await join('teacher', first.code, 403);
    const statuses = await Promise.all([join('admin', first.code, [200, 404]), join('admin', first.code, [200, 404])]);
    assert.deepEqual(statuses.sort(), [200, 404]);
    await join('admin', first.code, 404);
    await assert.rejects(provisionSchool('sample-school', 'Sample school', email('outsider')), { statusCode: 409 });
    await request('/schools', null, undefined, 'GET', 401);
    assert.equal((await request('/schools', 'outsider')).schools.length, 0);
    await setMember('sample-school', 'outsider', 'teacher', 'teacher', 403);
    await setMember('sample-school', 'admin', 'unregistered', 'teacher', 404);
    await setMember('sample-school', 'admin', 'teacher', 'admin', 400);
    await setMember('sample-school', 'admin', 'admin', 'teacher', 409);
    assert.equal((await setMember('sample-school', 'admin', 'teacher', 'teacher')).role, 'teacher');
    for (const id of ['leader', 'student', 'other-class']) {
      assert.equal((await setMember('sample-school', 'admin', id, 'student')).role, 'student');
    }
    assert.equal((await request('/schools', 'teacher')).schools[0].role, 'teacher');
    const { members } = await request('/schools/sample-school/members', 'admin');
    assert.equal(members.length, 5);
    await request('/schools/sample-school/members', 'teacher', undefined, 'GET', 403);
    await join('other-admin', (await provisionSchool('other-school', 'Other school', email('other-admin'))).code);
    await setMember('other-school', 'other-admin', 'other-teacher', 'teacher');
    await setMember('sample-school', 'other-admin', 'outsider', 'student', 403);
  });

  await t.test('enrolls eligible students directly and clears class permissions when a role changes', async () => {
    classA = await request('/schools/sample-school/classes', 'admin', { name: 'Class A' });
    classB = await request('/schools/sample-school/classes', 'admin', { name: 'Class B' });
    await request('/schools/sample-school/classes', 'teacher', { name: 'Class C' }, 'POST', 403);
    await assign(classA.id, 'other-teacher', 'admin', 'PUT', 400);
    await assign(classA.id, 'teacher', 'other-admin', 'PUT', 403);
    await observe(classA.id, 'admin', 403);
    await enroll(classA.id, 'teacher', 'leader', 403);
    await assign(classA.id, 'teacher');
    await assign(classB.id, 'admin');
    const teacherSchools = (await request('/schools', 'teacher')).schools;
    assert.deepEqual(teacherSchools[0].classes.map(c => c.id), [classA.id]);
    await enroll(classA.id, 'teacher', 'outsider', 404);
    await enroll(classA.id, 'teacher', 'teacher', 404);
    await enroll(classB.id, 'teacher', 'leader', 403);
    assert.equal((await enroll(classA.id, 'teacher', 'leader')).id, 'leader');
    assert.equal((await enroll(classA.id, 'teacher', 'leader')).id, 'leader');
    await enroll(classA.id, 'teacher', 'student');
    await enroll(classB.id, 'admin', 'other-class');
    assert.deepEqual((await observe(classA.id, 'teacher')).students.map(s => s.id), ['leader', 'student']);
    await setMember('sample-school', 'admin', 'teacher', 'student');
    await observe(classA.id, 'teacher', 403);
    await setMember('sample-school', 'admin', 'teacher', 'teacher');
    await observe(classA.id, 'teacher', 403);
    await assign(classA.id, 'teacher');
    await join('outsider', 'TFS-C-' + 'x'.repeat(32), 404);
    await observe(classA.id, 'leader', 403);
    await observe(classB.id, 'teacher', 403);
  });

  await t.test('limits grouping to classmates and returns only observation data', async () => {
    await request('/projects', 'other-class', { title: 'Wrong class', classId: classA.id }, 'POST', 403);
    await request('/projects', 'teacher', { title: 'Teacher group', classId: classA.id }, 'POST', 403);
    const { project: group } = await request('/projects', 'leader', { title: 'Class A group', classId: classA.id });
    assert.equal(group.classId, classA.id);
    assert.equal(group.schoolId, 'sample-school');
    await setMember('sample-school', 'admin', 'leader', 'teacher', 409);
    await request('/projects', 'other-class', { title: 'Class B group', classId: classB.id });
    const { project: independent } = await request('/projects', 'leader', { title: 'Independent' });
    assert.equal(independent.classId, null);
    assert.equal(independent.schoolId, null);
    for (const member of ['other-class', 'teacher', 'outsider']) {
      await request('/projects/join', member, { inviteCode: group.inviteCode }, 'POST', 404);
    }
    await request('/projects/join', 'student', { inviteCode: group.inviteCode }, 'POST', 200);
    await request('/projects/join', 'student', { inviteCode: group.inviteCode }, 'POST', 200);
    await request('/projects/join', 'outsider', { inviteCode: independent.inviteCode }, 'POST', 200);
    const studentProjects = (await request('/projects', 'student')).projects;
    assert.equal(studentProjects.find(project => project.id === group.id).classId, classA.id);
    assert.equal(studentProjects.find(project => project.id === group.id).schoolId, 'sample-school');

    const tasksPath = `/projects/${group.id}/tasks`;
    const { task } = await request(tasksPath, 'leader', {
      title: 'Field notes', description: 'Unshared note', assigneeId: 'student', status: 'blocked', dueDate: '2020-01-01'
    });
    const observation = await observe(classA.id, 'teacher');
    assert.deepEqual(observation.groups.map(project => project.title), ['Class A group']);
    const [observed] = observation.groups;
    assert.deepEqual(observed.members.map(member => member.name).sort(), ['leader', 'student']);
    assert.equal(observed.blockedCount, 1);
    assert.equal(observed.overdueCount, 1);
    assert.deepEqual(observed.tasks[0], {
      id: task.id, title: task.title, status: 'blocked', dueDate: '2020-01-01',
      assigneeId: 'student', collaboratorId: null, overdue: true
    });
    assert.ok(!JSON.stringify(observation).includes('Unshared note'));
    assert.ok(!JSON.stringify(observation).includes('@'));
    await request(`/projects/${group.id}`, 'teacher', undefined, 'GET', 403);
    await request(tasksPath, 'teacher', { title: 'Unpermitted change' }, 'POST', 403);
    await observe(classA.id, 'other-teacher', 403);
    await assign(classA.id, 'teacher', 'admin', 'DELETE');
    await observe(classA.id, 'teacher', 403);
    await enroll(classA.id, 'teacher', 'student', 403);
  });
});
