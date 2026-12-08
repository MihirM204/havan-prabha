// Setup check. Open /api/health (or the site's /#setup page) to see what is connected.
// It never shows a key, only whether each one is present and accepted.
import { db, env, json, secretKey, publishableKey, razorpay, razorpayReady, paymentMode } from './_lib.js';

export async function GET() {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });

  // 0. Supabase project address and publishable key.
  const url = env('SUPABASE_URL'), pub = publishableKey();
  const urlOk = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || url.startsWith('http://localhost');
  add('Supabase project address', urlOk, urlOk ? 'Set.' : url
    ? 'SUPABASE_URL should look like https://abcdefgh.supabase.co. Copy the Project URL from Supabase again, then redeploy.'
    : 'SUPABASE_URL is missing in Vercel. Add the Project URL from Supabase, then redeploy.');
  const pubOk = pub.startsWith('sb_publishable_') || pub.startsWith('eyJ');
  add('Supabase publishable key', pubOk, pubOk ? 'Set.' : pub.startsWith('sb_secret_')
    ? 'This is the secret key. SUPABASE_PUBLISHABLE_KEY needs the Publishable key (starts with sb_publishable_).'
    : 'SUPABASE_PUBLISHABLE_KEY is missing or not a publishable key (starts with sb_publishable_). Add it in Vercel, then redeploy.');

  // 1. Supabase secret key present and of the right kind.
  const key = secretKey();
  if (!urlOk) {
    add('Supabase secret key', false, 'Cannot be checked until the project address is set.');
  } else if (!key) {
    add('Supabase secret key', false, 'SUPABASE_SECRET_KEY is missing in Vercel. Add it, then redeploy.');
  } else if (key.startsWith('sb_publishable_')) {
    add('Supabase secret key', false, 'This is the publishable key. Paste the Secret key (starts with sb_secret_) instead, then redeploy.');
  } else if (!key.startsWith('sb_secret_') && !key.startsWith('eyJ')) {
    add('Supabase secret key', false, 'This does not look like a Supabase secret key. It should start with sb_secret_. Paste it again, then redeploy.');
  } else {
    // 2. Database answers with that key, and the tables exist.
    const [p, o, s] = await Promise.all([
      db('products?select=id&active=eq.true'), db('orders?select=id&limit=1'), db('settings?select=key')
    ]);
    if (p.status === 401 || p.status === 403) {
      add('Supabase secret key', false, 'Supabase did not accept this key. Copy the Secret key again from Supabase > Project Settings > API Keys, paste it in Vercel, then redeploy.');
    } else if (p.status === 0) {
      add('Supabase secret key', false, 'Could not reach Supabase. Check that the project is not paused.');
    } else {
      add('Supabase secret key', true, 'Accepted by Supabase.');
      const tablesOk = p.ok && o.ok && s.ok;
      add('Database tables', tablesOk, tablesOk
        ? `${p.data.length} products on sale.`
        : 'Tables are missing. Run supabase-setup.sql in Supabase > SQL Editor.');
    }
  }

  // 3. Razorpay keys.
  const id = env('RAZORPAY_KEY_ID');
  if (!razorpayReady()) {
    add('Razorpay keys', false, 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are not both set in Vercel. Until then orders are saved as unpaid test orders.');
  } else if (!/^rzp_(test|live)_/.test(id)) {
    add('Razorpay keys', false, 'RAZORPAY_KEY_ID should start with rzp_test_ or rzp_live_.');
  } else {
    try {
      await razorpay('orders?count=1');
      add('Razorpay keys', true, id.startsWith('rzp_live_') ? 'Accepted. LIVE mode: real money is taken.' : 'Accepted. Test mode: no real money is taken.');
    } catch (e) {
      add('Razorpay keys', false, e.status === 401
        ? 'Razorpay did not accept these keys. The key id and key secret must be from the same pair.'
        : 'Could not reach Razorpay just now. Try again in a minute.');
    }
  }

  add('Razorpay webhook (optional)', Boolean(env('RAZORPAY_WEBHOOK_SECRET')),
    env('RAZORPAY_WEBHOOK_SECRET') ? 'Secret is set.' : 'Not set. Payments still work; the webhook is only a backup.');

  return json({ ok: checks.slice(0, -1).every(c => c.ok), paymentMode: paymentMode(), checks });
}
