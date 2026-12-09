const [schoolId, name, adminEmail] = process.argv.slice(2);

async function main() {
  if (!schoolId || !name || !adminEmail || process.argv.length !== 5) {
    throw new Error('用法：node server/provision-school.js <school-id> "<學校名稱>" <管理老師信箱>');
  }

  const { db, initSchema } = require('./db');
  const { provisionSchool } = require('./schools');
  try {
    await initSchema();
    const invite = await provisionSchool(schoolId, name, adminEmail);
    process.stdout.write(JSON.stringify({ schoolId, ...invite }, null, 2) + '\n');
  } finally {
    db.client.close();
  }
}

main().catch(error => {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
});
