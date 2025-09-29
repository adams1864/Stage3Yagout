// Example consumer for the full SDK
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const { encryptAes256CbcBase64, generateSha256Hex } = require('./yagout/crypto');
const buildPaymentLinkPayload = require('./yagout/buildPaymentLinkPayload');

async function run() {
  const merchantKeyBase64 = process.env.MERCHANT_KEY_BASE64 || 'REPLACE_ME_BASE64';
  const meId = process.env.ME_ID || 'REPLACE_ME_ID';

  const payload = buildPaymentLinkPayload({
    amount: '100.00',
    order_number: 'ORDER12345',
    mobile_number: '0712345678',
  });

  const encrypted = encryptAes256CbcBase64(Buffer.from(merchantKeyBase64, 'base64'), JSON.stringify(payload));

  const wrapper = { request: encrypted };

  console.log('Plain payload:', payload);
  console.log('Encrypted (base64):', encrypted);

  // Example POST to gateway
  try {
    const res = await axios.post('https://example-gateway.test/endpoint', wrapper, {
      headers: { me_id: meId }
    });
    console.log('Gateway response status:', res.status);
  } catch (err) {
    console.error('POST failed (expected in example):', err.message);
  }
}

if (require.main === module) run();

module.exports = run;
