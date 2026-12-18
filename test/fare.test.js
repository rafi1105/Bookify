import test from 'node:test';
import assert from 'node:assert/strict';
import { stopPositions, segmentFare, rankOptions } from '../src/lib/fare.js';

const stops = ['Dhaka', 'Tangail', 'Sirajganj', 'Bogura'];

test('stop positions grow along the route and unknown stops are null', () => {
  const p = stopPositions(stops.concat('Nowhereville'));
  assert.equal(p[0].km, 0);
  assert.ok(p[1].km > 0 && p[2].km > p[1].km && p[3].km > p[2].km);
  assert.equal(p[4].km, null);
});

test('segment fare is the full fare x segment km / total km, kept as a decimal', () => {
  const full = segmentFare({ fare: 800, stops, board: 'Dhaka', drop: 'Bogura' });
  assert.equal(full.fare, 800);
  const part = segmentFare({ fare: 800, stops, board: 'Dhaka', drop: 'Tangail' });
  assert.ok(part.fare > 0 && part.fare < 800);
  assert.equal(part.fare, 800 * part.km / full.km);
  const rest = segmentFare({ fare: 800, stops, board: 'Tangail', drop: 'Bogura' });
  assert.ok(Math.abs(part.fare + rest.fare - 800) < 1e-9);
});

test('reversed, same or unknown stops give no fare', () => {
  assert.equal(segmentFare({ fare: 800, stops, board: 'Tangail', drop: 'Dhaka' }), null);
  assert.equal(segmentFare({ fare: 800, stops, board: 'Tangail', drop: 'Tangail' }), null);
  assert.equal(segmentFare({ fare: 800, stops, board: 'Dhaka', drop: 'Mars' }), null);
});

test('an admin-approved stop fare replaces the proportional value', () => {
  const approved = { Tangail: 300 };
  const part = segmentFare({ fare: 800, stops, board: 'Dhaka', drop: 'Tangail', approved });
  assert.equal(part.fare, 300);
  const rest = segmentFare({ fare: 800, stops, board: 'Tangail', drop: 'Bogura', approved });
  assert.equal(rest.fare, 500);
});

test('options are ranked with cheapest and fastest badges and a saving versus the dearest', () => {
  const out = rankOptions([
    { id: 'a', fare: 320, duration_min: 150 },
    { id: 'b', fare: 400.5, duration_min: 120 },
    { id: 'c', fare: null, duration_min: 90 },
  ]);
  assert.deepEqual(out.map((o) => o.id), ['a', 'b']);
  assert.deepEqual(out[0].badges, ['cheapest']);
  assert.deepEqual(out[1].badges, ['fastest']);
  assert.equal(out[0].saving, 80.5);
  assert.equal(out[1].saving, 0);
});

import { buildStops, legPrice } from '../src/lib/fare.js';

test('unplaceable boarding counters count as the start city; the start city leads the list', () => {
  const stops = buildStops('Dhaka', [
    { stop_name: 'Bogura', stop_type: 'DROPPING', sequence_order: 4 },
    { stop_name: 'Gabtoli', stop_type: 'BOARDING', sequence_order: 1 },
    { stop_name: 'Savar', stop_type: 'BOARDING', sequence_order: 2 },
    { stop_name: 'Rangpur Terminal', stop_type: 'DROPPING', sequence_order: 5 },
  ]);
  assert.deepEqual(stops, ['Dhaka', 'Dhaka', 'Savar', 'Bogura', 'Rangpur Terminal']);
  const full = legPrice({ tripFare: 1000, stops, board: 'Dhaka', drop: 'Rangpur Terminal' });
  assert.equal(full.fare, 1000);
  const mid = legPrice({ tripFare: 1000, stops, board: 'Savar', drop: 'Bogura' });
  assert.ok(mid.fare > 0 && mid.fare < 1000);
  assert.ok(mid.km < full.km);
});

test('a leg is never priced above the trip fare and an unmeasurable leg is null', () => {
  const stops = ['Dhaka', 'Tangail', 'Bogura'];
  assert.equal(legPrice({ tripFare: 500, stops, board: 'Dhaka', drop: 'Tangail', approved: { Tangail: 900 } }).fare, 500);
  assert.equal(legPrice({ tripFare: 500, stops, board: 'Dhaka', drop: 'Mars' }), null);
});

test('an approved stop fare scales with a trip published cheaper than the route fare; odd approvals fall back to distance', () => {
  const stops = ['Dhaka', 'Tangail', 'Bogura'];
  // Route fare 1000, approved fare to Tangail 400; the trip is published at 600.
  assert.equal(legPrice({ tripFare: 600, routeFare: 1000, stops, board: 'Dhaka', drop: 'Tangail', approved: { Tangail: 400 } }).fare, 240);
  // Approved fare for Bogura below Tangail's: the leg Tangail to Bogura would be negative, so distance is used.
  const odd = legPrice({ tripFare: 1000, stops, board: 'Tangail', drop: 'Bogura', approved: { Tangail: 700, Bogura: 600 } });
  assert.ok(odd.fare > 0);
  // Tiny hops never cost less than 1 BDT.
  assert.equal(legPrice({ tripFare: 800, stops: ['Dhaka', 'Savar', 'Bogura'], board: 'Dhaka', drop: 'Savar' }).fare >= 1, true);
});
