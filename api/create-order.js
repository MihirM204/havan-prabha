// Saves a new order for the signed-in customer and opens a Razorpay payment for it.
// Also used to pay for an earlier order that is still waiting for payment.
import { db, dbReady, json, fail, userFrom, razorpay, razorpayReady, paymentMode, env, publishableKey } from './_lib.js';

const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh',
  'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra',
  'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];

const clean = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const rupees = v => {
  if (String(v ?? '').trim() === '') return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

// What the browser needs to open the Razorpay payment window.
const payment = (order, rpOrderId) => ({
  orderNo: order.order_no, total: order.total, paymentMode: paymentMode(),
  razorpayOrderId: rpOrderId, amount: order.total * 100, keyId: env('RAZORPAY_KEY_ID'),
  prefill: { name: order.name, email: order.email || '', contact: order.phone }
});

async function startPayment(order) {
  const rp = await razorpay('orders', {
    amount: order.total * 100, currency: 'INR', receipt: order.order_no, notes: { order_no: order.order_no }
  });
  const upd = await db(`orders?id=eq.${order.id}`, { method: 'PATCH', body: { razorpay_order_id: rp.id, status: 'awaiting_payment' } });
  if (!upd.ok) throw new Error('Could not save the payment reference.');
  return payment(order, rp.id);
}

export async function POST(req) {
  if (!dbReady() || !publishableKey()) return fail('The shop is not fully set up yet. Please try again later.', 503);

  let body;
  try { body = await req.json(); } catch { return fail('Bad request.'); }

  const user = await userFrom(req);
  if (!user) return fail('Please sign in again to place your order.', 401);

  // Paying for an earlier order that is still waiting.
  if (body?.resume) {
    if (!razorpayReady()) return fail('Payments are not switched on yet.', 503);
    const no = encodeURIComponent(clean(body.resume, 40));
    const found = await db(`orders?order_no=eq.${no}&user_id=eq.${user.id}&status=in.(awaiting_payment,payment_failed)&select=*`);
    const order = found.data?.[0];
    if (!found.ok || !order) return fail('This order cannot be paid for. It may already be paid.', 404);
    try {
      return json(order.razorpay_order_id ? payment(order, order.razorpay_order_id) : await startPayment(order));
    } catch {
      return fail('Payment could not be started. Please try again in a minute.', 502);
    }
  }

  const a = body?.address || {};
  const digits = String(a.phone ?? '').replace(/\D/g, '');
  const address = {
    name: clean(a.name, 120),
    phone: digits.length > 10 && digits.startsWith('91') ? digits.slice(-10) : digits.replace(/^0/, ''),
    address: clean(a.address, 400), city: clean(a.city, 80), state: clean(a.state, 80),
    pincode: String(a.pincode ?? '').replace(/\D/g, '')
  };
  if (address.name.length < 2) return fail('Please enter your full name.');
  if (!/^[6-9]\d{9}$/.test(address.phone)) return fail('Please enter a 10 digit mobile number.');
  if (address.address.length < 5) return fail('Please enter your full address.');
  if (!address.city) return fail('Please enter your city.');
  if (!STATES.includes(address.state)) return fail('Please choose your state.');
  if (!/^[1-9]\d{5}$/.test(address.pincode)) return fail('Please enter a 6 digit PIN code.');

  // Quantities come from the browser; prices always come from the database.
  const wanted = new Map();
  for (const i of Array.isArray(body?.items) ? body.items.slice(0, 30) : []) {
    const id = clean(i?.id, 40), q = Math.floor(Number(i?.q));
    if (/^[a-z0-9_-]+$/.test(id) && q > 0) wanted.set(id, Math.min(20, (wanted.get(id) || 0) + q));
  }
  if (!wanted.size) return fail('Your bag is empty.');

  const [prod, sett] = await Promise.all([
    db(`products?id=in.(${[...wanted.keys()].join(',')})&select=id,name,price_rupees,active`),
    db('settings?select=key,value')
  ]);
  if (!prod.ok) {
    return fail(prod.status === 401 || prod.status === 403
      ? 'The shop cannot reach its database right now. Please tell us at havanprabha@gmail.com.'
      : 'Could not read prices. Please try again.', 500);
  }
  const items = [];
  for (const [id, q] of wanted) {
    const p = prod.data.find(x => x.id === id && x.active);
    if (!p) return fail('Something in your bag is no longer available. Please refresh the page.');
    items.push({ id, name: p.name, q, price: p.price_rupees, line: p.price_rupees * q });
  }
  const subtotal = items.reduce((s, i) => s + i.line, 0);
  const setting = k => (Array.isArray(sett.data) ? sett.data.find(s => s.key === k)?.value : '') ?? '';
  let delivery = rupees(setting('delivery_charge'));
  const freeAbove = rupees(setting('free_delivery_above'));
  if (delivery !== null && freeAbove !== null && subtotal >= freeAbove) delivery = 0;
  const total = subtotal + (delivery || 0);

  const mode = paymentMode();
  const row = {
    user_id: user.id, email: user.email || null,
    name: address.name, phone: address.phone, address: address.address,
    city: address.city, state: address.state, pincode: address.pincode,
    items, subtotal, delivery_charge: delivery, total,
    status: razorpayReady() ? 'awaiting_payment' : 'test_unpaid', payment_mode: mode
  };

  // Order number like HP-261208-4821 (India date). Try again if the number is taken.
  const d = new Date(Date.now() + 5.5 * 3600e3);
  let order = null;
  for (let attempt = 0; attempt < 3 && !order; attempt++) {
    const orderNo = `HP-${d.toISOString().slice(2, 10).replace(/-/g, '')}-${crypto.getRandomValues(new Uint32Array(1))[0] % 9000 + 1000}`;
    const ins = await db('orders', { method: 'POST', prefer: 'return=representation', body: { ...row, order_no: orderNo } });
    if (ins.ok && ins.data?.[0]) order = ins.data[0];
    else if (ins.status !== 409) return fail('Could not save your order. Please try again.', 500);
  }
  if (!order) return fail('Could not save your order. Please try again.', 500);

  if (!razorpayReady()) return json({ orderNo: order.order_no, total, paymentMode: mode });

  try {
    return json(await startPayment(order));
  } catch (e) {
    await db(`orders?id=eq.${order.id}`, {
      method: 'PATCH', body: { status: 'payment_failed', admin_note: 'Could not start payment: ' + clean(e.message, 300) }
    });
    return fail(e.status === 401
      ? 'Payments are not set up correctly yet. Your order is saved; please try paying later from Your orders.'
      : 'Payment could not be started. Your order is saved; please try paying from Your orders in a minute.', 502);
  }
}
