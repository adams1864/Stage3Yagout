const { encryptAes256CbcBase64, decryptAes256CbcBase64, generateSha256Hex } = require('./yagout/crypto');
const buildPaymentLinkPayload = require('./yagout/buildPaymentLinkPayload');
const { buildMerchantPlainString } = require('./yagout/buildRequest');
const axios = require('axios');

function createClient({ merchantKeyBase64, me_id, gatewayUrl }) {
  return {
    encryptPayload(payload) {
      return encryptAes256CbcBase64(merchantKeyBase64, JSON.stringify(payload));
    },
    decryptPayload(b64) {
      const plain = decryptAes256CbcBase64(merchantKeyBase64, b64);
      try { return JSON.parse(plain); } catch (e) { return plain; }
    },
    async postEncrypted(wrapperKey, payload) {
      const encrypted = this.encryptPayload(payload);
      const body = { [wrapperKey || 'request']: encrypted };
      return axios.post(gatewayUrl, body, { headers: { me_id } });
    }
  };
}

module.exports = { createClient, buildPaymentLinkPayload, buildMerchantPlainString, generateSha256Hex };
// Full SDK export: includes helpers and a minimal demo server wiring for local testing
const { encryptAes256CbcBase64, decryptAes256CbcBase64 } = require('./yagout/crypto');
const { buildPaymentLinkPayload } = require('./yagout/buildPaymentLinkPayload');
const { buildApiPlainObject } = require('./yagout/buildApiRequest');
const { buildMerchantPlainString } = require('./yagout/buildRequest');
const axios = require('axios');

function createClient({ endpointUrl, meId, merchantKeyBase64, wrapperKey = 'request', timeout = 15000 }) {
  if (!endpointUrl || !meId || !merchantKeyBase64) throw new Error('endpointUrl, meId and merchantKeyBase64 are required');
  const http = axios.create({ baseURL: endpointUrl, timeout });

  async function postEncrypted(payloadPlain) {
    const encrypted = encryptAes256CbcBase64(payloadPlain, merchantKeyBase64);
    const body = { [wrapperKey]: encrypted };
    const res = await http.post('', body, { headers: { 'Content-Type': 'application/json', me_id: meId } });
    return res.data;
  }

  return {
    encrypt: (p) => encryptAes256CbcBase64(p, merchantKeyBase64),
    decrypt: (cipher) => decryptAes256CbcBase64(cipher, merchantKeyBase64),
    postEncrypted,
    createStaticPayload: (overrides = {}) => buildPaymentLinkPayload({ ...overrides, me_id: meId }),
    buildApiPlainObject,
    buildMerchantPlainString
  };
}

module.exports = { createClient };
