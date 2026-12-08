// Shared helpers for the server functions. Files starting with _ are not web addresses.
// No packages are needed: everything uses the fetch that is built into Vercel.
import crypto from 'node:crypto';

// Reads a setting, forgiving stray spaces, line breaks or quotes from copy and paste.
const read = name =>
  String(process.env[name] || '').trim().replace(/^["']+|["']+$/g, '').trim();

// The project address without a trailing slash or pasted path, e.g. https://abcd.supabase.co
export const env = name => name === 'SUPABASE_URL' ? read(name).replace(/\/+(rest|auth)\/v1.*$/, '').replace(/\/+$/, '') : read(name);
export const publishableKey = () => env('SUPABASE_PUBLISHABLE_KEY') || env('SUPABASE_ANON_KEY');

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });

export const fail = (message, status = 400) => json({ error: message }, status);

export const secretKey = () => env('SUPABASE_SECRET_KEY') || env('SUPABASE_SERVICE_ROLE_KEY');
export const dbReady = () => Boolean(env('SUPABASE_URL') && secretKey());

// Talks to the Supabase database with the secret key (full access, server only).
// Returns { ok, status, data }.
export async function db(path, { method = 'GET', body, prefer } = {}) {
  const key = secretKey();
  const headers = { apikey: key, 'content-type': 'application/json' };
  // Older style keys are tokens and also go in the Authorization header; new sb_secret_ keys must not.
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
  if (prefer) headers.prefer = prefer;
  try {
    const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(12000)
    });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { ok: r.ok, status: r.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { message: e.message } };
  }
}

// The signed-in customer, checked with Supabase using the login token the browser sent.
export async function userFrom(req) {
  const h = req.headers.get('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return null;
  try {
    const r = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, {
      headers: { apikey: publishableKey(), authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000)
    });
    if (!r.ok) return null;
    const u = await r.json();
    return u && u.id ? u : null;
  } catch {
    return null;
  }
}

export const razorpayReady = () => Boolean(env('RAZORPAY_KEY_ID') && env('RAZORPAY_KEY_SECRET'));
export const paymentMode = () =>
  !razorpayReady() ? 'none' : env('RAZORPAY_KEY_ID').startsWith('rzp_live_') ? 'razorpay_live' : 'razorpay_test';

export async function razorpay(path, body) {
  const auth = Buffer.from(`${env('RAZORPAY_KEY_ID')}:${env('RAZORPAY_KEY_SECRET')}`).toString('base64');
  const r = await fetch(`${env('RAZORPAY_API_BASE') || 'https://api.razorpay.com/v1'}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000)
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(data?.error?.description || `Razorpay error ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return data;
}

export function hmacHex(secret, text) {
  return crypto.createHmac('sha256', secret).update(text).digest('hex');
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Marks an order paid. Used by both the browser confirmation and the Razorpay webhook.
// Returns the order number, or null when no order matches.
export async function markPaid(razorpayOrderId, paymentId) {
  const id = encodeURIComponent(razorpayOrderId);
  const upd = await db(`orders?razorpay_order_id=eq.${id}&status=in.(awaiting_payment,payment_failed)&select=order_no`, {
    method: 'PATCH', prefer: 'return=representation',
    body: { status: 'paid', razorpay_payment_id: paymentId, paid_at: new Date().toISOString() }
  });
  if (!upd.ok) throw new Error('Could not update the order.');
  if (upd.data?.[0]) return upd.data[0].order_no;
  const existing = await db(`orders?razorpay_order_id=eq.${id}&select=order_no`);
  return existing.data?.[0]?.order_no || null;
}
