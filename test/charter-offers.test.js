import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDatabase, CHARTER } from './helpers.js';
import { estimateCharterPrice, tripDays } from '../src/lib/charter.js';
import { compareRecommended, rankOptions } from '../src/lib/fare.js';

test('estimateCharterPrice computes total trip price from custom or default daily rate', () => {
  assert.equal(tripDays('2026-12-20', '2026-12-20'), 1);
  assert.equal(tripDays('2026-12-20', '2026-12-22'), 3);

  const def = estimateCharterPrice({ busType: 'AC_ECONOMY', startDate: '2026-12-20', endDate: '2026-12-22' });
  assert.deepEqual(def, { days: 3, dailyRate: 18000, totalPrice: 54000 });

  const custom = estimateCharterPrice({ busType: 'SLEEPER', startDate: '2026-12-20', endDate: '2026-12-21', ratePerDay: 30000 });
  assert.deepEqual(custom, { days: 2, dailyRate: 30000, totalPrice: 60000 });
});

test('rankOptions and compareRecommended prioritize offers and most amenities', () => {
  const trips = [
    { id: 't1', fare: 1200, duration_min: 300, has_offer: false, offer_pct: 0, amenity_count: 1, amenities: ['Wi-Fi'], departure_at: '2026-12-21T08:00:00Z' },
    { id: 't2', fare: 1100, duration_min: 320, has_offer: true, offer_pct: 15, amenity_count: 4, amenities: ['Wi-Fi', 'TV', 'Blanket', 'Snacks'], departure_at: '2026-12-21T09:00:00Z' },
    { id: 't3', fare: 1000, duration_min: 340, has_offer: false, offer_pct: 0, amenity_count: 4, amenities: ['Wi-Fi', 'TV', 'Blanket', 'Snacks'], departure_at: '2026-12-21T07:00:00Z' },
  ];

  const ranked = new Map(rankOptions(trips).map((t) => [t.id, t]));
  assert.ok(ranked.get('t2').badges.includes('offer'));
  assert.ok(ranked.get('t2').badges.includes('most_amenities'));
  assert.ok(ranked.get('t3').badges.includes('cheapest'));
  assert.ok(ranked.get('t3').badges.includes('most_amenities'));
  assert.ok(!ranked.get('t1').badges.includes('most_amenities'));

  const ordered = [...trips].sort(compareRecommended).map((t) => t.id);
  assert.deepEqual(ordered, ['t2', 't3', 't1']);
});

test('charter migration re-runs safely and supports full request, quote and discussion lifecycle', async () => {
  const db = await freshDatabase();
  const sql = readFileSync(new URL('../supabase/migrations/' + CHARTER, import.meta.url), 'utf8');
  await db.exec(sql);

  const owner = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('vendor@charter.dev', '{"name":"Manik"}') returning id`)).rows[0].id;
  const rider = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('rider@charter.dev', '{"name":"Amina","phone":"01711111111"}') returning id`)).rows[0].id;
  const vendor = (await db.query(`insert into public.vendors (user_id, company_name, license_no, address, approval_status) values ($1,'Manik Travels','L-99','Dhaka','APPROVED') returning id`, [owner])).rows[0].id;
  const operator = (await db.query(`insert into public.bus_operators (vendor_id, operator_name) values ($1,'Manik') returning id`, [vendor])).rows[0].id;
  const layout = { kind: 'SEAT', decks: [{ label: 'Main', rows: [['A1', 'A2', '', 'A3', 'A4']] }] };
  const cap = (await db.query(`insert into public.bus_capacities (capacity_value, seat_layout_json, vendor_id, name) values (4, $1, $2, 'VIP') returning id`, [layout, vendor])).rows[0].id;
  const bus = (await db.query(`insert into public.buses (operator_id, vendor_id, reg_no, model_no, name, bus_type, capacity_id, charter_enabled, charter_rate_per_day) values ($1,$2,'MANIK-200','Hyundai','Manik AC 06','AC_ECONOMY',$3,true,20000) returning id`, [operator, vendor, cap])).rows[0].id;

  const req = (await db.query(`
    insert into public.charter_requests (user_id, vendor_id, bus_id, origin, destination, start_date, end_date, passenger_count, bus_type, amenities, contact_name, contact_phone, estimated_price)
    values ($1, $2, $3, 'Dhaka', 'Cox''s Bazar', '2026-12-25', '2026-12-27', 30, 'AC_ECONOMY', array['Wi-Fi','Charging port'], 'Amina', '01711111111', 60000)
    returning id, status, estimated_price::float
  `, [rider, vendor, bus])).rows[0];
  assert.equal(req.status, 'REQUESTED');
  assert.equal(req.estimated_price, 60000);

  await db.query(`update public.charter_requests set quoted_price = 55000, status = 'QUOTED' where id = $1`, [req.id]);
  await db.query(`insert into public.charter_messages (request_id, sender_id, sender_role, message, quoted_price) values ($1, $2, 'OPERATOR', 'Total trip price 55,000 BDT including tolls.', 55000)`, [req.id, owner]);
  await db.query(`insert into public.charter_messages (request_id, sender_id, sender_role, message) values ($1, $2, 'PASSENGER', 'Sounds great, let us confirm!')`, [req.id, rider]);
  await db.query(`update public.charter_requests set status = 'ACCEPTED' where id = $1`, [req.id]);

  const finalRow = (await db.query(`select status, quoted_price::float from public.charter_requests where id = $1`, [req.id])).rows[0];
  assert.equal(finalRow.status, 'ACCEPTED');
  assert.equal(finalRow.quoted_price, 55000);

  const msgs = (await db.query(`select sender_role, message from public.charter_messages where request_id = $1 order by created_at asc`, [req.id])).rows;
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].sender_role, 'OPERATOR');
  assert.equal(msgs[1].sender_role, 'PASSENGER');
});
