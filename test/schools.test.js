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
      CREATE TABLE tasks (id TEXT PRIMARY KEY, actual_hours REAL);
      INSERT INTO tasks VALUES ('old-task', 5);
      CREATE TABLE notifications (id TEXT PRIMARY KEY);
      CREATE TABLE teamflow_schema_v2 (version INTEGER PRIMARY KEY);
    `);
    await initSchema();
    const project = await db.prepare('SELECT title, class_id FROM projects WHERE id = ?').get('old-project');
    assert.equal(project.title, 'Existing group');
    assert.equal(project.class_id, null);
    assert.ok(await db.prepare("SELECT name FROM sqlite_master WHERE name = 'teamflow_schema_v3'").get());
    const task = await db.prepare("SELECT actual_hours, worklogs_json FROM tasks WHERE id = 'old-task'").get();
    assert.equal(task.actual_hours, 5);
    assert.equal(task.worklogs_json, null);
  } finally {
    db.client.close();
    delete require.cache[modulePath];
  }
});

test('school onboarding, classroom assignments and student project boundaries', async t => {
  const { db, initSchema } = require('../server/db');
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
    assert.equal(response.status, expected, context);
    return data;
  }
  const assign = (classId, teacher, admin = 'admin', method = 'PUT', expected = 200) =>
    request(`/school-classes/${classId}/teachers/${teacher}`, admin, undefined, method, expected);
  const enroll = (classId, teacher, student, status = 200) =>
    request(`/school-classes/${classId}/students`, teacher, { email: email(student) }, 'PUT', status);
  const removeStudent = (classId, teacher, student, status = 200) =>
    request(`/school-classes/${classId}/students/${student}`, teacher, undefined, 'DELETE', status);
  const setMember = (schoolId, admin, account, role, status = 200) =>
    request(`/schools/${schoolId}/members`, admin, { email: email(account), role }, 'PUT', status);
  const observe = (classId, user, expected = 200) =>
    request(`/school-classes/${classId}/observation`, user, undefined, 'GET', expected);
  let classA;
  let classB;

  await t.test('rejects old admin codes and allows database-assigned admins to manage members', async () => {
    await db.exec(`
      INSERT INTO schools (id, name) VALUES
        ('sample-school', 'Sample school'), ('other-school', 'Other school'), ('legacy-school', 'Legacy school');
      INSERT INTO school_members (school_id, user_id, role) VALUES
        ('sample-school', 'admin', 'admin'), ('other-school', 'other-admin', 'admin');
    `);
    const oldCode = 'TFS-T-' + 'x'.repeat(32);
    await db.prepare(`
      INSERT INTO school_invites (code_hash, school_id, email, role, expires_at)
      VALUES (?, 'legacy-school', ?, 'admin', ?)
    `).run(createHash('sha256').update(oldCode).digest('hex'), email('outsider'), Date.now() + 60_000);
    await request('/schools/join', 'outsider', { code: oldCode }, 'POST', 404);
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
    await setMember('other-school', 'other-admin', 'other-teacher', 'teacher');
    await setMember('sample-school', 'other-admin', 'outsider', 'student', 403);
  });

  await t.test('enrolls eligible students directly and clears class permissions when a role changes', async () => {
    classA = await request('/schools/sample-school/classes', 'admin', { name: 'Class A' });
    classB = await request('/schools/sample-school/classes', 'admin', { name: 'Class B' });
    await request('/schools/sample-school/classes', 'teacher', { name: 'Class C' }, 'POST', 403);
    await assign(classA.id, 'other-teacher', 'admin', 'PUT', 400);
    await assign(classA.id, 'teacher', 'other-admin', 'PUT', 403);
    assert.equal((await observe(classA.id, 'admin')).id, classA.id);
    assert.equal((await observe(classB.id, 'admin')).id, classB.id);
    await observe(classA.id, 'other-admin', 403);
    await assign(classA.id, 'admin', 'admin', 'PUT', 400);
    await enroll(classA.id, 'teacher', 'leader', 403);
    await assign(classA.id, 'teacher');
    await db.prepare('INSERT INTO school_class_members (school_id, class_id, user_id) VALUES (?, ?, ?)')
      .run('sample-school', classB.id, 'admin');
    const adminClasses = (await request('/schools', 'admin')).schools[0].classes;
    assert.deepEqual(adminClasses.map(item => [item.id, item.canObserve, item.teacherIds]), [
      [classA.id, true, ['teacher']], [classB.id, true, []]
    ]);
    const teacherSchools = (await request('/schools', 'teacher')).schools;
    assert.deepEqual(teacherSchools[0].classes.map(c => c.id), [classA.id]);
    await enroll(classA.id, 'teacher', 'outsider', 404);
    await enroll(classA.id, 'teacher', 'teacher', 404);
    await enroll(classB.id, 'teacher', 'leader', 403);
    assert.equal((await enroll(classA.id, 'teacher', 'leader')).id, 'leader');
    assert.equal((await enroll(classA.id, 'teacher', 'leader')).id, 'leader');
    await enroll(classA.id, 'teacher', 'student');
    await enroll(classB.id, 'admin', 'other-class');
    await enroll(classA.id, 'other-admin', 'other-class', 403);
    assert.deepEqual((await observe(classA.id, 'teacher')).students.map(s => s.id), ['leader', 'student']);
    await setMember('sample-school', 'admin', 'teacher', 'student');
    await observe(classA.id, 'teacher', 403);
    await setMember('sample-school', 'admin', 'teacher', 'teacher');
    await observe(classA.id, 'teacher', 403);
    await assign(classA.id, 'teacher');
    await observe(classA.id, 'leader', 403);
    await observe(classB.id, 'teacher', 403);
  });

  await t.test('allows school admins and assigned teachers to remove only that class membership', async () => {
    await enroll(classB.id, 'admin', 'student');
    await removeStudent(classA.id, 'other-teacher', 'student', 403);
    await removeStudent(classA.id, 'other-admin', 'student', 403);
    await removeStudent(classA.id, 'student', 'leader', 403);
    await removeStudent(classA.id, 'teacher', 'teacher', 404);
    await removeStudent(classA.id, 'teacher', 'student');
    await enroll(classA.id, 'teacher', 'student');
    await removeStudent(classA.id, 'admin', 'student');
    assert.deepEqual((await observe(classA.id, 'teacher')).students, [
      { id: 'leader', name: 'leader', email: email('leader') }
    ]);
    const [membership] = (await request('/schools', 'student')).schools;
    assert.equal(membership.role, 'student');
    assert.deepEqual(membership.classes.map(item => item.id), [classB.id]);
    await request('/projects', 'student', { title: 'Former class', classId: classA.id }, 'POST', 403);
    await enroll(classA.id, 'teacher', 'student');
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
      await request('/projects/join', member, { inviteCode: group.inviteCode }, 'POST', 403);
    }
    await request('/projects/join', 'student', { inviteCode: group.inviteCode }, 'POST', 200);
    await request('/projects/join', 'student', { inviteCode: group.inviteCode }, 'POST', 200);
    await removeStudent(classA.id, 'teacher', 'leader', 409);
    await removeStudent(classA.id, 'teacher', 'student', 409);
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
    assert.ok(!JSON.stringify(observation.groups).includes('@'));
    await request(`/projects/${group.id}`, 'teacher', undefined, 'GET', 403);
    await request(tasksPath, 'teacher', { title: 'Unpermitted change' }, 'POST', 403);
    const classroomProject = (classId, projectId) => `/school-classes/${classId}/projects/${projectId}`;
    const viewPath = classroomProject(classA.id, group.id);
    const commentsPath = `/tasks/${task.id}/comments`;
    const view = await request(viewPath, 'teacher');
    assert.equal(view.title, group.title);
    assert.equal(view.tasks[0].description, 'Unshared note');
    assert.equal(view.canDiscussTasks, true);
    assert.ok(!('notes' in view));
    assert.ok(!('comments' in view.tasks[0]));
    assert.ok(!('inviteCode' in view));
    assert.ok(!('invisibleContributions' in view));
    assert.ok(!('email' in view.members[0]));
    assert.equal((await request(viewPath, 'admin')).canDiscussTasks, false);
    await request(viewPath + '/notes', 'teacher', { content: 'No project discussion' }, 'POST', 404);
    await request(commentsPath, 'admin', { text: 'Cannot post' }, 'POST', 403);
    await request(viewPath, 'other-teacher', undefined, 'GET', 403);
    await request(viewPath, 'other-class', undefined, 'GET', 403);
    await request(viewPath, null, undefined, 'GET', 401);
    await request(classroomProject(classB.id, group.id), 'teacher', undefined, 'GET', 403);
    await request(classroomProject(classA.id, independent.id), 'teacher', undefined, 'GET', 403);
    await request(commentsPath, 'other-teacher', undefined, 'GET', 403);
    await request(commentsPath, 'other-teacher', { text: 'Cannot post' }, 'POST', 403);
    await request(commentsPath, 'teacher', { text: '   ' }, 'POST', 400);
    const { task: personalTask } = await request(`/projects/${independent.id}/tasks`, 'leader', { title: 'Personal' });
    await request(`/tasks/${personalTask.id}/comments`, 'teacher', undefined, 'GET', 403);
    await request(`/tasks/${personalTask.id}/comments`, 'teacher', { text: 'Cannot post' }, 'POST', 403);
    await request(commentsPath, 'student', { text: 'Our draft', attachment: { name: 'draft.txt', data: 'attachment payload' } });
    const { comment } = await request(commentsPath, 'teacher', { text: '  Share your findings next week.  ' });
    assert.equal(comment.authorName, 'teacher');
    assert.equal(comment.authorRole, 'teacher');
    assert.equal(comment.text, 'Share your findings next week.');
    const studentView = (await request(`/projects/${group.id}`, 'student')).project;
    assert.deepEqual(studentView.tasks.find(item => item.id === task.id).comments.at(-1), comment);
    const discussion = await request(commentsPath, 'teacher');
    assert.equal(discussion.comments[0].attachmentName, 'draft.txt');
    assert.ok(!JSON.stringify(discussion).includes('attachment payload'));
    assert.equal(discussion.comments[1].text, comment.text);
    const workspacePath = viewPath + '/workspace';
    const teacherWorkspace = await request(workspacePath, 'teacher');
    assert.equal(teacherWorkspace.canComment, true);
    assert.equal(teacherWorkspace.project.tasks.find(item => item.id === task.id).comments.at(-1).id, comment.id);
    assert.equal(teacherWorkspace.project.members[0].email, undefined);
    assert.equal(teacherWorkspace.project.inviteCode, undefined);
    await request(workspacePath, 'other-teacher', undefined, 'GET', 403);
    const { notifications } = await request('/notifications', 'student');
    assert.ok(notifications.some(item => item.taskId === task.id && item.senderId === 'teacher'));
    await request(commentsPath + '/' + discussion.comments[0].id, 'teacher', undefined, 'DELETE', 403);
    await request(commentsPath + '/' + comment.id, 'teacher', undefined, 'DELETE', 200);
    await request(viewPath, 'teacher', { title: 'Cannot edit' }, 'PUT', 405);
    await request(`/projects/${group.id}`, 'teacher', { title: 'Cannot edit' }, 'PUT', 403);
    await request(`/tasks/${task.id}`, 'teacher', { title: 'Cannot edit' }, 'PUT', 403);
    assert.equal((await request(viewPath, 'teacher')).title, group.title);
    await observe(classA.id, 'other-teacher', 403);
    await assign(classA.id, 'teacher', 'admin', 'DELETE');
    await request(workspacePath, 'teacher', undefined, 'GET', 403);
    await request(viewPath, 'teacher', undefined, 'GET', 403);
    await request(commentsPath, 'teacher', undefined, 'GET', 403);
    await request(commentsPath, 'teacher', { text: 'Assignment revoked' }, 'POST', 403);
    await observe(classA.id, 'teacher', 403);
    await enroll(classA.id, 'teacher', 'student', 403);
    await removeStudent(classA.id, 'teacher', 'student', 403);
  });

  await t.test('sorts class names by locale and allows only the owning school admin to delete empty classes', async () => {
    const create = name => request('/schools/sample-school/classes', 'admin', { name });
    const classes = await Promise.all(['資二三', '國二三', '資二一', '國二二', '資二二', '國二一'].map(create));
    const createdIds = new Set(classes.map(item => item.id));
    const [school] = (await request('/schools', 'admin')).schools;
    assert.deepEqual(school.classes.filter(item => createdIds.has(item.id)).map(item => item.name),
      ['國二一', '國二二', '國二三', '資二一', '資二二', '資二三']);
    const emptyClass = classes[0].id;
    const remove = (classId, user, expected = 200) =>
      request(`/school-classes/${classId}`, user, undefined, 'DELETE', expected);
    await assign(emptyClass, 'teacher');
    await enroll(emptyClass, 'teacher', 'student');
    await remove(emptyClass, 'teacher', 403);
    await remove(emptyClass, 'student', 403);
    await remove(emptyClass, 'other-admin', 403);
    await remove(classA.id, 'admin', 409);
    await remove(emptyClass, 'admin');
    assert.ok(!(await request('/schools', 'admin')).schools[0].classes.some(item => item.id === emptyClass));
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM school_class_members WHERE class_id = ?').get(emptyClass)).count, 0);
    assert.ok(await db.prepare('SELECT 1 FROM projects WHERE class_id = ?').get(classA.id));
  });
});
