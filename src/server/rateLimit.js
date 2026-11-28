import { db } from './db.js';
import { HttpError } from './http.js';

// Caller address. Vercel and most proxies put the real client first in x-forwarded-for.
export function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

// Fixed-window limiter stored in Postgres (bk_rate_hit). Throws HTTP 429 when the bucket is over its
// limit. It fails open: if the database call itself breaks, the request is allowed and the error logged,
// so a limiter outage never takes bookings down.
export async function rateLimit(req, name, { limit, windowSeconds, key } = {}) {
  const who = key || clientIp(req);
  let allowed = true;
  try {
    const { data, error } = await db().rpc('bk_rate_hit', { p_bucket: `${name}:${who}`, p_limit: limit, p_window_seconds: windowSeconds });
    if (error) throw new Error(error.message);
    allowed = data !== false;
  } catch (error) {
    console.error('Rate limiter unavailable', error.message);
  }
  if (!allowed) throw new HttpError(429, 'Too many requests. Please wait a few minutes and try again.');
}
