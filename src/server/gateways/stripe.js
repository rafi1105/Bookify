import Stripe from 'stripe';

export const method = 'STRIPE';
export const label = 'Visa, Mastercard and other cards';

export function configured() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function client() {
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

// Find what Stripe knows about a reference (used when the webhook never arrived).
export async function lookup(reference) {
  if (!/^[A-Z0-9-]{4,40}$/i.test(reference)) return { state: 'pending' };
  const found = await client().paymentIntents.search({ query: `metadata['reference']:'${reference}'`, limit: 5 });
  const done = found.data.find((p) => p.status === 'succeeded');
  if (done) {
    return { state: 'paid', verified: { reference, amount: done.amount_received / 100, currency: String(done.currency).toUpperCase(), transaction: done.id, payload: { id: done.id, via: 'reconcile' } } };
  }
  if (found.data.length && found.data.every((p) => p.status === 'canceled')) return { state: 'failed' };
  return { state: 'pending' };
}

export async function createCheckout({ reference, amount, booking, siteUrl, expiresAt }) {
  const expires = Math.max(Math.floor(new Date(expiresAt).getTime() / 1000), Math.floor(Date.now() / 1000) + 1800);
  const session = await client().checkout.sessions.create({
    mode: 'payment',
    client_reference_id: reference,
    customer_email: booking.contact_email,
    line_items: [{
      quantity: 1,
      price_data: { currency: 'bdt', unit_amount: Math.round(amount * 100), product_data: { name: `Bus ticket ${booking.pnr}` } },
    }],
    metadata: { reference, booking: booking.id },
    // Lets reconciliation find the payment by reference if the webhook is lost.
    payment_intent_data: { metadata: { reference } },
    success_url: `${siteUrl}/bookings/${booking.id}?paid=1`,
    cancel_url: `${siteUrl}/checkout/${booking.id}`,
    expires_at: Math.min(expires, Math.floor(Date.now() / 1000) + 86000),
  });
  return { url: session.url };
}
