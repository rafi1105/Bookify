import test from 'node:test';
import assert from 'node:assert/strict';
import { summarise, byRoute, demandAdvice } from '../src/lib/insights.js';

test('summary adds up and rates are fractions', () => {
  const s = summarise([
    { seats_sold: 3, seats_total: 4, revenue: '900', refunds: '100' },
    { seats_sold: 1, seats_total: 4, revenue: '300', refunds: '0' },
  ]);
  assert.equal(s.occupancy, 0.5);
  assert.equal(s.revenue, 1200);
  assert.ok(Math.abs(s.refundRate - 100 / 1300) < 1e-9);
  assert.deepEqual(summarise([]), { sold: 0, total: 0, revenue: 0, refunds: 0, occupancy: 0, refundRate: 0 });
});

test('rows are grouped per route and ranked by revenue', () => {
  const r = byRoute([
    { route_id: 'a', route_name: 'A', trips: 1, seats_sold: 2, seats_total: 4, revenue: 100, refunds: 0 },
    { route_id: 'b', route_name: 'B', trips: 1, seats_sold: 4, seats_total: 4, revenue: 900, refunds: 0 },
    { route_id: 'a', route_name: 'A', trips: 1, seats_sold: 0, seats_total: 4, revenue: 0, refunds: 0 },
  ]);
  assert.deepEqual(r.map((x) => x.route_id), ['b', 'a']);
  assert.equal(r[1].trips, 2);
  assert.equal(r[1].occupancy, 0.25);
});

test('advice needs at least two trips per weekday and names full and empty days', () => {
  assert.deepEqual(demandAdvice([{ dow: 5, trips: 1, occupancy: 1 }, { dow: 2, trips: 1, occupancy: 0 }], 'X'), []);
  const out = demandAdvice([{ dow: 5, trips: 4, occupancy: 0.92 }, { dow: 2, trips: 4, occupancy: 0.2 }, { dow: 3, trips: 3, occupancy: 0.5 }], 'Dhaka to Bogura');
  assert.equal(out.length, 2);
  assert.match(out[0], /Friday/);
  assert.match(out[1], /Tuesday/);
  assert.deepEqual(demandAdvice([{ dow: 1, trips: 3, occupancy: 0.5 }, { dow: 2, trips: 3, occupancy: 0.55 }], 'X'), []);
});
