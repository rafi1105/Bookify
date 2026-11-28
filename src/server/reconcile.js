import { db, unwrap } from './db.js';
import * as sslcommerz from './gateways/sslcommerz.js';
import * as stripe from './gateways/stripe.js';

const ADAPTERS = { SSLCOMMERZ: sslcommerz, STRIPE: stripe };

// Settle payments whose IPN or webhook never reached us. For every payment still INITIATED after a few
// minutes, ask the gateway: confirm the booking if it was paid (bk_confirm_payment re-checks amount and
// currency and is idempotent), mark it failed if the gateway says so, leave it alone if undecided.
// `adapters` is injectable for tests.
export async function reconcilePayments({ adapters = ADAPTERS, minAgeMinutes = 5, limit = 25 } = {}) {
  const stale = unwrap(await db().rpc('bk_stale_payments', { p_min_age_minutes: minAgeMinutes, p_limit: limit }));
  const summary = { checked: stale.length, confirmed: 0, failed: 0, pending: 0, errors: 0 };
  for (const p of stale) {
    const adapter = adapters[p.method];
    if (!adapter?.lookup || (adapter.configured && !adapter.configured())) { summary.pending += 1; continue; }
    try {
      const result = await adapter.lookup(p.reference);
      if (result.state === 'paid') {
        const v = result.verified;
        unwrap(await db().rpc('bk_confirm_payment', {
          p_reference: v.reference, p_amount: v.amount, p_currency: v.currency, p_transaction: v.transaction, p_payload: v.payload,
        }));
        summary.confirmed += 1;
      } else if (result.state === 'failed') {
        unwrap(await db().rpc('bk_fail_payment', { p_reference: p.reference, p_payload: { via: 'reconcile' } }));
        summary.failed += 1;
      } else {
        summary.pending += 1;
      }
    } catch (error) {
      summary.errors += 1;
      console.error('Payment reconciliation failed for', p.reference, error.message);
    }
  }
  return summary;
}

// Housekeeping that pg_cron normally does; harmless to run twice.
export async function housekeeping() {
  const out = {};
  for (const fn of ['bk_prune_rate_limits', 'bk_prune_positions']) {
    try { out[fn] = unwrap(await db().rpc(fn)); } catch (error) { out[fn] = `skipped: ${error.message}`; }
  }
  return out;
}
