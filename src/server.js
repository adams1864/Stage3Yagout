require('dotenv').config();
const path = require('path');
const express = require('express');
const bodyParser = require('body-parser');

// Normalize/trim common env vars to avoid accidental spaces or surrounding quotes from .env
function normalizeEnvVar(key) {
  if (!process.env[key]) return;
  let v = process.env[key];
  if (typeof v !== 'string') return;
  // Trim whitespace
  v = v.trim();
  // Remove surrounding single or double quotes if present
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).trim();
  }
  process.env[key] = v;
}
// Keys we care about (add more if needed)
[
  'ME_ID', 'MERCHANT_KEY_BASE64', 'AGGREGATOR_ID', 'GATEWAY_URL', 'BASE_URL',
  'PAYMENT_LINK_URL', 'STATIC_PAYMENT_LINK_URL', 'REQUEST_WRAPPER_KEY',
  'DEFAULT_COUNTRY', 'DEFAULT_CURRENCY', 'PAYMENT_LINK_KEY_STYLE', 'PAYMENT_LINK_ORDER_ID_FIELD'
].forEach(normalizeEnvVar);

const { encryptAes256CbcBase64, decryptAes256CbcBase64, generateSha256Hex } = require('./yagout/crypto');
const { buildMerchantPlainString } = require('./yagout/buildRequest');
const { buildApiPlainObject } = require('./yagout/buildApiRequest');
const { buildPaymentLinkPayload } = require('./yagout/buildPaymentLinkPayload');
const https = require('https');
const fetch = require('node-fetch');

const app = express();
// Serve screenshots statically for docs-site
app.use('/screenshots', express.static(path.join(__dirname, '../public/screenshots')));
// Serve packaged SDK downloads (dist) if present
app.use('/dist', express.static(path.join(__dirname, '..', 'dist')));

// Convenient local download route for the packaged SDK zip
app.get('/sdk/download', (req, res) => {
  const zipName = `yagoutpay-sdk-${process.env.npm_package_version || '1.0.0'}.zip`;
  const filePath = path.join(__dirname, '..', 'dist', zipName);
  const fs = require('fs');
        const full = path.join(__dirname, '..', 'dist', `yagoutpay-sdk-full-1.0.0.zip`);
        const minimal = path.join(__dirname, '..', 'dist', `yagoutpay-sdk-1.0.0.zip`);
        if (fs.existsSync(full)) return res.download(full);
        if (fs.existsSync(minimal)) return res.download(minimal);
        return res.status(404).send('SDK not built');
});
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
// Setup view engine for EJS templates used by result pages and auto-post
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// Serve demo checkout at root
app.get('/', (req, res) => {
  return res.sendFile(path.join(__dirname, 'views', 'index.html'));
});

// Hosted browser flow: build merchant string, compute checksum and auto-post to gateway
app.post('/pay', (req, res) => {
  const { ME_ID: meId, MERCHANT_KEY_BASE64, GATEWAY_URL, BASE_URL, DEFAULT_COUNTRY = 'ETH', DEFAULT_CURRENCY = 'ETB' } = process.env;
  if (!GATEWAY_URL) return res.status(500).send('Missing GATEWAY_URL in environment');
  if (!meId || !MERCHANT_KEY_BASE64) return res.status(500).send('Missing ME_ID or MERCHANT_KEY_BASE64 in environment');

  const { order_no, amount, email_id, mobile_no } = req.body || {};
  const plain = buildMerchantPlainString({
    ag_id: process.env.AGGREGATOR_ID || '',
    me_id: meId,
    order_no: order_no || `ORD_${Date.now()}`,
    amount: amount || '0',
    country: process.env.DEFAULT_COUNTRY || DEFAULT_COUNTRY,
    currency: process.env.DEFAULT_CURRENCY || DEFAULT_CURRENCY,
    success_url: `${BASE_URL}/payment/success`,
    failure_url: `${BASE_URL}/payment/failure`,
    channel: 'WEB',
    cust_name: '',
    email_id: email_id || '',
    mobile_no: mobile_no || '',
    unique_id: '',
    is_logged_in: 'Y'
  });

  // Encrypt the merchant plain string (gateway expects AES-256-CBC base64 ciphertext)
  let encryptedRequest = '';
  try {
    encryptedRequest = encryptAes256CbcBase64(plain, MERCHANT_KEY_BASE64);
  } catch (e) {
    console.error('Encryption failed for hosted flow:', e && e.message);
    return res.status(500).send('Encryption error preparing hosted request');
  }

  // Normalize amount similar to C# NormalizeAmount: trim trailing zeros and dot
  const amountNorm = (() => {
    try {
      if (amount === undefined || amount === null) return '0';
      // parse as number and convert to invariant-like string
      const n = Number(String(amount));
      if (Number.isNaN(n)) return String(amount);
      // Use toString to avoid locale formatting
      return n.toString();
    } catch (e) { return String(amount || '0'); }
  })();

  // Compute the same SHA256 input as the C# sample: MeId~orderNo~amount~country~currency
  const country = process.env.DEFAULT_COUNTRY || 'ETH';
  const currency = process.env.DEFAULT_CURRENCY || 'ETB';
  const hashInput = `${meId}~${order_no}~${amountNorm}~${country}~${currency}`;
  const sha256Hex = generateSha256Hex(hashInput);
  let encryptedHash = '';
  try {
    encryptedHash = encryptAes256CbcBase64(sha256Hex, MERCHANT_KEY_BASE64);
  } catch (e) {
    console.error('Hash encryption failed:', e && e.message);
    return res.status(500).send('Encryption error preparing hosted request');
  }

  // Send the exact fields the C# implementation uses: me_id, merchant_request, hash
  const fields = {
    me_id: meId,
    merchant_request: encryptedRequest,
    hash: encryptedHash
  };

  try { console.log('[Hosted flow] posting to', GATEWAY_URL, 'order_no=', order_no, 'amount=', amountNorm); } catch (e) {}
  return res.render('autoPost', { action: GATEWAY_URL, fields });
});
// Helper to pick an encrypted field from a payload
// Validate MERCHANT_KEY_BASE64 decodes to 32 bytes (AES-256)
function validateMerchantKeyBase64(base64Key) {
  if (!base64Key || typeof base64Key !== 'string') {
    throw new Error('Missing MERCHANT_KEY_BASE64');
  }
  let buf;
  try {
    buf = Buffer.from(base64Key, 'base64');
  } catch (e) {
    throw new Error('MERCHANT_KEY_BASE64 is not valid base64');
  }
  if (buf.length !== 32) {
    throw new Error(`MERCHANT_KEY_BASE64 must decode to 32 bytes (got ${buf.length})`);
  }
  return buf;
}

