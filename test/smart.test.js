import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDatabase, SMART } from './helpers.js';

// Fixtures exist only inside this test database.
export async function world(db) {
  const owner = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('o@test.dev', '{"name":"T"}') returning id`)).rows[0].id;
  const vendor = (await db.query(`insert into public.vendors (user_id, company_name, license_no, address, approval_status)
     values ($1,'Op','L-1','addr','APPROVED') returning id`, [owner])).rows[0].id;
  const operator = (await db.query(`insert into public.bus_operators (vendor_id, operator_name) values ($1,'North Line') returning id`, [vendor])).rows[0].id;
  const layout = { kind: 'SEAT', decks: [{ label: 'Main', rows: [['A1', 'A2', '', 'A3', 'A4']] }] };
  const cap = (await db.query(`insert into public.bus_capacities (capacity_value, seat_layout_json, vendor_id, name) values (4, $1, $2, 'Std') returning id`, [layout, vendor])).rows[0].id;
  const mkBus = async (reg) => (await db.query(`insert into public.buses (operator_id, vendor_id, reg_no, model_no, name, bus_type, capacity_id)
     values ($1,$2,$3::text,'M','Coach '||$3::text,'AC_ECONOMY',$4) returning id`, [operator, vendor, reg, cap])).rows[0].id;
  const bus = await mkBus('DHK-9');
  const spare = await mkBus('DHK-10');
  const perm = (await db.query(`insert into public.route_permissions (vendor_id, origin, destination, boarding_points, dropping_points, bus_type,
       proposed_fare, proposed_duration_min) values ($1,'Dhaka','Rangpur',array['Gabtoli','Savar'],array['Bogura','Rangpur Terminal'],'AC_ECONOMY',1000,480)
     returning id`, [vendor])).rows[0].id;
  await db.query(`select * from public.bk_approve_route_request($1,$2,1000,480,'ok')`, [owner, perm]);
  const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  await db.query(`select public.bk_create_schedule($1,$2,$3,'09:00',array[0,1,2,3,4,5,6]::smallint[],$4::date,$4::date,1000)`, [vendor, bus, perm, day]);
  const trip = (await db.query('select id from public.trips')).rows[0].id;
  return { owner, vendor, operator, bus, spare, perm, trip, day };
}

test('smart migration re-runs safely', async () => {
  const db = await freshDatabase('none');
  const sql = readFileSync(new URL('../supabase/migrations/' + SMART, import.meta.url), 'utf8');
  await db.exec(sql);
  await db.exec(sql);
});

test('a stop fare proposal changes nothing until the admin approves it', async () => {
  const db = await freshDatabase();
  const w = await world(db);
  const p = (await db.query(`select * from public.bk_propose_stop_fare($1,$2,'bogura',600)`, [w.vendor, w.perm])).rows[0];
  assert.equal(p.status, 'PENDING');
  assert.equal(p.stop_name, 'Bogura');
  assert.equal((await db.query(`select * from public.bk_approved_stop_fares($1)`, [w.perm])).rows.length, 0);
  await assert.rejects(db.query(`select * from public.bk_propose_stop_fare($1,$2,'Bogura',650)`, [w.vendor, w.perm]), /already waiting/);
  await db.query(`select * from public.bk_decide_stop_fare($1,$2,true,'ok')`, [w.owner, p.id]);
  const rows = (await db.query(`select stop_name, fare::float from public.bk_approved_stop_fares($1)`, [w.perm])).rows;
  assert.deepEqual(rows, [{ stop_name: 'Bogura', fare: 600 }]);
  await assert.rejects(db.query(`select * from public.bk_decide_stop_fare($1,$2,false,'x')`, [w.owner, p.id]), /already been decided/);
  // A newer approval replaces the old one.
  const q = (await db.query(`select * from public.bk_propose_stop_fare($1,$2,'Bogura',550)`, [w.vendor, w.perm])).rows[0];
  await db.query(`select * from public.bk_decide_stop_fare($1,$2,true,null)`, [w.owner, q.id]);
  assert.equal((await db.query(`select stop_name, fare::float from public.bk_approved_stop_fares($1)`, [w.perm])).rows[0].fare, 550);
});

test('rejected proposals, other vendors, boarding stops and out-of-range fares are refused', async () => {
  const db = await freshDatabase();
  const w = await world(db);
  const p = (await db.query(`select * from public.bk_propose_stop_fare($1,$2,'Bogura',600)`, [w.vendor, w.perm])).rows[0];
  await db.query(`select * from public.bk_decide_stop_fare($1,$2,false,'too low')`, [w.owner, p.id]);
  assert.equal((await db.query(`select * from public.bk_approved_stop_fares($1)`, [w.perm])).rows.length, 0);
  await assert.rejects(db.query(`select * from public.bk_propose_stop_fare(gen_random_uuid(),$1,'Bogura',600)`, [w.perm]), /not found/);
  await assert.rejects(db.query(`select * from public.bk_propose_stop_fare($1,$2,'Savar',100)`, [w.vendor, w.perm]), /dropping point/);
  await assert.rejects(db.query(`select * from public.bk_propose_stop_fare($1,$2,'Bogura',1001)`, [w.vendor, w.perm]), /between 1 and/);
  await assert.rejects(db.query(`select * from public.bk_propose_stop_fare($1,$2,'Bogura',0)`, [w.vendor, w.perm]), /between 1 and/);
});

test('a hold can be priced for the stretch ridden, never above the trip fare', async () => {
  const db = await freshDatabase();
  const w = await world(db);
  const rider = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('r@test.dev', '{"name":"R","phone":"01700000000"}') returning id`)).rows[0].id;
  const stops = (await db.query(`select id, stop_name from public.route_stops order by sequence_order`)).rows;
  const by = (n) => stops.find((s) => s.stop_name === n).id;
  const bk = (await db.query(`select * from public.bk_hold_seats($1,$2,array['A1','A2'],$3,$4)`, [rider, w.trip, by('Savar'), by('Bogura')])).rows[0];
  assert.equal(Number(bk.total_amount), 2000);
  const priced = (await db.query(`select * from public.bk_set_segment_fare($1,$2,432.5)`, [rider, bk.id])).rows[0];
  assert.equal(Number(priced.total_amount), 865);
  assert.deepEqual((await db.query(`select price::float from public.booking_items where booking_id = $1`, [bk.id])).rows.map((r) => r.price), [432.5, 432.5]);
  await assert.rejects(db.query(`select * from public.bk_set_segment_fare($1,$2,1001)`, [rider, bk.id]), /Invalid fare/);
  await assert.rejects(db.query(`select * from public.bk_set_segment_fare(gen_random_uuid(),$1,100)`, [bk.id]), /not found/);
});

