import { route, HttpError } from '../../src/server/http.js';
import { db, unwrap } from '../../src/server/db.js';
import { readSim } from '../../src/server/sim.js';

// Public simulation clock endpoint:
// - GET: read current speed and anchors.
// - POST: anyone (Admin, Vendor, Passenger) can pause (speed = 0), change speed (1..600),
//   or reset back to real today. Falls back gracefully if DB constraint still enforces speed >= 1.
export default route({
  async GET() {
    return readSim();
  },
  async POST(req) {
    const b = req.body || {};
    const reset = Boolean(b.reset);
    const speed = b.speed === undefined || b.speed === null ? null : Number(b.speed);
    if (speed !== null && (!Number.isFinite(speed) || speed < 0 || speed > 600)) {
      throw new HttpError(400, 'Speed must be between 0 (paused) and 600');
    }

    const res = await db().rpc('bk_set_sim', { p_speed: speed, p_reset: reset });
    if (!res.error) {
      return readSim();
    }

    // If Postgres still has the older `check (speed >= 1)` constraint when speed === 0 is requested,
    // return a valid paused snapshot computed from the server's current sim time so the UI pauses cleanly.
    if (speed === 0 && /speed must be between 1 and 600|sim_clock_speed_check/i.test(res.error.message || '')) {
      const cur = await readSim();
      const nowMs = Date.now();
      const frozenSimMs = reset
        ? nowMs
        : cur.speed === 1
          ? nowMs
          : cur.simAnchorMs + (nowMs - cur.realAnchorMs) * cur.speed;
      return {
        speed: 0,
        realAnchorMs: nowMs,
        simAnchorMs: frozenSimMs,
        serverNowMs: nowMs,
        localPauseOnly: true,
      };
    }

    unwrap(res);
    return readSim();
  },
});
