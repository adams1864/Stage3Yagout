/**
 * Build the plain JSON object for Direct API integration, following the guide's schema and keys.
 * We keep key names exactly as in the examples (e.g., sucessUrl typo) to maximize compatibility.
 */
function buildApiPlainObject({
  // txn_details
  agId,
  meId,
  orderNo,
  amount,
  country = 'ETH',
  currency = 'ETB',
  transactionType = 'SALE',
  sucessUrl = '',
  failureUrl = '',
  channel = 'API',
  // pg_details (optional; e.g., wallet/upi/card routing)
  pg_Id = '',
  paymode = '',
  scheme_Id = '',
  wallet_type = '',
  // card_details (kept for completeness; often blank for wallet/api flows)
  cardNumber = '',
  expiryMonth = '',
  expiryYear = '',
  cvv = '',
  cardName = '',
  // cust_details
  customerName = '',
  emailId = '',
  mobileNumber = '',
  uniqueId = '',
  isLoggedIn = 'Y',
  // bill_details
  billAddress = '', billCity = '', billState = '', billCountry = '', billZip = '',
  // ship_details
  shipAddress = '', shipCity = '', shipState = '', shipCountry = '', shipZip = '', shipDays = '', addressCount = '',
  // item_details
  itemCount = '', itemValue = '', itemCategory = '',
  // other_details (udf1..udf7)
  udf1 = '', udf2 = '', udf3 = '', udf4 = '', udf5 = '', udf6 = '', udf7 = ''
}) {
  return {
    card_details: { cardNumber, expiryMonth, expiryYear, cvv, cardName },
    other_details: { udf1, udf2, udf3, udf4, udf5, udf6, udf7 },
    ship_details: { shipAddress, shipCity, shipState, shipCountry, shipZip, shipDays, addressCount },
    txn_details: { agId, meId, orderNo, amount, country, currency, transactionType, sucessUrl, failureUrl, channel },
    item_details: { itemCount, itemValue, itemCategory },
    cust_details: { customerName, emailId, mobileNumber, uniqueId, isLoggedIn },
    pg_details: { pg_Id, paymode, scheme_Id, wallet_type },
    bill_details: { billAddress, billCity, billState, billCountry, billZip }
  };
}

module.exports = { buildApiPlainObject };
