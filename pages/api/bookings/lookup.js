import { route, text } from '../../../src/server/http.js';
import { loadBooking } from '../../../src/server/bookings.js';
import { rateLimit } from '../../../src/server/rateLimit.js';

// Guest lookup: PNR + the mobile number used at booking. View and print only.
export default route({
  async POST(req) {
    // Brute-force guard: per caller, and per PNR so a botnet cannot guess one phone number.
    await rateLimit(req, 'lookup-ip', { limit: 15, windowSeconds: 600 });
    const pnr = text(req.body?.pnr, { min: 6, max: 12, label: 'PNR' });
    const phone = text(req.body?.phone, { min: 10, max: 16, label: 'Mobile number' });
    await rateLimit(req, 'lookup-pnr', { limit: 8, windowSeconds: 3600, key: pnr.toUpperCase() });
    const booking = await loadBooking({ pnr, phone });
    return booking;
  },
});
