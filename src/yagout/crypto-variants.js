const crypto = require('crypto');

const IV = Buffer.from('0123456789abcdef', 'utf8');

function encryptAes256CbcBase64(plain, base64Key) {
  const key = Buffer.from(base64Key, 'base64');
  const cipher = crypto.createCipheriv('aes-256-cbc', key, IV);
  cipher.setAutoPadding(true);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return enc.toString('base64');
}

function computeHashVariants(plain, encrypted, base64Key) {
  const key = Buffer.from(base64Key, 'base64');

  const variants = {};

  variants.HMAC_OVER_ENCRYPTED = crypto
    .createHmac('sha256', key)
    .update(encrypted, 'utf8')
    .digest('base64');

  variants.HMAC_OVER_PLAIN = crypto
    .createHmac('sha256', key)
    .update(plain, 'utf8')
    .digest('base64');

  variants.SHA256_PLAIN_PLUS_KEY = crypto
    .createHash('sha256')
    .update(plain + key.toString('utf8'), 'utf8')
    .digest('base64');

  variants.SHA256_ENCRYPTED_PLUS_KEY = crypto
    .createHash('sha256')
    .update(encrypted + key.toString('utf8'), 'utf8')
    .digest('base64');

  return variants;
}

module.exports = { encryptAes256CbcBase64, computeHashVariants };
