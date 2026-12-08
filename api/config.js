// Public settings the website needs in the browser. Nothing secret is sent here.
import { env, json, paymentMode, publishableKey } from './_lib.js';

export function GET() {
  return json({
    supabaseUrl: env('SUPABASE_URL') || null,
    supabaseKey: publishableKey() || null,
    paymentMode: paymentMode(),
    razorpayKeyId: env('RAZORPAY_KEY_ID') || null,
    phoneSignIn: env('PHONE_SIGN_IN').toLowerCase() === 'on'
  });
}
