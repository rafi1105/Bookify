import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVendorAdvisor } from '../src/lib/advisor.js';
import { buildTrafficAdvisory, forecastTrafficAt } from '../src/lib/trafficAdvisor.js';

test('buildVendorAdvisor flags idle buses, low-revenue buses, and reschedule opportunities', () => {
  const pastIso = new Date(Date.now() - 2 * 86400000).toISOString();
  const futureIso = new Date(Date.now() + 2 * 86400000).toISOString();

  const buses = [
    { id: 'b1', code: 'BUS-1', name: 'AC High', reg_no: 'DHK-1', bus_type: 'AC_ECONOMY', status: 'ACTIVE', capacity: 40, charter_enabled: false },
    { id: 'b2', code: 'BUS-2', name: 'AC Low', reg_no: 'DHK-2', bus_type: 'AC_ECONOMY', status: 'ACTIVE', capacity: 40, charter_enabled: true },
    { id: 'b3', code: 'BUS-3', name: 'AC Idle', reg_no: 'DHK-3', bus_type: 'AC_ECONOMY', status: 'ACTIVE', capacity: 40, charter_enabled: false },
  ];

  const trips = [
    // Strong route (Dhaka -> Rajshahi) on b1
    { id: 't1', bus_id: 'b1', route_id: 'r1', permission_id: 'p1', status: 'COMPLETED', departure_at: pastIso, fare: 1000, origin: 'Dhaka', destination: 'Rajshahi', route_name: 'Dhaka → Rajshahi' },
    { id: 't2', bus_id: 'b1', route_id: 'r1', permission_id: 'p1', status: 'COMPLETED', departure_at: pastIso, fare: 1000, origin: 'Dhaka', destination: 'Rajshahi', route_name: 'Dhaka → Rajshahi' },
    { id: 't3', bus_id: 'b1', route_id: 'r1', permission_id: 'p1', status: 'SCHEDULED', departure_at: futureIso, fare: 1000, origin: 'Dhaka', destination: 'Rajshahi', route_name: 'Dhaka → Rajshahi' },
    // Weak route (Dhaka -> Barishal) on b2
    { id: 't4', bus_id: 'b2', route_id: 'r2', permission_id: 'p2', status: 'COMPLETED', departure_at: pastIso, fare: 900, origin: 'Dhaka', destination: 'Barishal', route_name: 'Dhaka → Barishal' },
    { id: 't5', bus_id: 'b2', route_id: 'r2', permission_id: 'p2', status: 'COMPLETED', departure_at: pastIso, fare: 900, origin: 'Dhaka', destination: 'Barishal', route_name: 'Dhaka → Barishal' },
    { id: 't6', bus_id: 'b2', route_id: 'r2', permission_id: 'p2', status: 'SCHEDULED', departure_at: futureIso, fare: 900, origin: 'Dhaka', destination: 'Barishal', route_name: 'Dhaka → Barishal' },
  ];

  const bookings = [
    { trip_id: 't1', status: 'CONFIRMED', seat_count: 34, total_amount: 34000 },
    { trip_id: 't2', status: 'CONFIRMED', seat_count: 36, total_amount: 36000 },
    { trip_id: 't4', status: 'CONFIRMED', seat_count: 6, total_amount: 5400 },
    { trip_id: 't5', status: 'CONFIRMED', seat_count: 4, total_amount: 3600 },
  ];

  const permissions = [
    { id: 'p1', route_id: 'r1', bus_type: 'AC_ECONOMY', approved_fare: 1200 },
    { id: 'p2', route_id: 'r2', bus_type: 'AC_ECONOMY', approved_fare: 1000 },
  ];

  const res = buildVendorAdvisor({ buses, trips, bookings, permissions });
  assert.equal(res.summary.idleBuses, 1);
  assert.equal(res.summary.lowRevenueBuses, 1);
  assert.ok(res.summary.totalPotentialUplift > 0);
  assert.ok(res.recommendations.some((r) => r.category === 'IDLE_BUS' && r.busId === 'b3'));
  assert.ok(res.recommendations.some((r) => r.category === 'RESCHEDULE' && r.busId === 'b2'));
  assert.ok(res.recommendations.some((r) => r.category === 'YIELD'));
  assert.ok(res.recommendations.some((r) => r.category === 'CHARTER'));
});

test('buildTrafficAdvisory returns deterministic 4-window forecast and best travel time', () => {
  const a1 = buildTrafficAdvisory({ origin: 'Dhaka', destination: 'Rajshahi', date: '2026-12-21', avgDurationMin: 360 });
  const a2 = buildTrafficAdvisory({ origin: 'Dhaka', destination: 'Rajshahi', date: '2026-12-21', avgDurationMin: 360 });
  assert.equal(a1.windows.length, 4);
  assert.deepEqual(a1, a2);
  assert.ok(['night', 'morning', 'afternoon', 'evening'].includes(a1.bestWindowId));
  assert.ok(a1.summary.length > 10);

  const fx = forecastTrafficAt({ origin: 'Dhaka', destination: 'Rajshahi', departureAt: '2026-12-21T09:00:00+06:00', durationMin: 360 });
  assert.ok(fx.score >= 10 && fx.score <= 100);
  assert.ok(['clear', 'moderate', 'heavy'].includes(fx.level));
});
