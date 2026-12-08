// Development lock: asks for a username and password before showing anything on the site.
//
// Switch it ON:  in Vercel > Settings > Environment Variables add SITE_USERNAME and SITE_PASSWORD, then redeploy.
// Switch it OFF: delete those two variables (or either one), then redeploy. Nothing else needs to change.
//
// Vercel runs this file before every request (it is "Routing Middleware"; the file must stay at the top level,
// next to package.json). The username and password are never written in any file.
import crypto from 'node:crypto';

const clean = v => String(v || '').trim();
const same = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
const carryOn = () => new Response(null, { headers: { 'x-middleware-next': '1' } });

// Paths that must work without the password.
//  /api/razorpay-webhook  Razorpay's servers call it and cannot type a password; it checks Razorpay's own signature.
const OPEN = ['/api/razorpay-webhook'];

export default function middleware(request) {
  const user = clean(process.env.SITE_USERNAME), pass = clean(process.env.SITE_PASSWORD);
  if (!user || !pass) return carryOn(); // lock is off

  const url = new URL(request.url);
  if (OPEN.includes(url.pathname)) return carryOn();

  // Keep search engines out while the site is locked.
  if (url.pathname === '/robots.txt') {
    return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }

  // A visitor who has already typed the password carries this pass in a cookie. It changes whenever the
  // username or password changes, so changing either one signs everybody out.
  const ticket = crypto.createHmac('sha256', `${user}\n${pass}`).update('havan-prabha-site-lock').digest('hex');
  const cookies = request.headers.get('cookie') || '';
  const got = cookies.split(';').map(c => c.trim()).find(c => c.startsWith('hp_lock='));
  if (got && same(got.slice(8), ticket)) return carryOn();

  const header = request.headers.get('authorization') || '';
  if (header.startsWith('Basic ')) {
    let typed = '';
    try { typed = Buffer.from(header.slice(6), 'base64').toString('utf8'); } catch { /* not valid */ }
    const cut = typed.indexOf(':');
    if (cut > -1 && same(typed.slice(0, cut), user) && same(typed.slice(cut + 1), pass)) {
      const cookie = `hp_lock=${ticket}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`;
      // Page loads: hand over the cookie and reload the same address. Other requests just carry on.
      if (request.method === 'GET' && !url.pathname.startsWith('/api/')) {
        return new Response(null, { status: 302, headers: { location: url.pathname + url.search, 'set-cookie': cookie, 'cache-control': 'no-store' } });
      }
      return carryOn();
    }
  }

  return new Response(
    '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Private</title>' +
    '<body style="font:17px/1.5 -apple-system,Segoe UI,sans-serif;text-align:center;padding:15vh 20px;color:#3a1406">' +
    '<h1 style="font-size:28px">Havan Prabha</h1><p>This website is being built and is private for now.<br>Reload the page to enter the username and password.</p>',
    {
      status: 401,
      headers: {
        'www-authenticate': 'Basic realm="Havan Prabha (private)", charset="UTF-8"',
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex, nofollow'
      }
    }
  );
}