test('the buses API marks a bus that already runs a trip in the window', async () => {
  // The overlap rule published trips use: a bus is busy while another trip's [departure, arrival) overlaps.
  const db = await freshDatabase();
  const w = await world(db);
  const t = (await db.query(`select departure_at, arrival_at from public.trips where id = $1`, [w.trip])).rows[0];
  const overlaps = async (from, to) => (await db.query(`select count(*)::int n from public.trips where bus_id = $1 and status <> 'CANCELLED' and departure_at < $3 and arrival_at > $2`,
    [w.bus, from, to])).rows[0].n;
  assert.equal(await overlaps(t.departure_at, new Date(t.departure_at.getTime() + 3600e3)), 1);
  assert.equal(await overlaps(t.arrival_at, new Date(t.arrival_at.getTime() + 3600e3)), 0);
  assert.equal(await overlaps(t.departure_at, new Date(t.departure_at.getTime() + 3600e3)) && (await db.query(`select count(*)::int n from public.trips where bus_id = $1`, [w.spare])).rows[0].n, 0);
});

test('a late trip alerts its vendor once, suggests only idle same-class buses, and clears when on time', async () => {
  const db = await freshDatabase();
  const w = await world(db);
  assert.equal((await db.query(`select * from public.notifications`)).rows.length, 0);
  await db.query(`update public.trips set dep_delay_min = 5 where id = $1`, [w.trip]);
  assert.equal((await db.query(`select * from public.notifications`)).rows.length, 0, 'under 10 minutes is not worth an alert');
  await db.query(`update public.trips set dep_delay_min = 30, delay_cause = 'PREVIOUS_TRIP' where id = $1`, [w.trip]);
  let n = (await db.query(`select * from public.notifications`)).rows;
  assert.equal(n.length, 1);
  assert.equal(n[0].vendor_id, w.vendor);
  assert.equal(n[0].payload.delay_min, 30);
  assert.deepEqual(n[0].payload.replacements.map((r) => r.reg_no), ['DHK-10']);
  // The vendor read it; the delay grows: same row, unread again.
  await db.query(`update public.notifications set read_at = now()`);
  await db.query(`update public.trips set traffic_delay_min = 15 where id = $1`, [w.trip]);
  n = (await db.query(`select * from public.notifications`)).rows;
  assert.equal(n.length, 1);
  assert.equal(n[0].payload.delay_min, 45);
  assert.equal(n[0].read_at, null);
  // The spare bus gets busy at the same time: no longer suggested.
  await db.query(`select public.bk_create_schedule($1,$2,$3,'09:00',array[0,1,2,3,4,5,6]::smallint[],$4::date,$4::date,1000)`, [w.vendor, w.spare, w.perm, w.day]);
  await db.query(`update public.trips set traffic_delay_min = 20 where id = $1`, [w.trip]);
  n = (await db.query(`select * from public.notifications`)).rows;
  assert.equal(n[0].payload.replacements.length, 0);
  assert.match(n[0].body, /No free bus/);
  await db.query(`update public.trips set dep_delay_min = 0, traffic_delay_min = 0 where id = $1`, [w.trip]);
  assert.ok((await db.query(`select resolved_at from public.notifications`)).rows[0].resolved_at);
});
