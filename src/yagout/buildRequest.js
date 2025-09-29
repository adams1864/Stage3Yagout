/**
 * Build the merchant_request in the exact section order the guide describes:
 *  txn_details ~ pg_details ~ card_details ~ cust_details ~ bill_details ~ ship_details ~ item_details ~ upi_details ~ other_details
 *
 * We mirror the guide's example counts (blank placeholders) for Non-Seamless:
 *  - txn_details: 10 fields [ag_id, me_id, order_no, amount, country, currency, txn_type, success_url, failure_url, channel]
 *  - pg_details: 4 fields -> "" | "" | "" | ""
 *  - card_details: 5 fields -> "" | "" | "" | "" | ""
 *  - cust_details: 5 fields -> [cust_name, email_id, mobile_no, unique_id, is_logged_in]
 *  - bill_details: 5 fields -> [bill_address, bill_city, bill_state, bill_country, bill_zip]
 *  - ship_details: 7 fields -> [ship_address, ship_city, ship_state, ship_country, ship_zip, ship_days, address_count]
 *  - item_details: 3 fields -> [item_count, item_value, item_category]
 *  - upi_details: 3 fields -> [upi_id, upi_txn_note, upi_extra]  (left blank for now)
 *  - other_details: 5 fields -> [udf_1, udf_2, udf_3, udf_4, udf_5]
 *
 * NOTE: The guide’s own example string shows the same shape with blanks for everything non-essential.
 */
function buildMerchantPlainString({
  ag_id,
  me_id,
  order_no,
  amount,
  country = 'ETH',
  currency = 'ETB',
  txn_type = 'SALE',
  success_url,
  failure_url,
  channel = 'WEB',
  // optional customer (recommended for fraud protection per guide)
  cust_name = '',
  email_id = '',
  mobile_no = '',
  unique_id = '',
  is_logged_in = 'Y',
  // optional billing/shipping
  bill_address = '', bill_city = '', bill_state = '', bill_country = '', bill_zip = '',
  ship_address = '', ship_city = '', ship_state = '', ship_country = '', ship_zip = '', ship_days = '', address_count = '',
  // optional items
  item_count = '', item_value = '', item_category = '',
  // optional UPI / other
  upi_id = '', upi_note = '', upi_extra = '',
  udf_1 = '', udf_2 = '', udf_3 = '', udf_4 = '', udf_5 = ''
}) {
  const txn_details = [
    ag_id, me_id, order_no, amount, country, currency, txn_type, success_url, failure_url, channel
  ].join('|');

  const pg_details = ['', '', '', ''].join('|'); // must be blank in Non-Seamless
  const card_details = ['', '', '', '', ''].join('|'); // must be blank in Non-Seamless

  const cust_details = [cust_name, email_id, mobile_no, unique_id, is_logged_in].join('|');
  const bill_details = [bill_address, bill_city, bill_state, bill_country, bill_zip].join('|');
  const ship_details = [ship_address, ship_city, ship_state, ship_country, ship_zip, ship_days, address_count].join('|');
  const item_details = [item_count, item_value, item_category].join('|');
  const upi_details = [upi_id, upi_note, upi_extra].join('|');
  const other_details = [udf_1, udf_2, udf_3, udf_4, udf_5].join('|');

  return [
    txn_details,
    pg_details,
    card_details,
    cust_details,
    bill_details,
    ship_details,
    item_details,
    upi_details,
    other_details
  ].join('~');
}

module.exports = { buildMerchantPlainString };
