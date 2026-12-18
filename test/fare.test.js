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
