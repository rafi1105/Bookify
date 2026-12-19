// Real-world delay vs. turnaround-break recovery calculation.
// A vendor may shorten the scheduled turnaround break to absorb delay,
// but NEVER more than the available break minutes. Any excess delay stays.

export const BREAK_OPTIONS = [
  { label: '30 min break', min: 30 },
  { label: '1 hour break', min: 60 },
  { label: '1h 30m break', min: 90 },
  { label: '2 hour break', min: 120 },
];

export function calculateDelayRecovery({ delayMin = 0, breakMin = 60 }) {
  const delay = Math.max(0, Math.round(Number(delayMin) || 0));
  const brk = Math.max(0, Math.round(Number(breakMin) || 0));

  if (delay === 0) {
    return {
      delayMin: 0,
      breakMin: brk,
      absorbedMin: 0,
      remainingDelayMin: 0,
      remainingBreakMin: brk,
      canFullyRecover: true,
      needsBusSwap: false,
      status: 'ON_TIME',
      summary: 'Running on time. Full turnaround break is intact.',
    };
  }

  const absorbedMin = Math.min(delay, brk);
  const remainingDelayMin = Math.max(0, delay - brk);
  const remainingBreakMin = Math.max(0, brk - delay);
  const canFullyRecover = remainingDelayMin === 0;
  const needsBusSwap = remainingDelayMin >= 120 || delay >= 180;

  let status = 'PARTIAL';
  let summary = `Cutting the ${brk}m break absorbs ${absorbedMin}m, leaving ${remainingDelayMin}m delay on the schedule.`;

  if (canFullyRecover) {
    status = 'RECOVERABLE';
    summary = `Cutting ${absorbedMin}m from the ${brk}m break recovers the full delay (${remainingBreakMin}m break remains).`;
  } else if (needsBusSwap) {
    status = 'SWAP_RECOMMENDED';
    summary = `Delay (${delay}m) is far beyond the ${brk}m break. Even after cutting the break, ${remainingDelayMin}m remains — swap in a standby bus.`;
  }

  return {
    delayMin: delay,
    breakMin: brk,
    absorbedMin,
    remainingDelayMin,
    remainingBreakMin,
    canFullyRecover,
    needsBusSwap,
    status,
    summary,
  };
}
