import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Bus, Car, Construction, TriangleAlert, Wrench, CircleAlert, MapPin } from 'lucide-react';

// Lucide icons as SVG markup for Leaflet's HTML markers.
const svg = (Icon, size = 14) => renderToStaticMarkup(createElement(Icon, { size, 'aria-hidden': true, strokeWidth: 2.4 }));

export const BUS_SVG = svg(Bus, 14);
export const HALT_SVG = svg(TriangleAlert, 14);
export const PIN_SVG = svg(MapPin, 18);

// Crisp emerald highway-stoppage flag illustration planted right on each district stop.
export const STOP_FLAG_SVG = `
<svg viewBox="0 0 24 28" width="20" height="24" aria-hidden="true">
  <circle cx="5" cy="25" r="2.2" fill="#064e3b" stroke="#ffffff" stroke-width="1"/>
  <rect x="4" y="3" width="2.2" height="22" rx="1" fill="#065f46"/>
  <path d="M6 3.5 H20.5 L17.5 8.5 L20.5 13.5 H6 Z" fill="#0a7d55" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/>
  <circle cx="11.5" cy="8.5" r="1.8" fill="#ffffff" fill-opacity="0.92"/>
</svg>`.trim();

// Sleek top-down luxury intercity coach illustration (rotates smoothly with heading).
export const COACH_TOP_SVG = `
<svg viewBox="0 0 36 60" width="28" height="46" aria-hidden="true">
  <defs>
    <linearGradient id="bk-glass" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0f172a" stop-opacity="0.85"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.72"/>
    </linearGradient>
    <linearGradient id="bk-roof" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18"/>
      <stop offset="50%" stop-color="#ffffff" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.10"/>
    </linearGradient>
  </defs>
  <!-- Side mirrors -->
  <path d="M5 12.5 L2.2 14.2 L2.2 17 L5.5 16 Z" fill="#1e293b"/>
  <path d="M31 12.5 L33.8 14.2 L33.8 17 L30.5 16 Z" fill="#1e293b"/>
  <!-- Main coach body -->
  <rect x="5" y="2.5" width="26" height="55" rx="9" fill="currentColor" stroke="#ffffff" stroke-width="2"/>
  <!-- Panoramic front windshield -->
  <path d="M8.5 14 Q18 7.5 27.5 14 L26.5 18 Q18 14.5 9.5 18 Z" fill="url(#bk-glass)"/>
  <!-- Roof highlight & AC units -->
  <rect x="8.5" y="20" width="19" height="27" rx="4" fill="url(#bk-roof)"/>
  <rect x="12" y="24" width="12" height="6.5" rx="2" fill="#ffffff" fill-opacity="0.55"/>
  <rect x="12" y="34" width="12" height="6.5" rx="2" fill="#ffffff" fill-opacity="0.55"/>
  <line x1="14" y1="27.2" x2="22" y2="27.2" stroke="currentColor" stroke-width="0.9" stroke-opacity="0.35"/>
  <line x1="14" y1="37.2" x2="22" y2="37.2" stroke="currentColor" stroke-width="0.9" stroke-opacity="0.35"/>
  <!-- Rear window -->
  <rect x="10" y="49.5" width="16" height="4" rx="2" fill="#0f172a" fill-opacity="0.55"/>
  <!-- Headlights & taillights -->
  <rect x="8.2" y="3.5" width="5" height="2.2" rx="1" fill="#fef08a"/>
  <rect x="22.8" y="3.5" width="5" height="2.2" rx="1" fill="#fef08a"/>
  <rect x="8.5" y="54.8" width="4.5" height="1.8" rx="0.9" fill="#ef4444"/>
  <rect x="23" y="54.8" width="4.5" height="1.8" rx="0.9" fill="#ef4444"/>
</svg>`.trim();

// Clean side-profile parked luxury coach illustration for terminal bays.
export const COACH_PARKED_SVG = `
<svg viewBox="0 0 48 28" width="38" height="22" aria-hidden="true">
  <ellipse cx="24" cy="24.5" rx="19" ry="2.2" fill="#0f172a" fill-opacity="0.22"/>
  <!-- Roof AC pod -->
  <rect x="14" y="2.8" width="16" height="3" rx="1.4" fill="#ffffff" fill-opacity="0.9" stroke="currentColor" stroke-width="0.9"/>
  <!-- Body -->
  <path d="M5 10 Q5 5.5 10 5.5 H37.5 Q42.5 5.5 43.5 11.5 L44 18.5 Q44 21 41.5 21 H6.5 Q4 21 4 18.5 Z" fill="currentColor" stroke="#ffffff" stroke-width="1.6"/>
  <!-- Panoramic tinted windows -->
  <rect x="7" y="8.2" width="7.2" height="6" rx="1.5" fill="#e0f2fe" fill-opacity="0.92"/>
  <rect x="15.5" y="8.2" width="7.2" height="6" rx="1.5" fill="#e0f2fe" fill-opacity="0.92"/>
  <rect x="24" y="8.2" width="7.2" height="6" rx="1.5" fill="#e0f2fe" fill-opacity="0.92"/>
  <path d="M32.5 8.2 H38.8 Q41 8.2 41.6 12.2 V14.2 H32.5 Z" fill="#bae6fd" fill-opacity="0.95"/>
  <!-- Accent stripe -->
  <line x1="6" y1="16.8" x2="41.8" y2="16.8" stroke="#ffffff" stroke-width="1.2" stroke-opacity="0.55"/>
  <!-- Headlight -->
  <rect x="41.5" y="16.2" width="2.2" height="2" rx="0.8" fill="#fef08a"/>
  <!-- Wheels -->
  <circle cx="13" cy="21" r="3.4" fill="#0f172a" stroke="#ffffff" stroke-width="1.3"/>
  <circle cx="13" cy="21" r="1.2" fill="#94a3b8"/>
  <circle cx="34.5" cy="21" r="3.4" fill="#0f172a" stroke="#ffffff" stroke-width="1.3"/>
  <circle cx="34.5" cy="21" r="1.2" fill="#94a3b8"/>
</svg>`.trim();
export const INCIDENT = {
  ACCIDENT: { label: 'Accident', svg: svg(TriangleAlert) },
  TRAFFIC_JAM: { label: 'Traffic jam', svg: svg(Car) },
  BREAKDOWN: { label: 'Breakdown', svg: svg(Wrench) },
  ROAD_BLOCK: { label: 'Road blocked', svg: svg(Construction) },
  OTHER: { label: 'Other', svg: svg(CircleAlert) },
};
