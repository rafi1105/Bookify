import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDelayRecovery } from '../src/lib/delayRecovery.js';

test('30 min delay with 60 min break recovers completely with 30 min break left', () => {
  const r = calculateDelayRecovery({ delayMin: 30, breakMin: 60 });
  assert.equal(r.absorbedMin, 30);
  assert.equal(r.remainingDelayMin, 0);
  assert.equal(r.remainingBreakMin, 30);
  assert.equal(r.canFullyRecover, true);
  assert.equal(r.needsBusSwap, false);
  assert.equal(r.status, 'RECOVERABLE');
});

test('90 min delay with 60 min break cannot cut more than 60 min and keeps 30 min delay', () => {
  const r = calculateDelayRecovery({ delayMin: 90, breakMin: 60 });
  assert.equal(r.absorbedMin, 60);
  assert.equal(r.remainingDelayMin, 30);
  assert.equal(r.remainingBreakMin, 0);
  assert.equal(r.canFullyRecover, false);
  assert.equal(r.status, 'PARTIAL');
});

test('5 hour (300 min) delay recommends swapping in a standby bus', () => {
  const r = calculateDelayRecovery({ delayMin: 300, breakMin: 60 });
  assert.equal(r.absorbedMin, 60);
  assert.equal(r.remainingDelayMin, 240);
  assert.equal(r.needsBusSwap, true);
  assert.equal(r.status, 'SWAP_RECOMMENDED');
});

test('zero delay keeps full break intact', () => {
  const r = calculateDelayRecovery({ delayMin: 0, breakMin: 30 });
  assert.equal(r.status, 'ON_TIME');
  assert.equal(r.absorbedMin, 0);
  assert.equal(r.remainingBreakMin, 30);
});
