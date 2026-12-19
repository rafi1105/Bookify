// Local AI Passenger Support & Recommendation API.
// Combines TF-IDF + Cosine Similarity intent classification with live Bookify data
// (routes, highway corridors, simulated traffic forecasts, promo offers, charter quotes).
import { route, HttpError } from '../../src/server/http.js';
import { db } from '../../src/server/db.js';
import { classifyMessage } from '../../src/lib/assistant/nlp.js';
import { districtsAlongRoute, STOP_DWELL_MIN } from '../../src/lib/map/corridors.js';
import { buildTrafficAdvisory, estimateRouteKm } from '../../src/lib/trafficAdvisor.js';
import { DEFAULT_DAILY_RATE } from '../../src/lib/charter.js';
import { dhakaToday, formatBDT } from '../../src/lib/format.js';

async function loadActiveOffers() {
  try {
    const nowIso = new Date().toISOString();
    const { data } = await db()
      .from('promo_codes')
      .select('code, discount_type, discount_value, min_amount, valid_until')
      .eq('is_active', true)
      .or(`valid_until.is.null,valid_until.gt.${nowIso}`)
      .limit(5);
    return (data || []).map((o) => ({
      code: o.code,
      label: String(o.discount_type || '').toUpperCase().includes('PERC')
        ? `${o.discount_value}% off`
        : `${formatBDT(o.discount_value)} off`,
      minAmount: Number(o.min_amount || 0),
    }));
  } catch {
    return [];
  }
}

async function loadRouteFareStats(from, to) {
  try {
    const { data } = await db()
      .from('routes')
      .select('id, origin, destination, base_fare, distance_km, estimated_duration_min')
      .ilike('origin', from)
      .ilike('destination', to)
      .limit(5);
    if (!data?.length) return null;
    const fares = data.map((r) => Number(r.base_fare || 0)).filter((f) => f > 0);
    return {
      minFare: fares.length ? Math.round(Math.min(...fares)) : null,
      maxFare: fares.length ? Math.round(Math.max(...fares)) : null,
      distanceKm: data[0].distance_km ? Math.round(Number(data[0].distance_km)) : null,
      durationMin: data[0].estimated_duration_min ? Math.round(Number(data[0].estimated_duration_min)) : null,
    };
  } catch {
    return null;
  }
}

const DEFAULT_SUGGESTIONS = [
  'How to book a ticket?',
  'Dhaka to Cox\'s Bazar price',
  'Best path Rajshahi to Tangail',
  'Any active promo offers?',
  'Best time with least traffic',
  'Custom vacation charter price',
];

