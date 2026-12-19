// Real intercity bus terminals and major counters across Bangladesh.
// Used to park idle / on-break buses at realistic terminal locations instead of generic city centers.
import { placeKey } from './places.js';

export const BUS_TERMINALS = {
  dhaka: { name: 'Gabtoli Bus Terminal, Dhaka', short: 'Gabtoli Terminal', point: [23.7837, 90.3442] },
  'dhaka-kalyanpur': { name: 'Kalyanpur Bus Counter, Dhaka', short: 'Kalyanpur Counter', point: [23.7797, 90.3623] },
  'dhaka-sayedabad': { name: 'Sayedabad Bus Terminal, Dhaka', short: 'Sayedabad Terminal', point: [23.7115, 90.4272] },
  rajshahi: { name: 'Shiroil Bus Terminal, Rajshahi', short: 'Shiroil Terminal', point: [24.3740, 88.6105] },
  khulna: { name: 'Sonadanga Bus Terminal, Khulna', short: 'Sonadanga Terminal', point: [22.8165, 89.5468] },
  jessore: { name: 'Mani Har Bus Terminal, Jessore', short: 'Mani Har Terminal', point: [23.1684, 89.2248] },
  bogura: { name: 'Satmatha Bus Terminal, Bogura', short: 'Satmatha Terminal', point: [24.8481, 89.3730] },
  rangpur: { name: 'Kamarpara Bus Terminal, Rangpur', short: 'Kamarpara Terminal', point: [25.7439, 89.2547] },
  tangail: { name: 'Tangail Central Bus Terminal', short: 'Tangail Terminal', point: [24.2506, 89.9145] },
  chattogram: { name: 'Dampara / AK Khan Counter, Chattogram', short: 'Dampara Terminal', point: [22.3578, 91.8124] },
  chittagong: { name: 'Dampara / AK Khan Counter, Chattogram', short: 'Dampara Terminal', point: [22.3578, 91.8124] },
  sylhet: { name: 'Kadamtali Bus Terminal, Sylhet', short: 'Kadamtali Terminal', point: [24.8825, 91.8726] },
  barishal: { name: 'Nathullabad Bus Terminal, Barishal', short: 'Nathullabad Terminal', point: [22.7191, 90.3455] },
  barisal: { name: 'Nathullabad Bus Terminal, Barishal', short: 'Nathullabad Terminal', point: [22.7191, 90.3455] },
  cumilla: { name: 'Shashongacha Bus Terminal, Cumilla', short: 'Shashongacha Terminal', point: [23.4682, 91.1743] },
  comilla: { name: 'Shashongacha Bus Terminal, Cumilla', short: 'Shashongacha Terminal', point: [23.4682, 91.1743] },
  mymensingh: { name: 'Maskanda Bus Terminal, Mymensingh', short: 'Maskanda Terminal', point: [24.7392, 90.4090] },
  "cox's bazar": { name: "Dolphin More Bus Terminal, Cox's Bazar", short: "Dolphin More Terminal", point: [21.4285, 92.0068] },
};

// Choose the most appropriate real terminal for a city (and optional destination for Dhaka).
export function resolveTerminal(city, destination = '') {
  const key = placeKey(city);
  if (key === 'dhaka') {
    const dest = placeKey(destination);
    if (['chattogram', 'chittagong', 'cumilla', 'comilla', 'sylhet', "cox's bazar", 'feni', 'noakhali'].includes(dest)) {
      return BUS_TERMINALS['dhaka-sayedabad'];
    }
    return BUS_TERMINALS.dhaka; // Gabtoli for Rajshahi, Khulna, Jessore, Bogura, Rangpur, etc.
  }
  return BUS_TERMINALS[key] || null;
}

// Unique terminals list for drawing terminal markers on the map.
export function uniqueTerminals(buses = []) {
  const map = new Map();
  for (const b of buses) {
    if (!b.parked?.terminalName || !b.parked?.terminalPoint) continue;
    if (!map.has(b.parked.terminalName)) {
      map.set(b.parked.terminalName, {
        name: b.parked.terminalName,
        short: b.parked.terminalShort || b.parked.terminalName,
        point: b.parked.terminalPoint,
        count: 0,
      });
    }
    map.get(b.parked.terminalName).count += 1;
  }
  return [...map.values()];
}
