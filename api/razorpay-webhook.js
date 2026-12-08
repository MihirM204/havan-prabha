// Optional backup: Razorpay calls this when a payment is captured, even if the customer closed the page.
// Switch it on by adding the webhook in Razorpay and setting RAZORPAY_WEBHOOK_SECRET in Vercel.
import { db, dbReady, json, fail, env, hmacHex, safeEqual, markPaid } from './_lib.js';

export async function POST(req) {
  const secret = env('RAZORPAY_WEBHOOK_SECRET');
  if (!secret || !dbReady()) return fail('Webhook not set up.', 503);
  const raw = await req.text();
  if (!safeEqual(hmacHex(secret, raw), req.headers.get('x-razorpay-signature') || '')) return fail('Bad signature.', 401);
  let evt;
  try { evt = JSON.parse(raw); } catch { return fail('Bad request.'); }
  const pay = evt?.payload?.payment?.entity;
  try {
    if (['payment.captured', 'order.paid'].includes(evt?.event) && pay?.order_id) {
      await markPaid(String(pay.order_id), String(pay.id));
    } else if (evt?.event === 'payment.failed' && pay?.order_id) {
      await db(`orders?razorpay_order_id=eq.${encodeURIComponent(pay.order_id)}&status=eq.awaiting_payment`, {
        method: 'PATCH', body: { status: 'payment_failed' }
      });
    }
  } catch {
    return fail('Could not update the order.', 500); // Razorpay will try again.
  }
  return json({ ok: true });
}
