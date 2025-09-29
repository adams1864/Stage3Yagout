# YagoutPay Node.js Integration Demo

This project demonstrates a complete integration with the YagoutPay Aggregator Hosted (Non-Seamless) payment gateway using Node.js and Express. It also includes a minimal Direct API (server-to-server JSON) example. It provides a modern, user-friendly payment flow and clear result pages for both success and failure scenarios.

## Features
- Secure payment form with auto-generated unique order numbers
- AES-256-CBC encryption and SHA-256 hashing as per YagoutPay requirements
- Auto-redirect to the YagoutPay payment gateway
- User-friendly result pages showing only important transaction details
- Fallback and debug output for troubleshooting
- Clean, minimal UI for easy testing and demonstration
- Dynamic & Static Payment Link generation (encrypted request payloads)

## Prerequisites
- Node.js (v16 or newer recommended)
- YagoutPay UAT or production credentials (Merchant ID, Key, Aggregator ID)

## Getting Started

1. **Clone the repository**
   ```sh
   git clone <your-repo-url>
   cd yagout-node
   ```

2. **Install dependencies**
   ```sh
   npm install
   ```

3. **Configure environment variables**
   - Copy the provided `.env` file or create your own:
     ```env
     ME_ID=your_merchant_id
     MERCHANT_KEY_BASE64=your_base64_key
     AGGREGATOR_ID=yagout
     GATEWAY_URL=https://uatcheckout.yagoutpay.com/ms-transaction-core-1-0/paymentRedirection/checksumGatewayPage
   # Direct API (UAT)
   API_URL=https://uatcheckout.yagoutpay.com/ms-transaction-core-1-0/apiRedirection/apiIntegration
     BASE_URL=http://localhost:3000
     PORT=3000
     ```
   - **Note:** For real payments, set `BASE_URL` to your public domain or tunnel (e.g., via ngrok).

4. **Run the server**
   ```sh
   npm run dev
   # or
   node src/server.js
   ```

