const { randomUUID } = require('node:crypto');
const { db } = require('./db');

const teammates = `
  SELECT 1 FROM project_members own
  JOIN project_members peer ON peer.project_id = own.project_id
  WHERE own.project_id = ? AND own.user_id = ? AND peer.user_id = ? AND own.user_id <> peer.user_id
`;

function toMessage(row) {
  return { id: row.id, senderId: row.sender_id, text: row.body, createdAt: row.created_at };
}

async function listContacts(userId) {
  return db.prepare(`
    SELECT p.id AS projectId, p.title AS projectTitle, u.id AS userId, u.name,
      u.avatar, u.avatar_color AS avatarColor, substr(last.body, 1, 100) AS latestText, last.created_at AS latestAt
    FROM project_members own
    JOIN projects p ON p.id = own.project_id
    JOIN project_members peer ON peer.project_id = own.project_id
    JOIN users u ON u.id = peer.user_id
    LEFT JOIN direct_messages last ON last.id = MAX(
      COALESCE((SELECT MAX(id) FROM direct_messages
        WHERE project_id = p.id AND sender_id = own.user_id AND recipient_id = peer.user_id), 0),
      COALESCE((SELECT MAX(id) FROM direct_messages
        WHERE project_id = p.id AND sender_id = peer.user_id AND recipient_id = own.user_id), 0)
    )
    WHERE own.user_id = ? AND peer.user_id <> own.user_id
    ORDER BY last.id DESC, p.title, u.name, p.id, u.id
  `).all(userId);
}

async function listMessages(projectId, userId, peerId, before) {
  const args = [projectId, userId, peerId];
  const [membership, messages] = await db.batch([
    { sql: teammates, args },
    { sql: `
      SELECT id, sender_id, body, created_at FROM direct_messages
      WHERE project_id = ? AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))
        AND id < ? AND EXISTS (${teammates})
      ORDER BY id DESC LIMIT 51
    `, args: [...args, peerId, userId, before, ...args] }
  ], 'read');
  if (!membership.rows.length) return null;
  const page = messages.rows.slice(0, 50);
  return {
    messages: page.reverse().map(toMessage),
    nextBefore: messages.rows.length > 50 ? page[0].id : null
  };
}

async function sendMessage(projectId, sender, peerId, text) {
  const tx = await db.transaction('write');
  try {
    const createdAt = new Date().toISOString();
    const { rows: [row] } = await tx.execute({
      sql: `
        INSERT INTO direct_messages (project_id, sender_id, recipient_id, body, created_at)
        SELECT ?, ?, ?, ?, ? WHERE EXISTS (${teammates})
        RETURNING id, sender_id, body, created_at
      `,
      args: [projectId, sender.id, peerId, text, createdAt, projectId, sender.id, peerId]
    });
    if (!row) return null;

    const notification = {
      id: randomUUID(), userId: peerId, projectId, senderId: sender.id,
      senderName: sender.name, senderColor: sender.avatar_color,
      title: sender.name + ' 傳了私訊給你', content: '在訊息中心查看私訊。',
      directMessageId: row.id, isRead: false, createdAt
    };
    await tx.execute({
      sql: `
        INSERT INTO notifications (id, user_id, project_id, sender_id, sender_name, sender_color,
          title, content, direct_message_id, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `,
      args: [notification.id, peerId, projectId, sender.id, sender.name, sender.avatar_color ?? null,
        notification.title, notification.content, row.id, createdAt]
    });
    await tx.commit();
    return { message: toMessage(row), notification };
  } finally {
    tx.close();
  }
}

async function markRead(projectId, userId, peerId, through) {
  await db.prepare(`
    UPDATE notifications SET is_read = 1
    WHERE user_id = ? AND project_id = ? AND sender_id = ? AND is_read = 0 AND direct_message_id <= ?
      AND EXISTS (${teammates})
  `).run(userId, projectId, peerId, through, projectId, userId, peerId);
}

module.exports = { listContacts, listMessages, sendMessage, markRead };