export default route({
  POST: async (req) => {
    const message = String(req.body?.message || '').trim();
    if (!message) throw new HttpError(400, 'Please type a question.');

    const fallbackFrom = req.body?.from || null;
    const fallbackTo = req.body?.to || null;
    const cls = classifyMessage(message);
    const from = cls.entities.from || fallbackFrom || 'Dhaka';
    const to = cls.entities.to || fallbackTo || null;
    const date = cls.entities.date || dhakaToday();

    let reply = '';
    let actions = [];
    let suggestions = DEFAULT_SUGGESTIONS.slice(0, 4);

    if (cls.intent === 'BOOK_TICKET') {
      reply = [
        'Booking on Bookify takes 4 quick steps:',
        '1. Search your **From**, **To**, and **Date** on the home page.',
        '2. Filter by **Offers**, **Amenities** (Wi-Fi, AC, Charging), or **Least traffic**.',
        '3. Pick your seat(s) — Bookify holds them atomically for **10 minutes** so nobody else can take them.',
        '4. Pay via **bKash, Nagad, SSLCommerz, or Card** to get your instant QR e-ticket.',
      ].join('\n');
      actions = [{ label: 'Book a ticket', href: '/' }];
      suggestions = ['Any active promo offers?', 'Cancel & refund policy', 'Best time with least traffic'];
    } else if (cls.intent === 'OFFERS') {
      const offers = await loadActiveOffers();
      if (offers.length) {
        const list = offers.map((o) => `• **${o.code}** — ${o.label}${o.minAmount > 0 ? ` (min ${formatBDT(o.minAmount)})` : ''}`).join('\n');
        reply = `Here are the active promo codes you can apply at checkout:\n${list}\n\nYou can also filter **"Special offers only"** in search results to spot discounted fares first.`;
      } else {
        reply = 'To find discounted fares today, search your route and tick **"Special offers only"** in Filters — buses priced below the approved route ceiling show a **% off** badge automatically.';
      }
      actions = [{ label: 'Search offers', href: to ? `/search?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&date=${date}` : '/' }];
      suggestions = ['Dhaka to Rajshahi price', 'Best amenities buses', 'How to book a ticket?'];
    } else if (cls.intent === 'ROUTE_PRICE') {
      if (to) {
        const stats = await loadRouteFareStats(from, to);
        const km = stats?.distanceKm || estimateRouteKm(from, to);
        const stops = districtsAlongRoute(from, to);
        const estLow = stats?.minFare || Math.round(km * 2.1);
        const estHigh = stats?.maxFare || Math.round(km * 4.4);
        reply = [
          `**${from} → ${to}** (~${km} km):`,
          stats?.minFare
            ? `• Listed base fares: **${formatBDT(estLow)} – ${formatBDT(estHigh)}** per seat.`
            : `• Estimated fare range: **${formatBDT(estLow)} – ${formatBDT(estHigh)}** per seat (km-based Non-AC to AC/Sleeper).`,
          stops.length ? `• Intermediate stops (${STOP_DWELL_MIN} min each): ${stops.join(' → ')}.` : '• Direct highway corridor available.',
          'Tap below to see live seats, offers, and exact partial-route discounts.',
        ].join('\n');
        actions = [
          { label: `View ${from} → ${to} buses`, href: `/search?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&date=${date}` },
        ];
        suggestions = [`Best path ${from} to ${to}`, `Traffic forecast ${from} to ${to}`, 'Any active promo offers?'];
      } else {
        reply = 'Tell me both cities — for example, **"Dhaka to Cox\'s Bazar price"** or **"Rajshahi to Tangail fare"** — and I will check the distance, stops, and fare range.';
        suggestions = ['Dhaka to Cox\'s Bazar price', 'Rajshahi to Tangail fare', 'Dhaka to Sylhet price'];
      }
    } else if (cls.intent === 'BEST_PATH') {
      const targetTo = to || 'Tangail';
      const targetFrom = cls.entities.from ? from : (targetTo === 'Tangail' ? 'Bogura' : 'Dhaka');
      const km = estimateRouteKm(targetFrom, targetTo);
      const stops = districtsAlongRoute(targetFrom, targetTo);
      reply = [
        `For **${targetFrom} → ${targetTo}** (~${km} km):`,
        stops.length
          ? `• Highway corridor stops: **${targetFrom} → ${stops.join(' → ')} → ${targetTo}** (${STOP_DWELL_MIN} min mandatory stop at each district).`
          : `• Direct corridor: **${targetFrom} → ${targetTo}**.`,
        '• On the search results map, Bookify automatically compares **direct buses vs. longer "Via" coaches** (e.g., Rangpur or Rajshahi buses passing through) and highlights **Shortest & cheapest** with proportional km-based fares.',
      ].join('\n');
      actions = [
        { label: `Compare routes on map`, href: `/search?from=${encodeURIComponent(targetFrom)}&to=${encodeURIComponent(targetTo)}&date=${date}` },
      ];
      suggestions = [`Traffic forecast ${targetFrom} to ${targetTo}`, `${targetFrom} to ${targetTo} price`, 'How to book a ticket?'];
    } else if (cls.intent === 'TRAFFIC_TIME') {
      const targetTo = to || 'Rajshahi';
      const advisory = buildTrafficAdvisory({ origin: from, destination: targetTo, date, avgDurationMin: 300 });
      const rows = advisory.windows.map((w) => `• **${w.short}**: ${w.level.toUpperCase()} (~+${w.delayMin} min est. delay)`).join('\n');
      reply = [
        `Simulated highway traffic forecast for **${from} → ${targetTo}** (${date}):`,
        rows,
        `\n**Best window:** ${advisory.bestWindowLabel}. Same simulation powers the Live Map, Vendor Alerts, and Admin Alerts.`,
      ].join('\n');
      actions = [
        { label: 'See least-traffic buses', href: `/search?from=${encodeURIComponent(from)}&to=${encodeURIComponent(targetTo)}&date=${date}` },
      ];
      suggestions = ['Where is my bus live?', `${from} to ${targetTo} price`, 'How to book a ticket?'];
    } else if (cls.intent === 'CHARTER_TRIP') {
      const days = cls.entities.days || 2;
      const busType = cls.entities.busType || 'AC';
      const rate = DEFAULT_DAILY_RATE[busType] || 18000;
      const total = rate * days;
      reply = [
        `You can request a **full private bus** for custom vacations, family tours, or office trips!`,
        `• Estimated **${days}-day ${busType}** charter: **${formatBDT(total)}** (${formatBDT(rate)}/day base rate).`,
        '• Browse operators, submit your itinerary, **discuss & negotiate the quote directly with the vendor**, and confirm once agreed.',
      ].join('\n');
      actions = [{ label: 'Request custom charter', href: to ? `/charter?to=${encodeURIComponent(to)}&startDate=${date}` : '/charter' }];
      suggestions = ['How to book a ticket?', 'Bus amenities available', 'Any active promo offers?'];
    } else if (cls.intent === 'CANCEL_REFUND') {
      reply = [
        'Manage, cancel, or download your QR ticket & PDF invoice anytime from **Manage booking**:',
        '• Paid tickets can be cancelled before departure according to the operator refund rule.',
        '• If an operator cancels a trip (e.g., severe accident/breakdown), passengers are entitled to a **full refund**.',
        '• Need to change seats or time? Open your booking reference to check eligibility.',
      ].join('\n');
      actions = [{ label: 'Manage booking', href: '/bookings' }];
      suggestions = ['Where is my bus live?', 'How to book a ticket?', 'Any active promo offers?'];
    } else if (cls.intent === 'AMENITIES') {
      reply = [
        'Bookify ranks and lets you filter coaches by **Amenities**:',
        '• **AC / Non-AC / Sleeper** classes',
        '• **Wi-Fi**, **Charging port**, **Water bottle**, **Snacks**, and **Reclining seats**',
        'Use the quick filter chips above search results to find the most comfortable coach with active offers.',
      ].join('\n');
      actions = [{ label: 'Browse buses', href: '/routes' }];
      suggestions = ['Any active promo offers?', 'Custom vacation charter price', 'How to book a ticket?'];
    } else if (cls.intent === 'LIVE_TRACKING') {
      reply = [
        'Every active bus on Bookify runs on a **synchronized real-time clock**:',
        '• Every bus waits **10 simulated minutes** unconditionally at each intermediate district stoppage flag.',
        '• Simulated highway jams & reported accidents/breakdowns show the **exact same ETA & delay** to Passengers, Operators, and Admins.',
        '• Operators can absorb short delays using turnaround break time or swap in a standby bus.',
      ].join('\n');
      actions = [{ label: 'Explore routes', href: '/routes' }];
      suggestions = ['Best time with least traffic', 'Best path Rajshahi to Tangail', 'Cancel & refund policy'];
    } else {
      reply = [
        'I did not quite catch that — here is what I can help you with right away:',
        '• **Ticket prices & routes** — e.g., Dhaka to Cox\'s Bazar price',
        '• **Shortest / cheapest path** — e.g., Best path Rajshahi to Tangail',
        '• **Traffic forecast & best departure time**',
        '• **Active promo offers & custom vacation charters**',
      ].join('\n');
      suggestions = DEFAULT_SUGGESTIONS.slice(0, 4);
    }

    return {
      reply,
      intent: cls.intent,
      confidence: cls.confidence,
      method: cls.method,
      entities: cls.entities,
      topCandidates: cls.topCandidates,
      actions,
      suggestions,
    };
  },
});