5. **Open the demo checkout**
   Visit [http://localhost:3000](http://localhost:3000) in your browser.

6. **Test a payment**
   - Fill in the form and submit. Each attempt uses a unique order number.
   - You will be redirected to the YagoutPay payment page.
   - Complete the payment on your phone (OTP/password prompt).
   - You will be redirected back to a result page showing the transaction status.

   ## Direct API (server-to-server)

   - Endpoint: POST /api/pay
   - Body (JSON): { orderNo, amount, emailId?, mobileNumber?, pg_details?, routes? }
   - Response: { request, response, decrypted }

   Example body:

   ```
   {
      "orderNo": "00012100",
      "amount": "1",
      "emailId": "user@example.com",
      "mobileNumber": "9000000000",
      "pg_details": { "paymode": "WA", "wallet_type": "telebirr" }
   }
   ```

   Notes:
   - The request JSON is encrypted as a whole using AES-256-CBC Base64 (static IV). The API expects { merchantId, merchantRequest }.
   - The API response contains an encrypted "response" field, which this demo decrypts and returns as "decrypted" for convenience.

## Payment Links (Dynamic & Static)

YagoutPay exposes two link creation styles:

| Type   | Purpose | Characteristics |
|--------|---------|-----------------|
| Static | Single fixed product | Reuse the same order_id & amount; ideal for a product page / QR code. |
| Dynamic| Per-invoice / per-customer | New order_id and amount each call; supports custom expiry. |

Both flows encrypt a JSON payload and POST it as `{ "request": "<Base64Cipher>" }` with header `me_id: <ME_ID>`.

### Environment Variables

Add these to `.env` (already in `.env.example`):

```
PAYMENT_LINK_URL=https://uatcheckout.yagoutpay.com/ms-transaction-core-1-0/sdk/paymentByLinkResponse
STATIC_PAYMENT_LINK_URL=https://uatcheckout.yagoutpay.com/ms-transaction-core-1-0/sdk/staticQRPaymentResponse
STATIC_PRODUCT_NAME=Premium Subscription
STATIC_AMOUNT=500
STATIC_ORDER_ID=ORDER_STATIC_001
DEFAULT_COUNTRY=ETH
DEFAULT_CURRENCY=ETB
PAYMENT_LINK_MEDIA_TYPE_FORMAT=string   # or array
PRUNE_EMPTY_PAYMENT_LINK_FIELDS=true
LOG_PAYMENT_LINK_PLAIN=false            # set true ONLY for debugging (prints decrypted JSON locally)
REQ_USER_ID=sdk-node
```

### Static Link Endpoint

`POST /api/payment-links/static`

Body (optional override for expiry_date):
```
{ "expiry_date": "2025-12-31" }
```

Preview (docs/demo):

POST http://localhost:3000/api/payment-links/static/preview

Example JSON body (exact):

```
{
   "amount": "750",
   "order_id": "ORDER_UAT_123",
   "mobile_no": "0912345678"
}
```

Response:
```
{
   "mode": "static",
   "requestPayload": { ...plainJsonSent... },
   "encryptedRequest": "<Base64>",
   "upstream": { ...gatewayRaw... },
   "decryptedUpstream": "<if decryptable>"
}
```

Minimal variant for troubleshooting: `POST /api/payment-links/static/minimal` (drops optional empty fields).

### Dynamic Link Endpoint

`POST /api/payment-links`

Body example:
```
{
   "amount": 725,
   "description": "Invoice #A1002",
   "first_name": "Alice",
   "last_name": "Buyer",
   "customer_email": "alice@example.com",
   "mobile_no": "0911223344",
   "expiry_date": "2025-12-31"
}
```

Generated fields:
- `order_id`: auto (`ORD_LINK_<timestamp>`) if not supplied.
- `media_type`: defaults to `["API"]` or `"API"` depending on `PAYMENT_LINK_MEDIA_TYPE_FORMAT`.

### Payload Fields (Plain JSON Before Encryption)

| Field | Required | Notes |
|-------|----------|-------|
| req_user_id | Yes | From `REQ_USER_ID` env.
| me_id | Yes | Merchant ID.
| amount | Yes | Numeric string.
| order_id | Yes | Unique per link (dynamic) or fixed (static).
| product | Yes (static) / Recommended | Product/service name.
| success_url | Yes | Redirect after payment success.
| failure_url | Yes | Redirect after payment failure.
| country | Yes | e.g. ETH.
| currency | Yes | e.g. ETB.
| expiry_date | Recommended | YYYY-MM-DD.
| media_type | Yes | Array or string; usually API.
| dial_code | Optional | e.g. +251.
| customer_email | Optional | Customer email.
| mobile_no | Optional | Customer phone.
| first_name / last_name | Optional | Customer name parts.

### Encryption Steps Recap
1. Build JSON object exactly as table above.
2. `JSON.stringify` → string.
3. AES-256-CBC encrypt (static IV `0123456789abcdef`, merchant key is Base64 decoded to 32 bytes).
4. Base64 encode ciphertext.
5. Send POST with header `me_id` and body `{ "request": "<cipherBase64>" }`.

### Common Error: "Invalid Request Body"

If upstream returns:
```
{"status":"NO_CONTENT","userMessage":"Invalid Request Body"}
```
Likely causes:
1. One or more field names differ from backend expectation (snake_case vs camelCase).
2. Data types mismatch (array vs string for `media_type`).
3. Backend rejects empty-string optional fields (use minimal endpoint / pruning).
4. Incorrect merchant key (would cause decrypt failure server-side → generic error).
5. Missing required field not listed clearly in docs (e.g. maybe `mobile_no` actually required).

### Mitigation Switches
| Env Var | Effect |
|---------|--------|
| PAYMENT_LINK_MEDIA_TYPE_FORMAT=string | Sends `media_type` as "API" instead of ["API"]. |
| PRUNE_EMPTY_PAYMENT_LINK_FIELDS=true | Removes optional empty fields. |
| LOG_PAYMENT_LINK_PLAIN=true | Logs plain JSON before encryption. Do NOT use in prod. |

### Next Enhancements (TODO)
- Add camelCase payload option if backend expects it (toggle `PAYMENT_LINK_KEY_STYLE`).
- Add retry/backoff and better upstream error parsing.
- Cache static link/QR response for reuse.
- Add unit tests for builder & encryption round trips.
- Document webhook/notification signature verification (future stage).

## Troubleshooting & Common Issues

- **No OTP/Password Prompt on Phone:**
  - Ensure you use a new, unique order number for each attempt.
  - Do not reuse the same order number; the gateway will reject duplicates.
  - Make sure your test card/account is active and eligible for OTP/3DS.
  - If using localhost, the gateway cannot reach your callback URLs for real POSTs. Use a public URL or tunnel for end-to-end testing.

- **Transaction Fails Immediately:**
  - Check that all required fields are filled and formatted correctly (amount as integer if required).
  - Ensure your credentials and gateway URL are correct for the environment (UAT or production).

- **Result Page Shows No Details:**
  - The gateway may return a minimal or failed payload if the transaction was not processed.
  - Check the terminal logs for the raw payload for debugging.

- **node_modules is Red in VS Code:**
  - This is normal and means the folder is ignored by git. It does not affect functionality.

## Project Structure

- `src/server.js` — Main Express server and payment logic
- `src/views/` — EJS templates for payment, success, and failure pages
- `src/yagout/` — Crypto and request helpers
- `.env` — Environment variables (never commit this file)
- `.gitignore` — Excludes `node_modules`, `.env`, and other generated files

## License
MIT

---

**Maintainer:** Your Name / Company

For support or questions, contact your YagoutPay integration representative.
