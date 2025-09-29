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
  cust_name = '',
  email_id = '',
  mobile_no = '',
  unique_id = '',
  is_logged_in = 'Y',
  bill_address = '', bill_city = '', bill_state = '', bill_country = '', bill_zip = '',
  ship_address = '', ship_city = '', ship_state = '', ship_country = '', ship_zip = '', ship_days = '', address_count = '',
  item_count = '', item_value = '', item_category = '',
  upi_id = '', upi_note = '', upi_extra = '',
  udf_1 = '', udf_2 = '', udf_3 = '', udf_4 = '', udf_5 = ''
}) {
  const txn_details = [ag_id, me_id, order_no, amount, country, currency, txn_type, success_url, failure_url, channel].join('|');
  const pg_details = ['', '', '', ''].join('|');
  const card_details = ['', '', '', '', ''].join('|');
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
