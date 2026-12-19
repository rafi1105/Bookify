import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStandbyCandidate, rankStandbyFleet } from '../src/lib/standbyPlanner.js';

const NOW = Date.UTC(2026, 11, 27, 4, 0, 0);
const inHours = (h) => new Date(NOW + h * 3600000).toISOString();

test('Cumilla bus repositioning to Rajshahi is blocked when deadhead exceeds delay', () => {
  const res = evaluateStandbyCandidate({
    candidate: { id: 'c1', code: 'BUS-2', name: 'Cumilla Coach', reg_no: 'CM-2', bus_type: 'AC', parkedLocation: 'Cumilla' },
    affectedTrip: { origin: 'Rajshahi', destination: 'Dhaka', departure_at: inHours(0), arrival_at: inHours(5) },
    affectedDelayMin: 120,
    nowMs: NOW,
  });
  assert.equal(res.verdict, 'CONFLICT');
  assert.equal(res.canSwap, false);
  assert.ok(res.deadheadKm > 200);
  assert.ok(res.deadheadMin > 120);
  assert.match(res.reason, /longer than the current/i);
});

test('Rajshahi bus with own trip in 12h is blocked because 5h rescue + 5h return + 2h buffer exceeds margin', () => {
  const res = evaluateStandbyCandidate({
    candidate: { id: 'c2', code: 'BUS-3', name: 'Rajshahi Standby', reg_no: 'RJ-3', bus_type: 'AC', parkedLocation: 'Rajshahi' },
    affectedTrip: { origin: 'Rajshahi', destination: 'Dhaka', departure_at: inHours(0), arrival_at: inHours(5) },
    affectedDelayMin: 240,
    nowMs: NOW,
    candidateNextTrip: { origin: 'Rajshahi', destination: 'Dhaka', departure_at: inHours(12) },
  });
  assert.equal(res.verdict, 'CONFLICT');
  assert.equal(res.canSwap, false);
  assert.ok(res.returnDeadheadMin > 0);
  assert.equal(res.trafficBufferMin, 120);
  assert.match(res.reason, /miss its own/i);
});

test('Same-city bus with no upcoming conflict is RECOMMENDED and ranked first', () => {
  const plan = rankStandbyFleet({
    candidates: [
      { id: 'far', code: 'BUS-F', name: 'Cumilla Bus', reg_no: 'CM-1', bus_type: 'AC', parkedLocation: 'Cumilla' },
      { id: 'near', code: 'BUS-N', name: 'Rajshahi Free', reg_no: 'RJ-9', bus_type: 'AC', parkedLocation: 'Rajshahi' },
    ],
    affectedTrip: { origin: 'Rajshahi', destination: 'Dhaka', departure_at: inHours(0), arrival_at: inHours(5) },
    affectedDelayMin: 180,
    nowMs: NOW,
  });
  assert.equal(plan.evaluated[0].id, 'near');
  assert.equal(plan.evaluated[0].verdict, 'RECOMMENDED');
  assert.equal(plan.recommendation.action, 'SWAP');
  assert.match(plan.recommendation.title, /Rajshahi Free/);
});

test('When no standby bus is viable for moderate delay, recommends keeping current bus & absorbing break', () => {
  const plan = rankStandbyFleet({
    candidates: [
      { id: 'far', code: 'BUS-F', name: 'Cumilla Bus', reg_no: 'CM-1', bus_type: 'AC', parkedLocation: 'Cumilla' },
    ],
    affectedTrip: { origin: 'Rajshahi', destination: 'Dhaka', departure_at: inHours(0), arrival_at: inHours(5) },
    affectedDelayMin: 90,
    nowMs: NOW,
    isCritical: false,
  });
  assert.equal(plan.recommendation.action, 'KEEP_AND_ABSORB');
});