// Try to extract the first http(s) URL-like string from a nested object/string
function extractUrlFromObject(obj) {
  const urlRegexStr = 'https?:\\/\\/[\\w\\-_.~:\\/?#\\[\\]@!$&\'()*+,;=%]+';
  // Fallback simpler regex if the above fails in some engines
  const urlRe = new RegExp(urlRegexStr, 'i');
  const seen = new Set();

  function walk(x) {
    if (!x || seen.has(x)) return null;
    if (typeof x === 'string') {
      const m = x.match(urlRe);
      if (m) return m[0];
      return null;
    }
    if (typeof x !== 'object') return null;
    seen.add(x);
    if (Array.isArray(x)) {
      for (const it of x) {
        const found = walk(it);
        if (found) return found;
      }
    } else {
      for (const k of Object.keys(x)) {
        const found = walk(x[k]);
        if (found) return found;
      }
    }
    return null;
  }

  return walk(obj);
}

// Heuristic: is this a Base64-looking string (padding and allowed chars)?
function isBase64String(s) {
  if (!s || typeof s !== 'string') return false;
  const t = s.trim();
  if (t.length < 8) return false;
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(t)) return false;
  if (t.length % 4 !== 0) return false;
  return true;
}

// Build & encrypt payload, return raw objects for reuse by static/dynamic endpoints
function buildAndEncryptLinkPayload({ base, overrides, key }) {
  const raw = buildPaymentLinkPayload({ ...base, ...overrides });

  const amountFormat = (process.env.PAYMENT_LINK_AMOUNT_FORMAT || 'raw').toLowerCase();
  if (raw.amount !== undefined) {
    if (amountFormat === 'fixed2') {
      const num = Number(raw.amount);
      if (!isNaN(num)) raw.amount = num.toFixed(2);
    } else if (amountFormat === 'int') {
      const num = parseInt(raw.amount, 10);
      if (!isNaN(num)) raw.amount = String(num);
    }
  }

  const orderField = (process.env.PAYMENT_LINK_ORDER_ID_FIELD || 'order_id').toLowerCase();
  if (orderField !== 'order_id' && raw.order_id !== undefined) {
    raw[orderField] = raw.order_id;
    delete raw.order_id;
  }

  const includeAg = (process.env.PAYMENT_LINK_INCLUDE_AG_ID_IN_BODY || 'true').toLowerCase() === 'true';
  if (includeAg) {
    const agIdEnv = process.env.AGGREGATOR_ID || process.env.AG_ID;
    if (agIdEnv && !raw.ag_id) raw.ag_id = agIdEnv;
  }

  const mediaTypeFormat = (process.env.PAYMENT_LINK_MEDIA_TYPE_FORMAT || 'array').toLowerCase();
  const payload = { ...raw };
  if (mediaTypeFormat === 'string' && Array.isArray(payload.media_type)) {
    payload.media_type = payload.media_type[0] || 'API';
  } else if (mediaTypeFormat === 'array' && typeof payload.media_type === 'string') {
    payload.media_type = [payload.media_type];
  }

  const prune = (process.env.PRUNE_EMPTY_PAYMENT_LINK_FIELDS || 'true').toLowerCase() === 'true';
  if (prune) {
    const required = new Set(['req_user_id','me_id','amount','order_id','product','failure_url','success_url','country','currency']);
    for (const k of Object.keys(payload)) {
      if (payload[k] === '' && !required.has(k)) delete payload[k];
    }
  }

  const keyStyle = (process.env.PAYMENT_LINK_KEY_STYLE || 'snake').toLowerCase();
  let finalPayload = payload;
  if (keyStyle === 'camel') {
    const mapKey = (k) => {
      switch (k) {
        case 'ag_id': return 'agId';
        case 'req_user_id': return 'reqUserId';
        case 'me_id': return 'meId';
        case 'customer_email': return 'customerEmail';
        case 'mobile_no': return 'mobileNo';
        case 'expiry_date': return 'expiryDate';
        case 'media_type': return 'mediaType';
        case 'order_id': return 'orderId';
        case 'order_no': return 'orderNo';
        case 'first_name': return 'firstName';
        case 'last_name': return 'lastName';
        case 'dial_code': return 'dialCode';
        case 'failure_url': return 'failureUrl';
        case 'success_url': return 'successUrl';
        default: return k;
      }
    };
    finalPayload = {};
    for (const [k, v] of Object.entries(payload)) finalPayload[mapKey(k)] = v;
  }

  const includeMeIdInBody = (process.env.PAYMENT_LINK_INCLUDE_ME_ID_IN_BODY || 'false').toLowerCase() === 'true';
  if (includeMeIdInBody) {
    if (keyStyle === 'camel') {
      if (finalPayload.meId === undefined && (payload.me_id || payload.meId)) finalPayload.meId = payload.me_id || payload.meId;
    } else if (finalPayload.me_id === undefined && (payload.me_id || payload.meId)) {
      finalPayload.me_id = payload.me_id || payload.meId;
    }
  }

  if (includeAg && keyStyle === 'camel' && finalPayload.agId === undefined && (payload.ag_id || payload.agId)) {
    finalPayload.agId = payload.ag_id || payload.agId;
  }

  const encrypted = encryptAes256CbcBase64(JSON.stringify(finalPayload), key);
  return { payload: finalPayload, encrypted };
}
// Server API endpoint to create a direct API payment request
app.post('/api/pay', async (req, res) => {
  const {
    ME_ID: meId,
    MERCHANT_KEY_BASE64,
    AGGREGATOR_ID: agId,
    API_URL,
    BASE_URL
  } = process.env;

  if (!API_URL) return res.status(500).json({ error: 'Missing API_URL in environment (.env)' });
  if (!meId || !MERCHANT_KEY_BASE64) return res.status(500).json({ error: 'Missing ME_ID or MERCHANT_KEY_BASE64' });

  const {
    orderNo,
    amount,
    emailId,
    mobileNumber,
    routes = {}
  } = req.body || {};

  if (!orderNo || !amount) return res.status(400).json({ error: 'orderNo and amount are required' });

  const amountNormalized = Number(amount).toString();

  const plainObj = buildApiPlainObject({
    agId,
    meId,
    orderNo,
    amount: amountNormalized,
    country: 'ETH',
    currency: 'ETB',
    transactionType: 'SALE',
    sucessUrl: routes.sucessUrl || `${BASE_URL}/payment/success`,
    failureUrl: routes.failureUrl || `${BASE_URL}/payment/failure`,
    channel: 'API',
    emailId,
    mobileNumber,
    isLoggedIn: 'Y',
    ...(req.body && req.body.pg_details ? req.body.pg_details : {})
  });

  const plainJson = JSON.stringify(plainObj);
  const merchantRequest = encryptAes256CbcBase64(plainJson, MERCHANT_KEY_BASE64);
  const payload = {
    merchantId: meId,
    merchantRequest
  };

  try {
    const r = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const text = await r.text();
    let json;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }

    // Decrypt response.response if present
    let decrypted = '';
    if (json && json.response) {
      try {
        decrypted = decryptAes256CbcBase64(json.response, MERCHANT_KEY_BASE64);
      } catch (e) {
        decrypted = `Decryption error: ${e.message}`;
      }
    }
    return res.status(r.ok ? 200 : 400).json({ request: payload, response: json, decrypted });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// Validate MERCHANT_KEY_BASE64 decodes to 32 bytes (AES-256)
function validateMerchantKeyBase64(base64Key) {
  if (!base64Key || typeof base64Key !== 'string') throw new Error('Missing MERCHANT_KEY_BASE64');
  let buf;
  try {
    buf = Buffer.from(base64Key, 'base64');
  } catch (e) {
    throw new Error('MERCHANT_KEY_BASE64 is not valid base64');
  }
  if (buf.length !== 32) throw new Error(`MERCHANT_KEY_BASE64 must decode to 32 bytes (got ${buf.length})`);
  return buf;
}


// Try to extract the first https:// or http:// URL-like string from a nested object/string
function extractUrlFromObject(obj) {
  // Keep the regex simple and properly escaped for JavaScript
  // Build the regex from a string to avoid any accidental editor/encoding issues
  const urlRegexStr = "https?:\\/\\/[\\w\\-_.~:\\/?#[\\]@!$&'()*+,;=%]+";
  const urlRe = new RegExp(urlRegexStr, 'i');
  const seen = new Set();
  function walk(x) {
    if (!x || seen.has(x)) return null;
    if (typeof x === 'string') {
      const m = x.match(urlRe);
      if (m) return m[0];
      return null;
    }
    if (typeof x !== 'object') return null;
    seen.add(x);
    if (Array.isArray(x)) {
      for (const it of x) {
        const found = walk(it);
        if (found) return found;
      }
    } else {
      for (const k of Object.keys(x)) {
        const found = walk(x[k]);
        if (found) return found;
      }
    }
    return null;
  }
  return walk(obj);
}

// Heuristic: is this a Base64-looking string (padding and allowed chars)?
function isBase64String(s) {
  if (!s || typeof s !== 'string') return false;
  // Remove whitespace
  const t = s.trim();
  // Base64 chars + optional padding
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(t)) return false;
  // Length multiple of 4 is common for base64 (allow small variance)
  if (t.length < 8) return false; // too short to be meaningful
  if (t.length % 4 !== 0) return false;
  return true;
}

// Build & encrypt payload, return raw objects for reuse by static/dynamic endpoints
function buildAndEncryptLinkPayload({
  base,
  overrides,
  key
}) {
  const raw = buildPaymentLinkPayload({ ...base, ...overrides });
  // Optional: adjust amount formatting (e.g., force 2 decimals) for gateways that expect 500.00 instead of 500
  const amountFormat = (process.env.PAYMENT_LINK_AMOUNT_FORMAT || 'raw').toLowerCase();
  if (raw.amount !== undefined) {
    if (amountFormat === 'fixed2') {
      const num = Number(raw.amount);
      if (!isNaN(num)) raw.amount = num.toFixed(2); // ensures trailing .00
    } else if (amountFormat === 'int') {
      // Strip any decimals just in case
      const num = parseInt(raw.amount, 10);
      if (!isNaN(num)) raw.amount = String(num);
    }
  }
  // Optional: rename order_id field to order_no if backend expects that legacy naming
  const orderField = (process.env.PAYMENT_LINK_ORDER_ID_FIELD || 'order_id').toLowerCase();
  if (orderField !== 'order_id' && raw.order_id !== undefined) {
    raw[orderField] = raw.order_id;
    delete raw.order_id;
  }
  // Optionally include aggregator id in body (snake_case)
  const includeAg = (process.env.PAYMENT_LINK_INCLUDE_AG_ID_IN_BODY || 'true').toLowerCase() === 'true';
  if (includeAg) {
    const agIdEnv = process.env.AGGREGATOR_ID || process.env.AG_ID;
    if (agIdEnv && !raw.ag_id) raw.ag_id = agIdEnv;
  }
  // Optionally switch media_type to string if env demands (some gateways vary)
  const mediaTypeFormat = (process.env.PAYMENT_LINK_MEDIA_TYPE_FORMAT || 'array').toLowerCase();
  const payload = { ...raw };
  if (mediaTypeFormat === 'string' && Array.isArray(payload.media_type)) {
    payload.media_type = payload.media_type[0] || 'API';
  } else if (mediaTypeFormat === 'array' && typeof payload.media_type === 'string') {
    payload.media_type = [payload.media_type];
  }
  // Optionally prune empty string fields to avoid backend rejection
  const prune = (process.env.PRUNE_EMPTY_PAYMENT_LINK_FIELDS || 'true').toLowerCase() === 'true';
  if (prune) {
    const required = new Set(['req_user_id','me_id','amount','order_id','product','failure_url','success_url','country','currency']);
    for (const k of Object.keys(payload)) {
      if (payload[k] === '' && !required.has(k)) delete payload[k];
    }
  }
  // Optional key style transformation (snake -> camel) if backend expects camelCase
  const keyStyle = (process.env.PAYMENT_LINK_KEY_STYLE || 'snake').toLowerCase();
  let finalPayload = payload;
  if (keyStyle === 'camel') {
    const mapKey = (k) => {
      switch (k) {
        case 'ag_id': return 'agId';
        case 'req_user_id': return 'reqUserId';
        case 'me_id': return 'meId';
        case 'customer_email': return 'customerEmail';
        case 'mobile_no': return 'mobileNo';
        case 'expiry_date': return 'expiryDate';
        case 'media_type': return 'mediaType';
  case 'order_id': return 'orderId';
  case 'order_no': return 'orderNo';
        case 'first_name': return 'firstName';
        case 'last_name': return 'lastName';
        case 'dial_code': return 'dialCode';
        case 'failure_url': return 'failureUrl';
        case 'success_url': return 'successUrl';
        default: return k; // amount, product, country, currency
      }
    };
    finalPayload = {};
    for (const [k, v] of Object.entries(payload)) {
      finalPayload[mapKey(k)] = v;
    }
  }
  // Optionally duplicate me_id inside body if backend ignores header
  const includeMeIdInBody = (process.env.PAYMENT_LINK_INCLUDE_ME_ID_IN_BODY || 'false').toLowerCase() === 'true';
  if (includeMeIdInBody) {
    if (keyStyle === 'camel') {
      if (finalPayload.meId === undefined && (payload.me_id || payload.meId)) finalPayload.meId = payload.me_id || payload.meId;
    } else if (finalPayload.me_id === undefined && (payload.me_id || payload.meId)) {
      finalPayload.me_id = payload.me_id || payload.meId;
    }
  }
  // If aggregator included ensure camel key also present
  if (includeAg && keyStyle === 'camel' && finalPayload.agId === undefined && (payload.ag_id || payload.agId)) {
    finalPayload.agId = payload.ag_id || payload.agId;
  }
  const plainJson = JSON.stringify(payload);
  const encrypted = encryptAes256CbcBase64(JSON.stringify(finalPayload), key);
  return { payload: finalPayload, encrypted };
}

// Dynamic Payment Link endpoint
app.post('/api/payment-links', async (req, res) => {
  const {
    ME_ID: meId,
    MERCHANT_KEY_BASE64,
    PAYMENT_LINK_URL, // expected: https://uatcheckout.../paymentByLinkResponse
    BASE_URL,
    DEFAULT_COUNTRY = 'ETH',
    DEFAULT_CURRENCY = 'ETB',
    LOG_PAYMENT_LINK_PLAIN = 'false'
  } = process.env;
    const REQ_USER_ID = process.env.PAYMENT_LINK_REQ_USER_ID || 'yagou381';

  if (!PAYMENT_LINK_URL) return res.status(500).json({ error: 'Missing PAYMENT_LINK_URL in environment' });
  if (!meId || !MERCHANT_KEY_BASE64) return res.status(500).json({ error: 'Missing ME_ID or MERCHANT_KEY_BASE64' });
  try { validateMerchantKeyBase64(MERCHANT_KEY_BASE64); } catch (e) { return res.status(500).json({ error: e.message }); }

  const {
    amount,
    description = 'Dynamic Payment',
    product = description,
    currency = DEFAULT_CURRENCY,
    country = DEFAULT_COUNTRY,
    expiry_date, // optional; if not provided we set +7 days
    customer_email = '',
    mobile_no = '',
    first_name = '',
    last_name = '',
    dial_code = '+251',
    success_url = `${BASE_URL}/payment/success`,
    failure_url = `${BASE_URL}/payment/failure`,
    order_id // optional override
  } = req.body || {};

  if (!amount) return res.status(400).json({ error: 'amount is required' });
  const amountNormalized = Number(amount).toString();
  if (isNaN(Number(amountNormalized))) return res.status(400).json({ error: 'amount must be numeric' });

  // Unique order id if not supplied
  const genOrderId = order_id || `ORD_LINK_${Date.now()}`;
  // Default expiry: +7 days ISO date
  const isoTodayPlus7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const expDate = expiry_date || isoTodayPlus7;

  const base = {
    req_user_id: REQ_USER_ID,
    me_id: meId,
    amount: amountNormalized,
    customer_email,
    mobile_no,
    expiry_date: expDate,
    media_type: ['API'],
    order_id: genOrderId,
    first_name,
    last_name,
    product,
    dial_code,
    failure_url,
    success_url,
    country,
    currency
  };

  try {
    const { payload, encrypted } = buildAndEncryptLinkPayload({ base, overrides: {}, key: MERCHANT_KEY_BASE64 });
    if (LOG_PAYMENT_LINK_PLAIN.toLowerCase() === 'true') {
      console.log('[PaymentLink Dynamic Plain]', payload);
    }
    const tryAlternate = (process.env.TRY_ALTERNATE_WRAPPERS || '').toLowerCase() === 'true';
    const tryPayloads = (process.env.TRY_ALTERNATE_PAYLOADS || '').toLowerCase() === 'true';
    const wrapperCandidates = tryAlternate ? [process.env.REQUEST_WRAPPER_KEY || 'request', 'merchant_request', 'merchantRequest'] : [process.env.REQUEST_WRAPPER_KEY || 'request'];
    const attempts = [];
    let upstream;
    if (!tryPayloads) {
      for (const w of wrapperCandidates) {
  const attempt = await postEncryptedJson(PAYMENT_LINK_URL, encrypted, meId, w);
  const isErrorMsg = attempt.json && typeof attempt.json.userMessage === 'string' && /invalid|error|no_content/i.test(attempt.json.userMessage);
  const accepted = attempt.ok && !isErrorMsg;
  attempts.push({ wrapper: w, ok: attempt.ok, status: attempt.status, json: attempt.json, accepted });
  if (accepted) { upstream = attempt; break; }
  if (!upstream) upstream = attempt; // keep last attempt
      }
    } else {
      // Auto-probe a small matrix of payload transforms
      const keyStyles = ['snake','camel'];
      const mediaFormats = ['string','array'];
      const includeAgOptions = ['true','false'];
      const includeMeOptions = ['true','false'];
      const orderFields = ['order_id','order_no'];
      // Save original envs to restore
      const orig = {};
      for (const k of ['PAYMENT_LINK_KEY_STYLE','PAYMENT_LINK_MEDIA_TYPE_FORMAT','PAYMENT_LINK_INCLUDE_AG_ID_IN_BODY','PAYMENT_LINK_INCLUDE_ME_ID_IN_BODY','PAYMENT_LINK_ORDER_ID_FIELD']) orig[k] = process.env[k];
      try {
        outer:
        for (const ks of keyStyles) {
          for (const mf of mediaFormats) {
            for (const ag of includeAgOptions) {
              for (const me of includeMeOptions) {
                for (const ofld of orderFields) {
                  // set envs for this variant
                  process.env.PAYMENT_LINK_KEY_STYLE = ks;
                  process.env.PAYMENT_LINK_MEDIA_TYPE_FORMAT = mf;
                  process.env.PAYMENT_LINK_INCLUDE_AG_ID_IN_BODY = ag;
                  process.env.PAYMENT_LINK_INCLUDE_ME_ID_IN_BODY = me;
                  process.env.PAYMENT_LINK_ORDER_ID_FIELD = ofld;
                  for (const w of wrapperCandidates) {
                    const { payload: vPayload, encrypted: vEncrypted } = buildAndEncryptLinkPayload({ base, overrides: {}, key: MERCHANT_KEY_BASE64 });
                    const attempt = await postEncryptedJson(PAYMENT_LINK_URL, vEncrypted, meId, w);
                    const isErrorMsg = attempt.json && typeof attempt.json.userMessage === 'string' && /invalid|error|no_content/i.test(attempt.json.userMessage);
                    const accepted = attempt.ok && !isErrorMsg;
                    attempts.push({ wrapper: w, ok: attempt.ok, status: attempt.status, json: attempt.json, payload: vPayload, variant: { keyStyle: ks, mediaFormat: mf, includeAg: ag, includeMe: me, orderField: ofld }, accepted });
                    if (accepted) { upstream = attempt; break outer; }
                    if (!upstream) upstream = attempt;
                  }
                }
              }
            }
          }
        }
      } finally {
        // restore envs
        for (const k of Object.keys(orig)) { if (orig[k] === undefined) delete process.env[k]; else process.env[k] = orig[k]; }
      }
    }
    let responseBody = {
      mode: 'dynamic',
      requestPayload: payload,
      encryptedRequest: encrypted
    };
  if (RETURN_UPSTREAM_RAW) responseBody.upstream = upstream.json;
  if (attempts.length) responseBody.attempts = attempts;
    // Attempt to decrypt and extract a payment link URL from upstream response (best-effort)
    try {
      const picked = pickEncryptedField(upstream.json);
      responseBody.upstreamPickedField = picked.field || null;
      let decrypted = '';
      if (picked.value) {
        if (isBase64String(picked.value)) {
          try { decrypted = decryptAes256CbcBase64(picked.value, MERCHANT_KEY_BASE64); } catch (e) { decrypted = 'Decryption error: ' + e.message; }
        } else {
          decrypted = `Upstream returned a non-base64 value in field ${picked.field}: ${String(picked.value).slice(0,200)}`;
        }
      }
      if (SHOW_UPSTREAM_DECRYPT) responseBody.decryptedUpstream = decrypted;
      // Try to find a URL in the decrypted payload or raw upstream body
      const maybeUrl = extractUrlFromObject(decrypted) || extractUrlFromObject(upstream.json);
      if (maybeUrl) responseBody.extractedPaymentLink = maybeUrl;
    } catch (e) {
      responseBody.extractionError = e.message;
    }
    return res.status(upstream.ok ? 200 : 400).json(responseBody);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// Static Payment Link endpoint (fixed product)
app.post('/api/payment-links/static', async (req, res) => {
  const {
    ME_ID: meId,
    MERCHANT_KEY_BASE64,
    STATIC_PAYMENT_LINK_URL, // expected: https://.../staticQRPaymentResponse
    BASE_URL,
    STATIC_PRODUCT_NAME = 'Premium Subscription',
    STATIC_AMOUNT = '500',
    STATIC_ORDER_ID = 'ORDER_STATIC_001',
    DEFAULT_COUNTRY = 'ETH',
    DEFAULT_CURRENCY = 'ETB',
    LOG_PAYMENT_LINK_PLAIN = 'false'
  } = process.env;
    const REQ_USER_ID = process.env.PAYMENT_LINK_REQ_USER_ID || 'yagou381';

  if (!STATIC_PAYMENT_LINK_URL) return res.status(500).json({ error: 'Missing STATIC_PAYMENT_LINK_URL in environment' });
  if (!meId || !MERCHANT_KEY_BASE64) return res.status(500).json({ error: 'Missing ME_ID or MERCHANT_KEY_BASE64' });
  try { validateMerchantKeyBase64(MERCHANT_KEY_BASE64); } catch (e) { return res.status(500).json({ error: e.message }); }

  const amountNormalized = Number(STATIC_AMOUNT).toString();
  const expDate = (req.body && req.body.expiry_date) || '2025-12-31'; // from sample; could externalize

  const base = {
    req_user_id: REQ_USER_ID,
    me_id: meId,
    amount: amountNormalized,
    customer_email: '',
    mobile_no: '',
    expiry_date: expDate,
    media_type: ['API'],
    order_id: STATIC_ORDER_ID,
    first_name: 'YagoutPay',
    last_name: 'StaticLink',
    product: STATIC_PRODUCT_NAME,
    dial_code: '+251',
    failure_url: `${BASE_URL}/payment/failure`,
    success_url: `${BASE_URL}/payment/success`,
    country: DEFAULT_COUNTRY,
    currency: DEFAULT_CURRENCY
  };

  try {
    // Optional: support a custom, fixed schema requested by integrators
    const useCustomSchema = (process.env.PAYMENT_LINK_CUSTOM_SCHEMA || '').toLowerCase() === 'true';
    let payload, encrypted;
    // Container for candidate variants when probing
    let __customCandidates;
    if (useCustomSchema) {
      // Base custom schema from gateway docs
      const baseCustom = {
        ag_id: process.env.AGGREGATOR_ID || '',
        ag_code: '',
        ag_name: '',
        req_user_id: process.env.PAYMENT_LINK_REQ_USER_ID || 'yagou381',
        me_code: meId,
        me_name: '',
        qr_code_id: '',
        brandName: process.env.PAYMENT_LINK_BRAND_NAME || 'YagoutPay',
        qr_name: '',
        status: 'ACTIVE',
        storeName: process.env.PAYMENT_LINK_STORE_NAME || 'YP',
        store_id: '',
        token: '',
        qr_transaction_amount: String(amountNormalized),
        logo: '',
        store_email: '',
        mobile_no: (req.body && (req.body.mobile_no || req.body.mobileNo)) || '',
        udf: '',
        udfmerchant: '',
        file_name: '',
        from_date: '',
        to_date: '',
        file_extn: '',
        file_url: '',
        file: '',
        original_file_name: '',
        successURL: `${BASE_URL}/payment/success`,
        failureURL: `${BASE_URL}/payment/failure`,
        addAll: '',
        source: '',
        order_id: STATIC_ORDER_ID
      };
      // Allow overriding order_id/amount/mobile from request body
      if (req.body) {
        if (req.body.order_id) baseCustom.order_id = req.body.order_id;
        if (req.body.amount) baseCustom.qr_transaction_amount = String(Number(req.body.amount));
        if (req.body.mobile_no || req.body.mobileNo) baseCustom.mobile_no = req.body.mobile_no || req.body.mobileNo;
      }

      const tryPayloads = (process.env.TRY_ALTERNATE_PAYLOADS || '').toLowerCase() === 'true';
      if (!tryPayloads) {
        payload = baseCustom;
        encrypted = encryptAes256CbcBase64(JSON.stringify(payload), MERCHANT_KEY_BASE64);
      } else {
        // Prepare candidate shapes to probe
        const candidates = [];
        candidates.push({ ...baseCustom });
        const v2 = { ...baseCustom }; delete v2.me_code; v2.me_id = meId; candidates.push(v2);
        const v3 = { ...baseCustom, me_id: meId }; candidates.push(v3);
        const v4 = { ...baseCustom }; v4.order_no = v4.order_id; delete v4.order_id; candidates.push(v4);
        const v5 = { ...baseCustom, qr_transaction_amount: String(Number(amountNormalized)) }; candidates.push(v5);
        const v6 = { ...baseCustom, qr_transaction_amount: Number(amountNormalized).toFixed ? Number(amountNormalized).toFixed(2) : String(amountNormalized) }; candidates.push(v6);
        __customCandidates = candidates;
      }
    } else {
      ({ payload, encrypted } = buildAndEncryptLinkPayload({ base, overrides: {}, key: MERCHANT_KEY_BASE64 }));
    }
    if (LOG_PAYMENT_LINK_PLAIN.toLowerCase() === 'true') {
      console.log('[PaymentLink Static Plain]', payload);
    }
    const tryAlternate = (process.env.TRY_ALTERNATE_WRAPPERS || '').toLowerCase() === 'true';
    const wrapperCandidates = tryAlternate ? [process.env.REQUEST_WRAPPER_KEY || 'request', 'merchant_request', 'merchantRequest'] : [process.env.REQUEST_WRAPPER_KEY || 'request'];
    const attempts = [];
    let upstream;
    // If we have multiple custom candidates (__customCandidates) then try them as well
    if (typeof __customCandidates !== 'undefined' && Array.isArray(__customCandidates)) {
      outer:
      for (const candidate of __customCandidates) {
        for (const w of wrapperCandidates) {
          const candidateEncrypted = encryptAes256CbcBase64(JSON.stringify(candidate), MERCHANT_KEY_BASE64);
          const attempt = await postEncryptedJson(STATIC_PAYMENT_LINK_URL, candidateEncrypted, meId, w);
          const isErrorMsg = attempt.json && typeof attempt.json.userMessage === 'string' && /invalid|error|no_content/i.test(attempt.json.userMessage);
          const accepted = attempt.ok && !isErrorMsg;
          attempts.push({ wrapper: w, ok: attempt.ok, status: attempt.status, json: attempt.json, accepted, payload: candidate });
          if (accepted) { upstream = attempt; payload = candidate; encrypted = candidateEncrypted; break outer; }
          if (!upstream) upstream = attempt;
        }
      }
    } else {
      for (const w of wrapperCandidates) {
        const attempt = await postEncryptedJson(STATIC_PAYMENT_LINK_URL, encrypted, meId, w);
        const isErrorMsg = attempt.json && typeof attempt.json.userMessage === 'string' && /invalid|error|no_content/i.test(attempt.json.userMessage);
        const accepted = attempt.ok && !isErrorMsg;
        attempts.push({ wrapper: w, ok: attempt.ok, status: attempt.status, json: attempt.json, accepted });
        if (accepted) { upstream = attempt; break; }
        if (!upstream) upstream = attempt;
      }
    }
    let responseBody = {
      mode: 'static',
      requestPayload: payload,
      encryptedRequest: encrypted
    };
  if (RETURN_UPSTREAM_RAW) responseBody.upstream = upstream.json;
  if (attempts.length) responseBody.attempts = attempts;
    try {
      const picked = pickEncryptedField(upstream.json);
      responseBody.upstreamPickedField = picked.field || null;
      let decrypted = '';
      if (picked.value) {
        if (isBase64String(picked.value)) {
          try { decrypted = decryptAes256CbcBase64(picked.value, MERCHANT_KEY_BASE64); } catch (e) { decrypted = 'Decryption error: ' + e.message; }
        } else {
          decrypted = `Upstream returned a non-base64 value in field ${picked.field}: ${String(picked.value).slice(0,200)}`;
        }
      }
      if (SHOW_UPSTREAM_DECRYPT) responseBody.decryptedUpstream = decrypted;
      const maybeUrl = extractUrlFromObject(decrypted) || extractUrlFromObject(upstream.json);
      if (maybeUrl) responseBody.extractedPaymentLink = maybeUrl;
    } catch (e) {
      responseBody.extractionError = e.message;
    }
    return res.status(upstream.ok ? 200 : 400).json(responseBody);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// Docs site static files
app.get('/docs-site', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'docs-site.html'));
});
// Serve docs-data.js at root path expected by docs-site.html script tag
app.get('/docs-data.js', (req, res) => {
  const filePath = path.join(__dirname, 'views', 'docs-data.js');
  res.type('application/javascript');
  res.sendFile(filePath);
});
// Backward compatibility (old path the script was accidentally requested at earlier)
app.get('/src/views/docs-data.js', (req, res) => {
  const filePath = path.join(__dirname, 'views', 'docs-data.js');
  res.type('application/javascript');
  res.sendFile(filePath);
});
app.get('/openapi.json', (req, res) => {
  res.sendFile(path.join(process.cwd(), 'openapi.json'));
});

// Callback endpoints (configure these URLs in your request)
app.post('/payment/success', (req, res) => {
  // YagoutPay will POST back here; body structure depends on their response format.
  // Log everything for now (competition-friendly) and display a result page.
  console.log('SUCCESS headers:', req.headers);
  console.log('SUCCESS payload:', req.body);
  const { MERCHANT_KEY_BASE64 } = process.env;
  // Attempt to decrypt from merchant_response / response / data, or fall back to first string field
  const picked = pickEncryptedField(req.body);
  const enc = picked.value;
  let decrypted = '';
  try {
    if (enc) decrypted = decryptAes256CbcBase64(enc, MERCHANT_KEY_BASE64);
  } catch (e) {
    decrypted = `Decryption error: ${e.message}`;
  }
  const details = parseDecryptedPayload(decrypted);
  // Add user-friendly message
  let userMessage = 'Thank you! Your payment was successful.';
  if (details.amount) userMessage += ` Amount paid: ${details.amount}.`;
  if (details.order_no) userMessage += ` Order No: ${details.order_no}.`;
  if (details.date_time) userMessage += ` Date: ${details.date_time}.`;
  if (details.status && details.status.toLowerCase() !== 'successful') userMessage += ` Status: ${details.status}.`;
  const emptyHint = (!req.body || Object.keys(req.body).length === 0)
    ? '\n\nHint: Empty body. Ensure you POST with Content-Type application/x-www-form-urlencoded or application/json and include merchant_response.'
    : '';
  res.status(200).render('success', {
    headers: req.headers,
    body: req.body,
    decrypted,
    pickedField: picked.field,
    hint: emptyHint,
    details,
    userMessage
  });
});

// Minimal static payload variant to help debug 'Invalid Request Body' issues
app.post('/api/payment-links/static/minimal', async (req, res) => {
  const {
    ME_ID: meId,
    MERCHANT_KEY_BASE64,
    STATIC_PAYMENT_LINK_URL,
    BASE_URL,
    STATIC_PRODUCT_NAME = 'Premium Subscription',
    STATIC_AMOUNT = '500',
    STATIC_ORDER_ID = 'ORDER_STATIC_001',
    DEFAULT_COUNTRY = 'ETH',
    DEFAULT_CURRENCY = 'ETB',
    LOG_PAYMENT_LINK_PLAIN = 'false'
  } = process.env;
    const REQ_USER_ID = process.env.PAYMENT_LINK_REQ_USER_ID || 'yagou381';

  if (!STATIC_PAYMENT_LINK_URL) return res.status(500).json({ error: 'Missing STATIC_PAYMENT_LINK_URL in environment' });
  if (!meId || !MERCHANT_KEY_BASE64) return res.status(500).json({ error: 'Missing ME_ID or MERCHANT_KEY_BASE64' });
  try { validateMerchantKeyBase64(MERCHANT_KEY_BASE64); } catch (e) { return res.status(500).json({ error: e.message }); }

  const amountNormalized = Number(STATIC_AMOUNT).toString();
  const expDate = (req.body && req.body.expiry_date) || '2025-12-31';
  // Validate expiry date if provided
  if (expDate) {
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRe.test(expDate)) {
      return res.status(400).json({ error: 'expiry_date must be YYYY-MM-DD' });
    }
    const d = new Date(expDate + 'T00:00:00Z');
    if (isNaN(d.getTime()) || d.getUTCDate() !== parseInt(expDate.slice(8,10))) {
      return res.status(400).json({ error: 'expiry_date is not a real calendar date' });
    }
  }

  // Only required-ish fields
  const provided = req.body || {};
  const base = {
    req_user_id: REQ_USER_ID,
    me_id: meId,
    amount: amountNormalized,
    expiry_date: expDate,
    media_type: ['API'],
    order_id: STATIC_ORDER_ID,
    product: STATIC_PRODUCT_NAME,
    failure_url: `${BASE_URL}/payment/failure`,
    success_url: `${BASE_URL}/payment/success`,
    country: DEFAULT_COUNTRY,
    currency: DEFAULT_CURRENCY,
    // optional pass-through if user supplies
    customer_email: provided.customer_email || provided.customerEmail || '',
    mobile_no: provided.mobile_no || provided.mobileNo || '',
    first_name: provided.first_name || provided.firstName || '',
    last_name: provided.last_name || provided.lastName || ''
  };

  try {
    const { payload, encrypted } = buildAndEncryptLinkPayload({ base, overrides: {}, key: MERCHANT_KEY_BASE64 });
    if (LOG_PAYMENT_LINK_PLAIN.toLowerCase() === 'true') {
      console.log('[PaymentLink Static Minimal Plain]', payload);
    }
    const tryAlternate = (process.env.TRY_ALTERNATE_WRAPPERS || '').toLowerCase() === 'true';
    const wrapperCandidates = tryAlternate ? [process.env.REQUEST_WRAPPER_KEY || 'request', 'merchant_request', 'merchantRequest'] : [process.env.REQUEST_WRAPPER_KEY || 'request'];
    const attempts = [];
    let upstream;
    for (const w of wrapperCandidates) {
      const attempt = await postEncryptedJson(STATIC_PAYMENT_LINK_URL, encrypted, meId, w);
      attempts.push({ wrapper: w, ok: attempt.ok, status: attempt.status, json: attempt.json });
      if (attempt.ok) { upstream = attempt; break; }
      if (!upstream) upstream = attempt;
    }
    let responseBody = {
      mode: 'static-minimal',
      requestPayload: payload,
      encryptedRequest: encrypted
    };
  if (RETURN_UPSTREAM_RAW) responseBody.upstream = upstream.json;
  if (attempts.length) responseBody.attempts = attempts;
    try {
      const picked = pickEncryptedField(upstream.json);
      responseBody.upstreamPickedField = picked.field || null;
      let decrypted = '';
      if (picked.value) {
        if (isBase64String(picked.value)) {
          try { decrypted = decryptAes256CbcBase64(picked.value, MERCHANT_KEY_BASE64); } catch (e) { decrypted = 'Decryption error: ' + e.message; }
        } else {
          decrypted = `Upstream returned a non-base64 value in field ${picked.field}: ${String(picked.value).slice(0,200)}`;
        }
      }
      if (SHOW_UPSTREAM_DECRYPT) responseBody.decryptedUpstream = decrypted;
      const maybeUrl = extractUrlFromObject(decrypted) || extractUrlFromObject(upstream.json);
      if (maybeUrl) responseBody.extractedPaymentLink = maybeUrl;
    } catch (e) {
      responseBody.extractionError = e.message;
    }
    return res.status(upstream.ok ? 200 : 400).json(responseBody);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// Preview the plaintext custom schema payload(s) without encrypting or posting.
// Useful to share with gateway support to confirm the exact JSON they'll accept.
app.post('/api/payment-links/static/preview', (req, res) => {
  const {
    ME_ID: meId,
    BASE_URL,
    STATIC_ORDER_ID = 'ORDER_STATIC_001'
  } = process.env;
  const amount = (req.body && (req.body.amount || req.body.qr_transaction_amount)) || process.env.STATIC_AMOUNT || '500';
  const order = (req.body && (req.body.order_id || req.body.orderNo)) || STATIC_ORDER_ID;
  const mobile = (req.body && (req.body.mobile_no || req.body.mobileNo)) || '';

  const baseCustom = {
    ag_id: process.env.AGGREGATOR_ID || '',
    ag_code: '',
    ag_name: '',
    req_user_id: process.env.PAYMENT_LINK_REQ_USER_ID || 'yagou381',
    me_code: meId,
    me_name: '',
    qr_code_id: '',
    brandName: process.env.PAYMENT_LINK_BRAND_NAME || 'YagoutPay',
    qr_name: '',
    status: 'ACTIVE',
    storeName: process.env.PAYMENT_LINK_STORE_NAME || 'YP',
    store_id: '',
    token: '',
    qr_transaction_amount: String(amount),
    logo: '',
    store_email: '',
    mobile_no: mobile,
    udf: '',
    udfmerchant: '',
    file_name: '',
    from_date: '',
    to_date: '',
    file_extn: '',
    file_url: '',
    file: '',
    original_file_name: '',
    successURL: `${BASE_URL}/payment/success`,
    failureURL: `${BASE_URL}/payment/failure`,
    addAll: '',
    source: '',
    order_id: order
  };

  const tryPayloads = (process.env.TRY_ALTERNATE_PAYLOADS || '').toLowerCase() === 'true';
  if (!tryPayloads) return res.json({ payload: baseCustom });

  const candidates = [];
  candidates.push({ ...baseCustom });
  const v2 = { ...baseCustom }; delete v2.me_code; v2.me_id = meId; candidates.push(v2);
  const v3 = { ...baseCustom, me_id: meId }; candidates.push(v3);
  const v4 = { ...baseCustom }; v4.order_no = v4.order_id; delete v4.order_id; candidates.push(v4);
  const v5 = { ...baseCustom, qr_transaction_amount: String(Number(amount)) }; candidates.push(v5);
  const v6 = { ...baseCustom, qr_transaction_amount: Number(amount).toFixed ? Number(amount).toFixed(2) : String(amount) }; candidates.push(v6);
  return res.json({ candidates });
});

app.post('/payment/failure', (req, res) => {
  console.log('FAILURE headers:', req.headers);
  console.log('FAILURE payload:', req.body);
  const { MERCHANT_KEY_BASE64 } = process.env;
  const picked = pickEncryptedField(req.body);
  const enc = picked.value;
  let decrypted = '';
  try {
    if (enc) decrypted = decryptAes256CbcBase64(enc, MERCHANT_KEY_BASE64);
  } catch (e) {
    decrypted = `Decryption error: ${e.message}`;
  }
  const details = parseDecryptedPayload(decrypted);
  // Add user-friendly message
  let userMessage = 'Sorry, your payment could not be processed.';
  if (details.amount) userMessage += ` Amount: ${details.amount}.`;
  if (details.order_no) userMessage += ` Order No: ${details.order_no}.`;
  if (details.date_time) userMessage += ` Date: ${details.date_time}.`;
  if (details.status) userMessage += ` Status: ${details.status}.`;
  const emptyHint = (!req.body || Object.keys(req.body).length === 0)
    ? '\n\nHint: Empty body. Ensure you POST with Content-Type application/x-www-form-urlencoded or application/json and include merchant_response.'
    : '';
  res.status(200).render('failure', {
    headers: req.headers,
    body: req.body,
    decrypted,
    pickedField: picked.field,
    hint: emptyHint,
    details,
    userMessage
  });
});

// GET helpers for quick manual testing in a browser (use query params)
app.get('/payment/success', (req, res) => {
  const { MERCHANT_KEY_BASE64 } = process.env;
  const picked = pickEncryptedField(req.query);
  const enc = picked.value;
  let decrypted = '';
  try {
    if (enc) decrypted = decryptAes256CbcBase64(enc, MERCHANT_KEY_BASE64);
  } catch (e) {
    decrypted = `Decryption error: ${e.message}`;
  }
  const details = parseDecryptedPayload(decrypted);
  res.status(200).render('success', {
    headers: req.headers,
    body: req.query,
    decrypted,
    pickedField: picked.field,
    hint: '',
    details
  });
});

app.get('/payment/failure', (req, res) => {
  const { MERCHANT_KEY_BASE64 } = process.env;
  const picked = pickEncryptedField(req.query);
  const enc = picked.value;
  let decrypted = '';
  try {
    if (enc) decrypted = decryptAes256CbcBase64(enc, MERCHANT_KEY_BASE64);
  } catch (e) {
    decrypted = `Decryption error: ${e.message}`;
  }
  const details = parseDecryptedPayload(decrypted);
  res.status(200).render('failure', {
    headers: req.headers,
    body: req.query,
    decrypted,
    pickedField: picked.field,
    hint: '',
    details
  });
});

// Simple utilities to help test encryption/decryption locally
app.get('/util/encrypt', (req, res) => {
  const { MERCHANT_KEY_BASE64 } = process.env;
  const plain = req.query.plain || '';
  if (!plain) return res.status(400).json({ error: 'Provide ?plain=... query param' });
  try {
    const encrypted = encryptAes256CbcBase64(plain, MERCHANT_KEY_BASE64);
    res.json({ plain, encrypted });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/util/decrypt', (req, res) => {
  const { MERCHANT_KEY_BASE64 } = process.env;
  const cipher = req.query.cipher || '';
  if (!cipher) return res.status(400).json({ error: 'Provide ?cipher=... query param (Base64)' });
  try {
    const decrypted = decryptAes256CbcBase64(cipher, MERCHANT_KEY_BASE64);
    res.json({ cipher, decrypted });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`YagoutPay demo running on http://localhost:${port}`);
});
