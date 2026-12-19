import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDatabase } from './helpers.js';
import { districtsAlongRoute, matchCorridorLeg } from '../src/lib/map/corridors.js';

test('Rajshahi → Dhaka corridor includes Natore, Sirajganj and Tangail', () => {
  const list = districtsAlongRoute('Rajshahi', 'Dhaka');
  assert.ok(list.includes('Natore'));
  assert.ok(list.includes('Sirajganj'));
  assert.ok(list.includes('Tangail'));
  assert.ok(list.indexOf('Natore') < list.indexOf('Sirajganj'));
  assert.ok(list.indexOf('Sirajganj') < list.indexOf('Tangail'));
});

test('matchCorridorLeg matches Rajshahi → Tangail on a Rajshahi → Dhaka bus', () => {
  const leg = matchCorridorLeg({
    routeOrigin: 'Rajshahi',
    routeDestination: 'Dhaka',
    searchFrom: 'Rajshahi',
    searchTo: 'Tangail',
  });
  assert.ok(leg);
  assert.equal(leg.boardAt, 'Rajshahi');
  assert.equal(leg.dropAt, 'Tangail');
  assert.ok(leg.ratio > 0.3 && leg.ratio < 0.9);
  assert.ok(leg.dwellMin >= 10);
});

test('matchCorridorLeg rejects reverse order', () => {
  const leg = matchCorridorLeg({
    routeOrigin: 'Rajshahi',
    routeDestination: 'Dhaka',
    searchFrom: 'Tangail',
    searchTo: 'Rajshahi',
  });
  assert.equal(leg, null);
});

test("Dhaka → Cox's Bazar bus serves Dhaka → Chattogram with proportional km discount", () => {
  const leg = matchCorridorLeg({
    routeOrigin: 'Dhaka',
    routeDestination: "Cox's Bazar",
    searchFrom: 'Dhaka',
    searchTo: 'Chattogram',
  });
  assert.ok(leg);
  assert.equal(leg.boardAt, 'Dhaka');
  assert.equal(leg.dropAt, 'Chattogram');
  const fullFare = 1000;
  const segFare = Math.round(fullFare * leg.ratio);
  assert.ok(segFare > 400 && segFare < 800);
});

test('bookify_seed_district_stops.sql executes cleanly and is idempotent end-to-end', async () => {
  const db = await freshDatabase();
  const owner = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('seed@t.dev', '{"name":"Seed"}') returning id`)).rows[0].id;
  const vendor = (await db.query(`insert into public.vendors (user_id, company_name, license_no, address, approval_status) values ($1,'V','L-1','Dhaka','APPROVED') returning id`, [owner])).rows[0].id;
  const p1 = (await db.query(`insert into public.route_permissions (vendor_id, origin, destination, boarding_points, dropping_points, bus_type, proposed_fare, proposed_duration_min) values ($1,'Rajshahi','Dhaka',array['Rajshahi'],array['Dhaka'],'AC_ECONOMY',1000,360) returning id`, [vendor])).rows[0].id;
  const p2 = (await db.query(`insert into public.route_permissions (vendor_id, origin, destination, boarding_points, dropping_points, bus_type, proposed_fare, proposed_duration_min) values ($1,'Dhaka','Cox''s Bazar',array['Dhaka'],array['Cox''s Bazar'],'AC_ECONOMY',1200,480) returning id`, [vendor])).rows[0].id;
  await db.query(`select * from public.bk_approve_route_request($1,$2,1000,360,'ok')`, [owner, p1]);
  await db.query(`select * from public.bk_approve_route_request($1,$2,1200,480,'ok')`, [owner, p2]);

  const sql = readFileSync(new URL('../supabase/seed/bookify_seed_district_stops.sql', import.meta.url), 'utf8');
  await db.exec(sql);
  const c1 = (await db.query('select count(*)::int as c from public.route_stops')).rows[0].c;
  // Re-run to verify idempotency.
  await db.exec(sql);
  const c2 = (await db.query('select count(*)::int as c from public.route_stops')).rows[0].c;
  assert.equal(c1, c2);

  const rajStops = (await db.query('select stop_name from public.route_stops where permission_id = $1 order by sequence_order', [p1])).rows.map((r) => r.stop_name);
  const coxStops = (await db.query('select stop_name from public.route_stops where permission_id = $1 order by sequence_order', [p2])).rows.map((r) => r.stop_name);
  assert.ok(rajStops.includes('Tangail'));
  assert.ok(rajStops.includes('Natore'));
  assert.ok(coxStops.includes('Chattogram'));
  assert.ok(coxStops.includes('Cumilla'));
});
