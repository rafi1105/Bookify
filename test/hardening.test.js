import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDatabase, HARDENING } from './helpers.js';
import { ticketCalendar } from '../src/lib/ics.js';

test('rate limiter allows the limit, blocks the next hit and keeps buckets apart', async () => {
  const db = await freshDatabase('none');
  const hit = async (bucket, limit = 3, win = 60) =>
    (await db.query('select public.bk_rate_hit($1,$2,$3) as ok', [bucket, limit, win])).rows[0].ok;
  assert.deepEqual([await hit('a'), await hit('a'), await hit('a'), await hit('a')], [true, true, true, false]);
  assert.equal(await hit('b'), true);
  await assert.rejects(() => db.query('select public.bk_rate_hit($1,0,60)', ['x']), /invalid rate limit/);
});

test('rate limiter windows roll over and old counters are pruned', async () => {
  const db = await freshDatabase('none');
  await db.query(`insert into public.rate_limits values ('old', now() - interval '3 days', 9), ('new', now(), 1)`);
  const pruned = (await db.query('select public.bk_prune_rate_limits() as n')).rows[0].n;
  assert.equal(pruned, 1);
  assert.equal((await db.query('select bucket from public.rate_limits')).rows[0].bucket, 'new');
});

test('rate limit table is closed to browser roles and helper functions are server only', async () => {
  const db = await freshDatabase('none');
  const { rows } = await db.query(`select has_function_privilege('anon', 'public.bk_rate_hit(text,integer,integer)', 'execute') as anon,
    has_function_privilege('service_role', 'public.bk_rate_hit(text,integer,integer)', 'execute') as svc,
    has_table_privilege('authenticated', 'public.rate_limits', 'select') as tbl`);
  assert.deepEqual(rows[0], { anon: false, svc: true, tbl: false });
});

test('stale payment list is empty with no payments and the hardening migration re-runs safely', async () => {
  const db = await freshDatabase('none');
  assert.equal((await db.query('select * from public.bk_stale_payments()')).rows.length, 0);
  await db.exec(readFileSync(new URL(`../supabase/migrations/${HARDENING}`, import.meta.url), 'utf8'));
});

test('calendar file has the ticket details, CRLF line ends and folded long lines', () => {
  const ics = ticketCalendar({
    pnr: 'ABC123', confirmedAt: '2026-12-01T05:00:00Z',
    trip: { origin: 'Dhaka', destination: 'Bogura', operator: 'Test, Operator; Ltd', departureAt: '2026-12-05T03:00:00Z', arrivalAt: '2026-12-05T11:00:00Z' },
    boarding: { name: 'Gabtoli', address: 'Gabtoli Bus Terminal, Dhaka' },
    seats: [{ seat: 'A1' }, { seat: 'A2' }],
  });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261205T030000Z\r\n/);
  assert.match(ics, /UID:ABC123@bookify/);
  assert.match(ics, /Test\\, Operator\\; Ltd/);
  for (const line of ics.split('\r\n')) assert.ok(line.length <= 75, line);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});
