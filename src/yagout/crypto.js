const crypto = require('crypto');

const IV = Buffer.from('0123456789abcdef', 'utf8');

function encryptAes256CbcBase64(plain, base64Key) {
  const key = Buffer.from((base64Key || '').replace(/\s+/g, ''), 'base64');
  const cipher = crypto.createCipheriv('aes-256-cbc', key, IV);
  cipher.setAutoPadding(true);
  const enc = Buffer.concat([
    Buffer.isBuffer(plain) ? cipher.update(plain) : cipher.update(plain, 'utf8'),
    cipher.final()
  ]);
  return enc.toString('base64');
}

function decryptAes256CbcBase64(b64Cipher, base64Key) {
  const key = Buffer.from((base64Key || '').replace(/\s+/g, ''), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, IV);
  decipher.setAutoPadding(true);
  const dec = Buffer.concat([
    decipher.update(Buffer.from(b64Cipher || '', 'base64')),
    decipher.final()
  ]);
  return dec.toString('utf8');
}

function generateSha256Hex(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function generateSha256Bytes(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest();
}

module.exports = { encryptAes256CbcBase64, decryptAes256CbcBase64, generateSha256Hex, generateSha256Bytes };
