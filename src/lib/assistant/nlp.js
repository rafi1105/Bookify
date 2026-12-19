// Local NLP engine for the Bookify Passenger Support Assistant.
// Uses TF-IDF weighting + Cosine Similarity for intent classification and
// rule-based Named Entity Recognition (NER) for English & Banglish queries.
// Runs 100% locally with zero external LLM API tokens required.
import { PLACES } from '../map/places.js';
import { dhakaToday, addDays } from '../format.js';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'am', 'be', 'do', 'does', 'can', 'could', 'would', 'should',
  'will', 'i', 'me', 'my', 'we', 'our', 'you', 'your', 'it', 'this', 'that', 'on', 'in', 'at',
  'for', 'of', 'with', 'and', 'or', 'please', 'pls', 'hi', 'hey', 'hello', 'want', 'need',
  'tell', 'give', 'show', 'me', 'ami', 'amar', 'amake', 'chai', 'hobe', 'korte', 'ki', 'e',
]);

// Canonical city list for NER (sorted longest-first so "cox's bazar" beats "cox").
const CITY_NAMES = Object.keys(PLACES)
  .filter((k) => k.length >= 3)
  .sort((a, b) => b.length - a.length);

function titleCase(s) {
  return String(s || '')
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

// Intent training corpus (English + Banglish phrases).
export const INTENT_CORPUS = [
  {
    intent: 'BOOK_TICKET',
    samples: [
      'how to book a ticket',
      'how do i buy bus ticket',
      'steps to book seat and pay',
      'ticket booking process bkash nagad card',
      'seat lock 10 minutes payment checkout',
      'select seats and confirm booking',
      'ticket kivabe book korbo',
      'bus ticket kinte chai',
      'payment options bkash sslcommerz',
    ],
  },
  {
    intent: 'ROUTE_PRICE',
    samples: [
      'what is the ticket price fare cost',
      'how much is the bus fare',
      'price from dhaka to chattogram',
      'fare between rajshahi and tangail',
      'vara koto bhara koto ticket price',
      'cheapest ticket fare cost',
      'dhaka to coxs bazar price',
      'ticket rate per seat',
    ],
  },
  {
    intent: 'BEST_PATH',
    samples: [
      'which is the shortest path route',
      'best way to go between cities',
      'direct vs via bus comparison',
      'fastest route shortest journey',
      'stoppage intermediate district route',
      'which bus takes the shortest time',
      'kon rasta shobcheye bhalo shortest',
      'via route comparison map',
      'perfect path to travel',
    ],
  },
  {
    intent: 'OFFERS',
    samples: [
      'any active offers promo code discount',
      'best offer coupon deal available',
      'how to apply promo code',
      'save money cheapest offer buses',
      'special discount offer today',
      'kon offer ache promo code',
      'char ba discount ache',
    ],
  },
  {
    intent: 'TRAFFIC_TIME',
    samples: [
      'which time has least traffic jam',
      'best time to travel today',
      'highway traffic forecast delay',
      'is there heavy traffic right now',
      'avoid jam best departure window',
      'kokhon ber hole traffic kom thakbe',
      'jam kemon ache rasta delay',
    ],
  },
  {
    intent: 'CHARTER_TRIP',
    samples: [
      'custom vacation trip charter full bus',
      'rent hire reserve a whole bus for group',
      'family tour picnic office trip bus price',
      'charter bus total trip price quote',
      'discuss itinerary with vendor operator',
      'full bus bhara kora jabe tour vacation',
      'custom trip booking cost per day',
    ],
  },
  {
    intent: 'CANCEL_REFUND',
    samples: [
      'how to cancel ticket and get refund',
      'cancellation policy money back',
      'manage booking reschedule change trip',
      'lost ticket download qr invoice',
      'ticket cancel korbo refund pabo',
      'booking change ba cancel rule',
    ],
  },
  {
    intent: 'AMENITIES',
    samples: [
      'bus amenities wifi charging port water snacks',
      'ac non ac sleeper reclining seats',
      'filter buses with most amenities',
      'luxury coach features facilities',
      'kon bus e wifi ac ache',
    ],
  },
  {
    intent: 'LIVE_TRACKING',
    samples: [
      'where is my bus live map tracking',
      '10 minute stop dwell delay status',
      'accident breakdown late bus alert',
      'expected arrival time eta countdown',
      'bus kothay ache live location',
    ],
  },
  {
    intent: 'GREETING',
    samples: [
      'hi hello hey salam assalamualaikum',
      'help me what can you do',
      'start assistant support',
      'good morning evening',
    ],
  },
];

// Build IDF table and pre-computed TF-IDF document vectors once at module load.
const DOCS = INTENT_CORPUS.flatMap((group) =>
  group.samples.map((text) => ({ intent: group.intent, tokens: tokenize(text) }))
);

const DF = new Map();
for (const doc of DOCS) {
  for (const t of new Set(doc.tokens)) DF.set(t, (DF.get(t) || 0) + 1);
}

const N = DOCS.length;
const idf = (term) => Math.log((N + 1) / ((DF.get(term) || 0) + 1)) + 1;

function tfidfVector(tokens) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  const vec = new Map();
  let norm2 = 0;
  for (const [t, c] of tf) {
    const w = (1 + Math.log(c)) * idf(t);
    vec.set(t, w);
    norm2 += w * w;
  }
  return { vec, norm: Math.sqrt(norm2) || 1 };
}

