import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyMessage, extractEntities } from '../src/lib/assistant/nlp.js';

test('extractEntities detects origin, destination, bus type, people and days', () => {
  const e1 = extractEntities("Dhaka to Cox's Bazar AC bus price tomorrow");
  assert.equal(e1.from, 'Dhaka');
  assert.equal(e1.to, "Cox's Bazar");
  assert.equal(e1.busType, 'AC');

  const e2 = extractEntities('Rajshahi theke Tangail vara koto');
  assert.equal(e2.from, 'Rajshahi');
  assert.equal(e2.to, 'Tangail');

  const e3 = extractEntities('Custom vacation charter for 40 people for 3 days');
  assert.equal(e3.passengers, 40);
  assert.equal(e3.days, 3);
});

test('classifyMessage accurately classifies English and Banglish intents via TF-IDF', () => {
  assert.equal(classifyMessage('how to book a ticket with bkash').intent, 'BOOK_TICKET');
  assert.equal(classifyMessage('ticket kivabe book korbo').intent, 'BOOK_TICKET');
  assert.equal(classifyMessage("Dhaka to Cox's Bazar price").intent, 'ROUTE_PRICE');
  assert.equal(classifyMessage('best shortest path Rajshahi to Tangail').intent, 'BEST_PATH');
  assert.equal(classifyMessage('any active promo code offers discount').intent, 'OFFERS');
  assert.equal(classifyMessage('which time has least traffic jam').intent, 'TRAFFIC_TIME');
  assert.equal(classifyMessage('rent a full bus for custom vacation tour').intent, 'CHARTER_TRIP');
  assert.equal(classifyMessage('how to cancel ticket and get refund').intent, 'CANCEL_REFUND');
  assert.equal(classifyMessage('where is my bus live map tracking').intent, 'LIVE_TRACKING');
});

test('classifyMessage includes confidence score and method metadata', () => {
  const res = classifyMessage('Dhaka to Sylhet fare');
  assert.equal(res.method, 'TF-IDF + Cosine Similarity');
  assert.ok(res.confidence >= 40 && res.confidence <= 99);
  assert.ok(Array.isArray(res.topCandidates) && res.topCandidates.length > 0);
});
