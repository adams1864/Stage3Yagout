function buildPaymentLinkPayload(opts) {
  const {
    req_user_id,
    me_id,
    amount,
    customer_email = '',
    mobile_no = '',
    expiry_date,
    media_type = ['API'],
    order_id,
    first_name = '',
    last_name = '',
    product = '',
    dial_code = '+251',
    failure_url,
    success_url,
    country = 'ETH',
    currency = 'ETB'
  } = opts;

  const obj = {};
  obj.req_user_id = req_user_id;
  obj.me_id = me_id;
  obj.amount = amount != null ? amount.toString() : '';
  obj.customer_email = customer_email;
  obj.mobile_no = mobile_no;
  if (expiry_date) obj.expiry_date = expiry_date;
  obj.media_type = media_type;
  obj.order_id = order_id;
  obj.first_name = first_name;
  obj.last_name = last_name;
  obj.product = product;
  obj.dial_code = dial_code;
  obj.failure_url = failure_url;
  obj.success_url = success_url;
  obj.country = country;
  obj.currency = currency;
  return obj;
}

module.exports = buildPaymentLinkPayload;
