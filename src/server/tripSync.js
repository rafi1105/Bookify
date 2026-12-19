import { db, unwrap } from './db.js';
import { ensureSim } from './sim.js';

// Move trips to EN_ROUTE / COMPLETED by the clock. Best effort: screens also derive status from
// the clock, so a failure here never blocks a page.
export async function syncTripStatus() {
  try {
    await ensureSim();
    // Keep never-ending schedules stocked with trips. Needs the 20261219 migration; ignored until then.
    try { await db().rpc('bk_extend_open_schedules'); } catch { /* not migrated yet */ }
    return unwrap(await db().rpc('bk_sync_trip_status'));
  } catch (error) {
    console.error('Trip status sync failed', error.message);
    return null;
  }
}
