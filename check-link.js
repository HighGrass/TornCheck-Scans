// Uso: node check-link.js <O_TEU_DISCORD_ID>
// Usa o mesmo .env do bot de scan e mostra exatamente o que ele lê na base de dados do bot principal.
require('dotenv').config();
const { MongoClient } = require('mongodb');
(async () => {
  const id = process.argv[2];
  if (!id) return console.log('Falta o Discord ID: node check-link.js 123456789012345678');
  const dbName = process.env.MAIN_MONGODB_DB || process.env.MONGODB_DB || 'torn_market';
  const c = new MongoClient(process.env.MAIN_MONGODB_URI || process.env.MONGODB_URI);
  await c.connect();
  console.log('Base de dados:', dbName);
  const dbs = await c.db().admin().listDatabases().then((r) => r.databases.map((d) => d.name)).catch((e) => ['(sem permissão para listar: ' + e.message + ')']);
  console.log('Bases visíveis:', dbs.join(', '));
  const col = c.db(dbName).collection('balance_profiles');
  console.log('Documentos em balance_profiles:', await col.estimatedDocumentCount().catch((e) => 'ERRO ' + e.message));
  const p = await col.findOne({ _id: id }).catch((e) => ({ erro: e.message }));
  console.log('Perfil encontrado:', p ? JSON.stringify(p) : 'NÃO');
  const alt = await col.findOne({ discordId: id }).catch(() => null);
  if (!p && alt) console.log('Mas existe com discordId=', id, '→ _id =', JSON.stringify(alt._id), 'tornId =', JSON.stringify(alt.tornId));
  await c.close();
})().catch((e) => console.error('ERRO:', e.message));
