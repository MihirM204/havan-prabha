// Called by the browser after Razorpay says the payment went through. Checks Razorpay's signature
// with the key secret, so a payment cannot be faked from the browser.
import { dbReady, json, fail, env, hmacHex, safeEqual, markPaid } from './_lib.js';

export async function POST(req) {
  if (!dbReady() || !env('RAZORPAY_KEY_SECRET')) return fail('Payments are not set up.', 503);
  let b;
  try { b = await req.json(); } catch { return fail('Bad request.'); }
  const { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: sig } = b || {};
  if (!oid || !pid || !sig) return fail('Missing payment details.');
  const expected = hmacHex(env('RAZORPAY_KEY_SECRET'), `${oid}|${pid}`);
  if (!safeEqual(expected, sig)) return fail('Payment could not be verified.', 400);
  try {
    const orderNo = await markPaid(String(oid), String(pid));
    if (!orderNo) return fail('Order not found.', 404);
    return json({ ok: true, orderNo });
  } catch {
    return fail('Your payment went through, but we could not update the order yet. It will update shortly.', 500);
  }
}
