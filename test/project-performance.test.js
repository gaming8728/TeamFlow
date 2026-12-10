const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { createServer } = require('node:http');
const { once } = require('node:events');

test('schema upgrades and project hot paths', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'teamflow-project-test-'));
  process.env.TURSO_DATABASE_URL = pathToFileURL(join(directory, 'test.db')).href;
  process.env.TURSO_AUTH_TOKEN = 'local-test';
  const modulePath = require.resolve('../server/db');
  const connections = [];
  function newInstance() {
    delete require.cache[modulePath];
    const instance = require(modulePath);
    connections.push(instance.db.client);
    return instance;
  }
  t.after(async () => {
    for (const client of connections) client.close();
    await rm(directory, { recursive: true, force: true });
  });
  const first = newInstance();
  const second = newInstance();
  await Promise.all([first.initSchema(), second.initSchema()]);
  assert.equal((await second.db.prepare('SELECT COUNT(*) AS n FROM users').get()).n, 3);
  process.env.TURSO_DATABASE_URL = 'file::memory:';

  await t.test('failed upgrade rolls back and the same instance can retry', async () => {
    const legacy = newInstance();
    const { db } = legacy;
    await db.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, google_sub TEXT, password_hash TEXT);
      INSERT INTO users VALUES ('a', 'duplicate', ''), ('b', 'duplicate', '');
    `);
    await assert.rejects(legacy.initSchema(), /unique/i);
    assert.ok(!(await db.prepare("SELECT name FROM pragma_table_info('users') WHERE name = 'password_enabled'").get()));
    await db.exec('UPDATE users SET google_sub = NULL');
    await legacy.initSchema();
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM users WHERE password_enabled = 1').get()).n, 2);
  });

  const apiInstance = newInstance();
  await apiInstance.initSchema();
  const apiDb = apiInstance.db;
  const server = createServer(require('../server'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const leader = 'user_lin_001', member = 'user_chang_002', other = 'user_chen_003';
  const project = 'proj_campus_demo';
  await apiDb.prepare("INSERT INTO users (id,name,email,password_hash,created_at) VALUES ('empty','empty','empty@example.test','','now')").run();
  for (const id of [leader, member, 'empty']) {
    await apiDb.prepare("INSERT INTO sessions VALUES (?, ?, 'now', '2099-01-01')").run(id, id);
  }
  async function request(path, user, body, method = body ? 'POST' : 'GET') {
    return fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method,
      headers: { authorization: 'Bearer ' + user, 'content-type': 'application/json' },
      body: body && JSON.stringify(body)
    });
  }
  await t.test('project list and detail enforce membership and omit retired fields', async () => {
    assert.deepEqual((await (await request('/projects', 'empty')).json()).projects, []);
    assert.equal((await request('/projects/' + project, 'empty')).status, 403);
    const [summary] = (await (await request('/projects', member)).json()).projects;
    assert.equal(summary.taskCount, 1);
    assert.deepEqual(summary.tasks, []);
    for (const id of [leader, member]) {
      await apiDb.prepare('INSERT INTO invisible_contributions (id, project_id, user_id, hours, category, date) VALUES (?, ?, ?, 1, ?, ?)').run(id, project, id, 'test', '2026-01-01');
    }
    const detail = (await (await request('/projects/' + project, member)).json()).project;
    assert.equal(detail.tasks.length, summary.taskCount);
    for (const field of ['invisibleContributions', 'collaborationNotes', 'aiLogs', 'aiRecommendationLogs']) {
      assert.ok(!(field in detail));
    }
    for (const retiredPath of [`/projects/${project}/notes`, `/projects/${project}/ai-logs`,
      '/ai/generate-checklist', '/ai/generate-keywords']) {
      assert.equal((await request(retiredPath, member, {})).status, 404);
    }
  });

  const comments = '/tasks/task_001/comments';
  await t.test('simultaneous comments append once with deduplicated notifications', async () => {
    const results = await Promise.all([
      request(comments, member, { text: '@lin hi', mentions: [leader, other, member] }),
      request(comments, leader, { text: 'attached', attachment: { name: 'notes', data: 'x'.repeat(1024) } })
    ]);
    assert.deepEqual(results.map(res => res.status), [201, 201]);
    const row = await apiDb.prepare('SELECT comments_json, activities_json FROM tasks WHERE id = ?').get('task_001');
    const saved = JSON.parse(row.comments_json);
    assert.equal(saved.length, 3);
    assert.equal(saved.find(c => c.text === 'attached').attachment.data.length, 1024);
    assert.equal(JSON.parse(row.activities_json).length, 2);
    const recipients = await apiDb.prepare('SELECT user_id FROM notifications ORDER BY user_id').all();
    assert.deepEqual(recipients.map(r => r.user_id), [other, leader].sort());
  });

  await t.test('editing hours preserves attachments and activity history', async () => {
    const history = apiDb.prepare("SELECT comments_json, activities_json FROM tasks WHERE id = 'task_001'");
    const before = await history.get();
    assert.equal((await request('/tasks/task_001', leader, { actualHours: 2 }, 'PUT')).status, 200);
    assert.deepEqual(await history.get(), before);
    assert.equal((await request('/tasks/task_001', leader, { activityLog: { action: 'custom activity' } }, 'PUT')).status, 200);
    const after = await history.get();
    assert.equal(after.comments_json, before.comments_json);
    assert.equal(JSON.parse(after.activities_json).at(-1).action, 'custom activity');
  });

  await t.test('task steps stay separate from progress and reject stale checklist writes', async () => {
    const path = '/tasks/task_001';
    const projectPath = `/projects/${project}`;
    const load = async () => (await (await request(projectPath, member)).json()).project.tasks.find(task => task.id === 'task_001');
    const original = await load();
    assert.ok(original.checklist.every(step => typeof step.done === 'boolean'));
    const checklist = [{ id: 'collect', text: '整理參考資料', done: false }];
    const save = (user, list, expectedChecklist) => request(path, user, { checklist: list, expectedChecklist }, 'PUT');
    try {
      assert.equal((await save('empty', checklist, original.checklist)).status, 403);
      assert.equal((await save(member, checklist, original.checklist)).status, 200);
      const completed = [{ ...checklist[0], done: true }];
      const responses = await Promise.all([save(member, completed, checklist), save(leader, completed, checklist)]);
      assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
      const task = await load();
      assert.deepEqual(task.checklist, completed);
      assert.equal(task.progress, original.progress);
      assert.equal((await save(member, Array.from({ length: 4 }, (_, id) => ({ ...checklist[0], id: String(id) })), completed)).status, 400);
    } finally {
      await apiDb.prepare('UPDATE tasks SET checklist_json = ? WHERE id = ?').run(JSON.stringify(original.checklist), original.id);
    }
  });

  await t.test('legacy and new work records can be adjusted individually without losing concurrent changes', async worklogTest => {
    const taskId = 'worklog-test';
    const path = `/tasks/${taskId}/worklogs`;
    const date = '2026-12-01T00:00:00.000Z';
    const legacy = [
      { id: 'old-add', type: 'worklog', actorId: leader, actorName: '組長', details: '增加 2 小時：找資料', date },
      { id: 'old-deduct', type: 'worklog', actorId: leader, actorName: '組長', details: '扣減 1 小時', date }
    ];
    await apiDb.prepare(`INSERT INTO tasks (id, project_id, title, actual_hours, activities_json, created_at, updated_at)
      VALUES (?, ?, '工時測試', 3.75, ?, ?, ?)`).run(taskId, project, JSON.stringify(legacy), date, date);
    worklogTest.after(() => apiDb.prepare('DELETE FROM tasks WHERE id = ?').run(taskId));
    const load = async () => (await (await request(`/projects/${project}`, leader)).json()).project.tasks.find(task => task.id === taskId);
    const edit = (id, user, hours, expectedUpdatedAt) => request(`${path}/${id}`, user, { hours, note: '修正', expectedUpdatedAt }, 'PUT');
    const remove = (id, user, expectedUpdatedAt) => request(`${path}/${id}`, user, { expectedUpdatedAt }, 'DELETE');

    assert.deepEqual((await load()).worklogs.map(record => record.hours), [2.75, 2, -1]);
    assert.equal((await request(path, 'empty', { hours: 1, note: '' })).status, 404);
    assert.equal((await edit('old-add', member, 1, date)).status, 403);
    const added = await request(path, member, { minutes: 75, note: '整理' });
    assert.equal(added.status, 201);
    const { task } = await added.json();
    const entry = task.worklogs.at(-1);
    assert.equal(task.actualHours, 5);
    assert.equal(entry.note, '整理');

    const colliding = await Promise.all([
      edit(entry.id, member, 2.5, entry.date),
      edit(entry.id, leader, 2.5, entry.date)
    ]);
    assert.deepEqual(colliding.map(response => response.status).sort(), [200, 409]);
    assert.equal((await edit('old-add', leader, 1.5, date)).status, 200);
    assert.equal((await request(path, leader, { hours: -10, note: '' })).status, 400);
    assert.equal((await request(`/tasks/${taskId}`, leader, { actualHours: 99 }, 'PUT')).status, 409);
    const saved = await load();
    assert.equal(saved.actualHours, 5.75);
    assert.deepEqual(saved.worklogs.map(record => record.hours), [2.75, 1.5, -1, 2.5]);
    assert.deepEqual(saved.activities, legacy);

    assert.equal((await remove('old-add', member, date)).status, 403);
    assert.equal((await remove('old-add', leader, date)).status, 409);
    assert.equal((await request(path, leader, { minutes: 0.5, note: '' })).status, 400);
    const minute = await request(path, member, { minutes: 1, note: '補一分鐘' });
    assert.equal(minute.status, 201);
    const { task: withMinute } = await minute.json();
    assert.equal(withMinute.actualHours, 346 / 60);

    for (const record of withMinute.worklogs.filter(item => item.hours > 0)) {
      assert.equal((await remove(record.id, leader, record.updatedAt ?? record.date ?? null)).status, 200);
    }
    const withDeduction = await load();
    assert.equal(withDeduction.actualHours, 0);
    assert.deepEqual(withDeduction.worklogs.map(record => record.hours), [-1]);
    assert.equal((await remove('old-deduct', leader, date)).status, 200);
    assert.deepEqual((await load()).worklogs, []);
  });

  await t.test('activity deduplication retains insertion order and checks both sides of the time window', async () => {
    const activities = [
      { id: 'first', actorId: leader, action: 'edit', date: 6000 },
      { id: 'earlier', actorId: leader, action: 'edit', date: 3001 },
      { id: 'later', actorId: leader, action: 'edit', date: 8999 },
      { id: 'boundary', actorId: leader, action: 'edit', date: 3000 },
      { id: 'first', actorId: member, action: 'review', date: 'invalid' },
      { id: 'earlier', actorId: member, action: 'edit', date: 6000 },
      { id: 'invalid-date', actorId: leader, action: 'edit', date: 'invalid' },
    ];
    assert.equal((await request('/tasks/task_001', leader, { activities }, 'PUT')).status, 200);
    const { activities_json } = await apiDb.prepare("SELECT activities_json FROM tasks WHERE id = 'task_001'").get();
    assert.deepEqual(JSON.parse(activities_json), [activities[0], activities[3], activities[5], activities[6]]);
  });

  await t.test('repeat mark-all-read does not bump the notification revision', async () => {
    await request('/notifications/read-all', leader, {}, 'PUT');
    const before = await (await request('/sync/status', leader)).json();
    await request('/notifications/read-all', leader, {}, 'PUT');
    assert.deepEqual(await (await request('/sync/status', leader)).json(), before);
  });

  await t.test('members manage phases and tasks while only the leader can reassign someone else', async () => {
    const phasesPath = '/projects/' + project + '/phases';
    const tasksPath = '/projects/' + project + '/tasks';
    const suggestions = { phases: [{ title: ' Edited AI section ', goal: 'Edited goal', order: 10 }] };
    assert.equal((await request(phasesPath, 'empty', suggestions)).status, 403);
    const batch = await request(phasesPath, member, suggestions);
    assert.equal(batch.status, 200);
    const { phases: [phase] } = await batch.json();
    assert.equal(phase.title, 'Edited AI section');
    const phasePath = '/phases/' + phase.id;
    assert.equal((await request(phasePath, 'empty', { title: 'Outside the project' }, 'PUT')).status, 403);
    const updated = await request(phasePath, member, { title: 'Shared section', goal: 'Shared goal', order: 11 }, 'PUT');
    assert.equal(updated.status, 200);
    assert.deepEqual((await updated.json()).phase, { ...phase, title: 'Shared section', goal: 'Shared goal', order: 11 });

    assert.equal((await request(tasksPath, member, { title: 'Direct assignment', assigneeId: leader })).status, 403);
    assert.equal((await request(tasksPath + '/batch', member, {
      tasks: [{ title: 'Unassigned' }, { title: 'Direct assignment', assigneeId: leader }]
    })).status, 403);
    const created = await request(tasksPath, member, { title: 'Shared work', phaseId: phase.id });
    assert.equal(created.status, 201);
    const { task } = await created.json();
    const taskPath = '/tasks/' + task.id;
    assert.equal((await request(taskPath, member, { assigneeId: member, status: 'todo' }, 'PUT')).status, 200);
    assert.equal((await request(taskPath, member, { status: 'backlog' }, 'PUT')).status, 200);
    assert.equal((await request(taskPath, leader, { assigneeId: leader, status: 'todo' }, 'PUT')).status, 200);
    assert.equal((await request(taskPath, member, { title: 'Edited by teammate', status: 'inprogress', phaseId: null }, 'PUT')).status, 200);
    assert.equal((await request(taskPath, member, { assigneeId: member }, 'PUT')).status, 403);
    assert.equal((await request(taskPath, member, { status: 'backlog' }, 'PUT')).status, 403);
    assert.equal((await request(taskPath, member, { collaboratorId: member }, 'PUT')).status, 403);
    assert.equal((await request(taskPath, 'empty', { title: 'Outside the project' }, 'PUT')).status, 403);
    const saved = await apiDb.prepare('SELECT title, assignee_id, status, phase_id FROM tasks WHERE id = ?').get(task.id);
    assert.deepEqual({ ...saved }, { title: 'Edited by teammate', assignee_id: leader, status: 'inprogress', phase_id: null });
    assert.equal((await request(taskPath, leader, { assigneeId: member }, 'PUT')).status, 200);
    assert.equal((await apiDb.prepare('SELECT assignee_id FROM tasks WHERE id = ?').get(task.id)).assignee_id, member);
    assert.equal((await request(taskPath, member, undefined, 'DELETE')).status, 200);
    assert.equal((await request(phasePath, member, undefined, 'DELETE')).status, 200);
  });

  await t.test('notification failure rolls back the comment and activity', async () => {
    const history = apiDb.prepare("SELECT comments_json, activities_json FROM tasks WHERE id = 'task_001'");
    const before = await history.get();
    await apiDb.exec("CREATE TRIGGER fail_notification BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT, 'test failure'); END;");
    assert.equal((await request(comments, member, { text: 'rollback' })).status, 500);
    assert.deepEqual(await history.get(), before);
  });
  await t.test('concurrent claims resolve to one owner for both boards', async () => {
    await apiDb.prepare(`INSERT INTO tasks (id, project_id, title, status, created_at, updated_at)
      VALUES ('race', ?, '待接手', 'backlog', 'now', 'now')`).run(project);
    const endpoint = '/tasks/race/claim';
    assert.equal((await request(endpoint, 'empty', { status: 'todo' })).status, 404);
    const before = (await (await request('/sync/status', member)).json()).projects[0];
    const users = [member, leader];
    const responses = await Promise.all(users.map((user, i) => request(endpoint, user, { status: i ? 'todo' : 'inprogress' })));
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
    const owner = users[responses.findIndex(r => r.status === 200)];
    const [first, second] = await Promise.all(responses.map(r => r.json()));
    assert.deepEqual(first.task, second.task);
    assert.equal(first.task.assigneeId, owner);
    assert.equal((await request(endpoint, leader, { status: 'todo' })).status, 409);
    const after = (await (await request('/sync/status', member)).json()).projects[0];
    assert.equal(after.detail, before.detail + 1);
    for (const user of users) {
      const board = (await (await request('/projects/' + project, user)).json()).project;
      assert.equal(board.tasks.find(task => task.id === 'race').assigneeId, owner);
    }
  });

  await t.test('sync status scopes revisions to memberships and visible changes', async () => {
    const status = async user => (await request('/sync/status', user)).json();
    assert.equal((await request('/sync/status', 'invalid')).status, 401);
    assert.deepEqual((await status('empty')).projects, []);
    const before = await status(member);
    assert.deepEqual(await status(member), before);
    await apiDb.prepare("UPDATE tasks SET title = 'Revised' WHERE id = 'task_001'").run();
    const edited = await status(member);
    assert.equal(edited.projects[0].summary, before.projects[0].summary);
    assert.ok(edited.projects[0].detail > before.projects[0].detail);
    await apiDb.prepare('UPDATE invisible_contributions SET hours = 2 WHERE user_id = ?').run(leader);
    assert.deepEqual(await status(member), edited);
    assert.ok((await status(leader)).projects[0].personal > edited.projects[0].personal);
    await apiDb.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(leader);
    assert.deepEqual(await status(member), edited);
    assert.ok((await status(leader)).notifications > 1);
    await apiDb.prepare("DELETE FROM tasks WHERE id = 'task_001'").run();
    assert.ok((await status(member)).projects[0].summary > edited.projects[0].summary);
    await apiDb.prepare('DELETE FROM project_members WHERE user_id = ?').run(member);
    assert.deepEqual((await status(member)).projects, []);
  });

  await t.test('login activity summary exposes fresh counts without a session or duplicate members', async () => {
    const url = 'http://127.0.0.1:' + server.address().port + '/api/public/activity-summary';
    const initial = await fetch(url);
    assert.equal(initial.status, 200);
    assert.equal(initial.headers.get('cache-control'), 'public, max-age=0, s-maxage=60');
    assert.deepEqual(await initial.json(), { totalTasks: 1, completedTasks: 0, memberCount: 2 });

    const created = await request('/projects', leader, { title: '統計驗證專案' });
    assert.equal(created.status, 201);
    const { project: secondProject } = await created.json();
    await apiDb.prepare(`
      INSERT INTO tasks (id, project_id, title, status, created_at, updated_at)
      VALUES ('activity-summary-done', ?, '已完成驗證任務', 'done', 'now', 'now')
    `).run(secondProject.id);

    const updated = await fetch(url);
    assert.equal(updated.status, 200);
    assert.deepEqual(await updated.json(), { totalTasks: 2, completedTasks: 1, memberCount: 2 });
  });

  await t.test('members can leave a project and unfinished work can be reassigned', async () => {
    const created = await request('/projects', leader, { title: '退出驗證專案' });
    assert.equal(created.status, 201);
    const { project: leavingProject } = await created.json();
    const { id, inviteCode } = leavingProject;
    const path = '/projects/' + id;
    const leave = user => request(path + '/membership', user, undefined, 'DELETE');
    const joinProject = () => request('/projects/join', member, { inviteCode });
    assert.equal((await joinProject()).status, 200);

    const insertTask = apiDb.prepare(`
      INSERT INTO tasks (id, project_id, title, status, assignee_id, collaborator_id, progress, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'now', 'now')
    `);
    await insertTask.run('leaving-owned', id, '待審核', 'review', member, leader, 80);
    await insertTask.run('leaving-collaborating', id, '協作中', 'inprogress', leader, member, 40);
    await insertTask.run('leaving-completed', id, '已完成', 'done', member, leader, 100);

    assert.equal((await leave('invalid')).status, 401);
    assert.equal((await leave(leader)).status, 403);
    assert.equal((await leave(member)).status, 200);
    assert.equal((await leave(member)).status, 200);
    assert.equal((await request(path, member)).status, 403);
    assert.equal((await request('/tasks/leaving-owned/claim', member, { status: 'todo' })).status, 404);
    assert.deepEqual((await (await request('/projects', member)).json()).projects, []);
    assert.deepEqual((await (await request('/sync/status', member)).json()).projects, []);

    const { project: remainingProject } = await (await request(path, leader)).json();
    assert.deepEqual(remainingProject.members.map(person => person.id), [leader]);
    const tasks = Object.fromEntries(remainingProject.tasks.map(task => [task.id, task]));
    assert.deepEqual(
      [tasks['leaving-owned'].status, tasks['leaving-owned'].assigneeId, tasks['leaving-owned'].progress],
      ['backlog', '', 80]
    );
    assert.deepEqual(
      [tasks['leaving-collaborating'].status, tasks['leaving-collaborating'].assigneeId, tasks['leaving-collaborating'].collaboratorId],
      ['inprogress', leader, '']
    );
    assert.equal(tasks['leaving-completed'].assigneeId, member);
    assert.equal((await request('/tasks/leaving-owned/claim', leader, { status: 'todo' })).status, 200);
    assert.equal((await joinProject()).status, 200);
    assert.equal((await request(path, member)).status, 200);
  });

});
