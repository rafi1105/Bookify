import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDatabase, RULES } from './helpers.js';

// Fixtures exist only inside this test database.
async function world(db) {
  const owner = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('o@test.dev', '{"name":"T"}') returning id`)).rows[0].id;
  const vendor = (await db.query(`insert into public.vendors (user_id, company_name, license_no, address, approval_status)
     values ($1,'Op','L-1','addr','APPROVED') returning id`, [owner])).rows[0].id;
  const operator = (await db.query(`insert into public.bus_operators (vendor_id, operator_name) values ($1,'SR Travels') returning id`, [vendor])).rows[0].id;
  const layout = { kind: 'SEAT', decks: [{ label: 'Main', rows: [['A1', 'A2', '', 'A3', 'A4']] }] };
  const cap = (await db.query(`insert into public.bus_capacities (capacity_value, seat_layout_json, vendor_id, name) values (4, $1, $2, 'Std') returning id`, [layout, vendor])).rows[0].id;
  const mkBus = async (reg, type) => (await db.query(`insert into public.buses (operator_id, vendor_id, reg_no, model_no, name, bus_type, capacity_id)
     values ($1,$2,$3::text,'M','Coach '||$3::text,$5::bus_type_enum,$4) returning id`, [operator, vendor, reg, cap, type])).rows[0].id;
  const mkPerm = async (type) => {
    const id = (await db.query(`insert into public.route_permissions (vendor_id, origin, destination, boarding_points, dropping_points, bus_type,
       proposed_fare, proposed_duration_min) values ($1,'Dhaka','Rangpur',array['Gabtoli'],array['Rangpur Terminal'],$2::bus_type_enum,1000,120)
       returning id`, [vendor, type])).rows[0].id;
    await db.query(`select * from public.bk_approve_route_request($1,$2,1000,120,'ok')`, [owner, id]);
    return id;
  };
  return { owner, vendor, nonAc: await mkBus('DHK-1', 'NON_AC'), ac: await mkBus('DHK-2', 'AC_ECONOMY'), permNonAc: await mkPerm('NON_AC'), permAc: await mkPerm('AC_ECONOMY') };
}
const ALL = 'array[0,1,2,3,4,5,6]::smallint[]';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const make = (db, w, bus, perm, time, from, until) =>
  db.query(`select public.bk_create_schedule($1,$2,$3,$4::time,${ALL},$5::date,$6::date,800) as r`, [w.vendor, bus, perm, time, from, until]);

test('schedule rules migration re-runs safely', async () => {
  const db = await freshDatabase('none');
  const sql = readFileSync(new URL('../supabase/migrations/' + RULES, import.meta.url), 'utf8');
  await db.exec(sql);
  await db.exec(sql);
});

test('one operator cannot leave the same route twice within 30 minutes', async () => {
  const db = await freshDatabase();
  const w = await world(db);
  await make(db, w, w.nonAc, w.permNonAc, '08:00', day(3), day(3));
  await assert.rejects(make(db, w, w.ac, w.permAc, '08:00', day(3), day(3)), /at least 30 minutes/);
  await assert.rejects(make(db, w, w.ac, w.permAc, '08:20', day(3), day(3)), /at least 30 minutes/);
  await make(db, w, w.ac, w.permAc, '08:30', day(3), day(3));
  assert.equal((await db.query('select count(*)::int n from public.trips')).rows[0].n, 2);
});

test('Never keeps 60 days of trips and can be stopped', async () => {
  const db = await freshDatabase();
  const w = await world(db);
  const r = (await db.query(`select public.bk_create_schedule($1,$2,$3,'09:00',${ALL},$4::date,null,800) as r`, [w.vendor, w.nonAc, w.permNonAc, day(2)])).rows[0].r;
  assert.equal(r.repeats_forever, true);
  const sched = r.schedule_id;
  const count = async () => (await db.query('select count(*)::int n from public.trips where schedule_id = $1', [sched])).rows[0].n;
  const first = await count();
  assert.ok(first >= 55 && first <= 62, `expected about 60 trips, got ${first}`);
  // Pretend a month has passed: the horizon must roll forward.
  await db.query(`update public.trip_schedules set generated_through = generated_through - 30 where id = $1`, [sched]);
  await db.query('select public.bk_extend_open_schedules()');
  assert.ok((await count()) > first - 1);
  await db.query('select public.bk_stop_schedule($1,$2)', [w.vendor, sched]);
  assert.equal(await count(), 0);
  await db.query('select public.bk_extend_open_schedules()');
  assert.equal(await count(), 0);
});
