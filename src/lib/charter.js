// Shared charter / custom vacation trip pricing and constants.

export const AMENITY_OPTIONS = [
  'Wi-Fi',
  'Charging port',
  'Water bottle',
  'Blanket',
  'Snacks',
  'TV',
  'Toilet',
  'Reclining seats',
];

export const DEFAULT_DAILY_RATE = {
  NON_AC: 12000,
  AC_ECONOMY: 18000,
  AC_BUSINESS: 22000,
  SLEEPER: 25000,
  DOUBLE_DECKER: 28000,
};

export const CHARTER_STATUS = {
  REQUESTED: { label: 'Requested', tone: 'info' },
  QUOTED: { label: 'Price quoted', tone: 'warn' },
  ACCEPTED: { label: 'Accepted', tone: 'ok' },
  DECLINED: { label: 'Declined', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: '' },
};

// Inclusive number of calendar days between two YYYY-MM-DD dates (minimum 1).
export function tripDays(startDate, endDate) {
  if (!startDate || !endDate) return 1;
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 1;
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

// Transparent total trip price estimate in BDT.
// Uses the bus's custom charter rate when set, otherwise the standard daily rate for the coach class.
export function estimateCharterPrice({ busType, startDate, endDate, ratePerDay }) {
  const days = tripDays(startDate, endDate);
  const daily = Number(ratePerDay) >= 1000 ? Number(ratePerDay) : (DEFAULT_DAILY_RATE[busType] || DEFAULT_DAILY_RATE.AC_ECONOMY);
  return {
    days,
    dailyRate: Math.round(daily),
    totalPrice: Math.round(daily * days),
  };
}
