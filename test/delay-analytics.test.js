import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDelayAnalytics } from '../src/lib/delayAnalytics.js';
import { findNearestStops, planMapJourney } from '../src/lib/map/nearbyStop.js';

test('findNearestStops locates nearest terminal and calculates local transfer distance & time', () => {
  const nearBogura = findNearestStops([24.855, 89.379], 3);
  assert.ok(nearBogura.length === 3);
  assert.equal(nearBogura[0].city.toLowerCase(), 'bogura');
  assert.ok(nearBogura[0].roadKm >= 0);
  assert.ok(nearBogura[0].transferMin >= 3);
});

test('planMapJourney picks distinct boarding and dropping stops for Bogura → Tangail', () => {
  const plan = planMapJourney([24.848, 89.373], [24.251, 89.917]);
  assert.ok(plan.board);
  assert.ok(plan.drop);
  assert.equal(plan.board.city.toLowerCase(), 'bogura');
  assert.equal(plan.drop.city.toLowerCase(), 'tangail');
  assert.equal(plan.sameStop, false);
});

test('buildDelayAnalytics computes Z-score risk, WMA trend, and timetable duration recommendations', () => {
  const buses = [
    { id: 'b1', code: 'BUS-1', name: 'Manik AC 01', vendor_id: 'v1' },
    { id: 'b2', code: 'BUS-2', name: 'Manik Non-AC 02', vendor_id: 'v1' },
  ];
  const vendors = [{ id: 'v1', name: 'Manik' }];
  const trips = [
    { id: 't1', bus_id: 'b1', vendor_id: 'v1', origin: 'Rajshahi', destination: 'Dhaka', departure_at: '2026-12-20T08:00:00+06:00', arrival_at: '2026-12-20T14:00:00+06:00', status: 'COMPLETED', delay_min: 75, traffic_delay_min: 20 },
    { id: 't2', bus_id: 'b1', vendor_id: 'v1', origin: 'Rajshahi', destination: 'Dhaka', departure_at: '2026-12-21T08:00:00+06:00', arrival_at: '2026-12-21T14:00:00+06:00', status: 'COMPLETED', delay_min: 60, traffic_delay_min: 15 },
    { id: 't3', bus_id: 'b2', vendor_id: 'v1', origin: 'Dhaka', destination: 'Sylhet', departure_at: '2026-12-21T04:00:00+06:00', arrival_at: '2026-12-21T10:00:00+06:00', status: 'COMPLETED', delay_min: 0, traffic_delay_min: 0 },
  ];

  const out = buildDelayAnalytics({ trips, buses, vendors, date: '2026-12-21' });
  assert.equal(out.summary.totalTrips, 3);
  assert.ok(out.busScorecards.length === 2);
  const b1 = out.busScorecards.find((b) => b.busId === 'b1');
  assert.equal(b1.risk, 'HIGH');
  assert.ok(b1.recommendedDurationMin > b1.avgScheduledMin);
  assert.match(b1.recommendation, /duration|buffer|delay/i);
  assert.ok(out.routeInsights.length === 2);
  assert.ok(out.windowStats.length === 4);
});
