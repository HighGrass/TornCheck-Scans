// AES-256-GCM for the stored Torn API keys. Format: v1.<iv>.<tag>.<data> (base64url)
const crypto = require('crypto');

function secret() {
  const hex = (process.env.ENCRYPTION_KEY || '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error('ENCRYPTION_KEY must be 64 hex characters');
  return Buffer.from(hex, 'hex');
}
const encrypt = (text) => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secret(), iv);
  const data = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), data].map((x, i) => (i ? x.toString('base64url') : x)).join('.');
};
function decrypt(blob) {
  const [v, iv, tag, data] = String(blob).split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('bad_blob');
  const d = crypto.createDecipheriv('aes-256-gcm', secret(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}
module.exports = { encrypt, decrypt, check: secret };
