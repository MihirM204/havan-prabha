# Havan Prabha website (version 2)

The shop for Havan Prabha, a brand of Mika Enterprises Private Limited.

## What is in this folder

- `public/index.html` is the whole website: every page, the bag, checkout, sign in, your orders, the shop team page (`/#admin`) and the setup check (`/#setup`).
- `public/vendor/supabase.js` is the sign in and database library the page uses. Do not edit it.
- `api/` holds the small server functions Vercel runs: creating an order, confirming a Razorpay payment, the optional Razorpay webhook, and the setup check.
- `middleware.js` is the development lock. It must stay at the top level, next to `package.json`.
- `supabase-setup.sql` creates the database tables. Run it once in Supabase > SQL Editor. It is safe to run again.

Upload everything in this folder to the top level of the GitHub repository, so that `api`, `public`, `middleware.js`, `package.json` and `vercel.json` sit at the top.

## Settings (Vercel > Project > Settings > Environment Variables)

| Name | What it is |
| --- | --- |
| `SUPABASE_URL` | Supabase > Project Settings > API > Project URL, like `https://abcdefgh.supabase.co`. Required. |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase > Project Settings > API Keys > Publishable key (starts with `sb_publishable_`). Required. |
| `SUPABASE_SECRET_KEY` | Supabase > Project Settings > API Keys > Secret key (starts with `sb_secret_`). Required. |
| `RAZORPAY_KEY_ID` | Razorpay key id. `rzp_test_...` while testing, `rzp_live_...` once approved. |
| `RAZORPAY_KEY_SECRET` | The key secret that came with that key id. |
| `RAZORPAY_WEBHOOK_SECRET` | Optional. The secret you type when adding the webhook `https://havanprabha.com/api/razorpay-webhook` in Razorpay. |
| `SITE_USERNAME` and `SITE_PASSWORD` | Optional. While both are set, the whole site asks for this username and password (see `middleware.js`). Delete them to open the site to everyone. |
| `PHONE_SIGN_IN` | Optional. Set to `on` once an SMS provider is connected in Supabase, to sign in with a mobile OTP instead of an email code. |

After changing any of these, redeploy (Vercel > Deployments > the latest one > Redeploy).

Never put these keys in a file in this folder or in a chat. They only go into Vercel.

## Day to day

- Prices and pack sizes: Supabase > Table Editor > `products`. Set `active` to false to hide a product.
- Delivery charge: Supabase > Table Editor > `settings`. `delivery_charge` in rupees (0 = free, empty = "To be confirmed"). `free_delivery_above` gives free delivery from that order value.
- Orders: sign in on the site with an email listed in the `admins` table, then open Manage orders.
- Something not working: open `/#setup` on the site. It says what is connected and what needs attention.
