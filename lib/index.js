const crypto = require('crypto');
const axios = require('axios');

function encryptAes256CbcBase64(plainJson, base64Key) {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) throw new Error('MERCHANT_KEY_BASE64 must decode to 32 bytes');
  const iv = Buffer.alloc(16, 0); // match server's zero-IV behaviour
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const encrypted = Buffer.concat([cipher.update(typeof plainJson === 'string' ? plainJson : JSON.stringify(plainJson), 'utf8'), cipher.final()]);
  return encrypted.toString('base64');
}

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
    postEncrypted,
    createStaticPayload: (overrides = {}) => {
      return Object.assign({
        ag_id: '',
        ag_code: '',
        ag_name: '',
        req_user_id: 'yagou381',
        me_code: meId,
        me_name: '',
        qr_code_id: '',
        brandName: 'YagoutPay',
        qr_name: '',
        status: 'ACTIVE',
        storeName: 'YP',
        store_id: '',
        token: '',
        qr_transaction_amount: '1',
        logo: '',
        store_email: '',
        mobile_no: '',
        udf: '',
        udfmerchant: '',
        file_name: '',
        from_date: '',
        to_date: '',
        file_extn: '',
        file_url: '',
        file: '',
        original_file_name: '',
        successURL: '',
        failureURL: '',
        addAll: '',
        source: '',
        order_id: ''
      }, overrides);
    }
  };
}

module.exports = { createClient };