const DOC_VECS = DOCS.map((d) => ({ intent: d.intent, ...tfidfVector(d.tokens) }));

function cosine(a, b) {
  let dot = 0;
  for (const [t, w] of a.vec) {
    const bw = b.vec.get(t);
    if (bw) dot += w * bw;
  }
  return dot / (a.norm * b.norm);
}

// Extract structured entities (origin, destination, busType, date, people, days).
export function extractEntities(message) {
  const lower = String(message || '').toLowerCase().replace(/’/g, "'");
  const normalized = lower.replace(/coxs bazar/g, "cox's bazar").replace(/coxbazar/g, "cox's bazar");

  let from = null;
  let to = null;

  // Pattern 1: explicit "X to Y" or "X theke Y" or "X -> Y"
  const pairMatch = normalized.match(/\b([a-z' ]{3,22}?)\s+(?:to|theke|->|→|-)\s+([a-z' ]{3,22})\b/);
  if (pairMatch) {
    const left = pairMatch[1].replace(/^(from|going|go|travel|travelling|between|bus|fare|price|path|route)\s+/g, '').trim();
    const right = pairMatch[2].replace(/\s+(price|fare|cost|bus|buses|route|path|ticket|tickets|vara|bhara|koto|today|tomorrow|please).*$/g, '').trim();
    const lf = CITY_NAMES.find((c) => left.endsWith(c) || left === c);
    const rt = CITY_NAMES.find((c) => right.startsWith(c) || right === c);
    if (lf && rt && lf !== rt) {
      from = titleCase(lf);
      to = titleCase(rt);
    }
  }

  // Pattern 2: scan for any two distinct city names in order of appearance
  if (!from || !to) {
    const hits = [];
    for (const c of CITY_NAMES) {
      const idx = normalized.indexOf(c);
      if (idx >= 0 && !hits.some((h) => idx >= h.start && idx < h.end)) {
        hits.push({ name: titleCase(c), start: idx, end: idx + c.length });
      }
    }
    hits.sort((a, b) => a.start - b.start);
    if (hits.length >= 2) {
      from = hits[0].name;
      to = hits[1].name;
    } else if (hits.length === 1) {
      to = hits[0].name;
    }
  }

  let busType = null;
  if (/\bsleeper\b/.test(normalized)) busType = 'SLEEPER';
  else if (/\bnon[\s-]?ac\b/.test(normalized)) busType = 'NON_AC';
  else if (/\bac\b/.test(normalized)) busType = 'AC';

  let date = dhakaToday();
  if (/\btomorrow|agamikal|kal\b/.test(normalized)) date = addDays(date, 1);
  else {
    const iso = normalized.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (iso) date = iso[1];
  }

  const peopleMatch = normalized.match(/\b(\d{1,3})\s*(?:people|persons|passengers|seats|jon|members|guests)\b/);
  const daysMatch = normalized.match(/\b(\d{1,2})\s*(?:day|days|din)\b/);

  return {
    from,
    to,
    busType,
    date,
    passengers: peopleMatch ? Number(peopleMatch[1]) : null,
    days: daysMatch ? Number(daysMatch[1]) : null,
  };
}

// Classify user query using TF-IDF + Cosine Similarity + entity-aware boosting.
export function classifyMessage(message) {
  const tokens = tokenize(message);
  const entities = extractEntities(message);
  const qVec = tfidfVector(tokens);

  // Aggregate max similarity per intent.
  const bestByIntent = new Map();
  for (const d of DOC_VECS) {
    const sim = cosine(qVec, d);
    const prev = bestByIntent.get(d.intent) || 0;
    if (sim > prev) bestByIntent.set(d.intent, sim);
  }

  // Light entity-aware prior boost (keeps NLP explainable and sharp for short queries).
  const lower = String(message || '').toLowerCase();
  if (entities.from && entities.to) {
    if (/path|route|short|way|via|direct|fast|compare|corridor/.test(lower)) {
      bestByIntent.set('BEST_PATH', Math.max(bestByIntent.get('BEST_PATH') || 0, 0.72));
    } else if (/traffic|jam|time|when|delay/.test(lower)) {
      bestByIntent.set('TRAFFIC_TIME', Math.max(bestByIntent.get('TRAFFIC_TIME') || 0, 0.7));
    } else if (/charter|vacation|tour|picnic|rent|hire|group/.test(lower)) {
      bestByIntent.set('CHARTER_TRIP', Math.max(bestByIntent.get('CHARTER_TRIP') || 0, 0.72));
    } else {
      bestByIntent.set('ROUTE_PRICE', Math.max(bestByIntent.get('ROUTE_PRICE') || 0, 0.65));
    }
  }
  if (/offer|promo|discount|coupon|deal|char/.test(lower)) {
    bestByIntent.set('OFFERS', Math.max(bestByIntent.get('OFFERS') || 0, 0.75));
  }

  const ranked = [...bestByIntent.entries()]
    .map(([intent, score]) => ({ intent, score: Number(score.toFixed(3)) }))
    .sort((a, b) => b.score - a.score);

  const top = ranked[0] || { intent: 'GREETING', score: 0 };
  const intent = top.score < 0.14 ? 'HELP' : top.intent;
  const confidence = Math.min(99, Math.round(top.score * 100));

  return {
    intent,
    confidence,
    method: 'TF-IDF + Cosine Similarity',
    entities,
    topCandidates: ranked.slice(0, 3),
  };
}
