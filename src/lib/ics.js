// Calendar file (.ics) for a confirmed ticket. Pure functions so they can be unit tested.
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

// RFC 5545 lines must be at most 75 octets; fold longer ones with CRLF + space.
function fold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); }
  out.push(rest);
  return out.join('\r\n');
}

export function ticketCalendar(booking) {
  const t = booking.trip;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bookify//Ticket//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${booking.pnr}@bookify`,
    `DTSTAMP:${stamp(booking.confirmedAt || t.departureAt)}`,
    `DTSTART:${stamp(t.departureAt)}`,
    `DTEND:${stamp(t.arrivalAt)}`,
    `SUMMARY:${esc(`Bus ${t.origin} to ${t.destination} (${t.operator})`)}`,
    `LOCATION:${esc(booking.boarding ? `${booking.boarding.name}${booking.boarding.address ? ', ' + booking.boarding.address : ''}` : t.origin)}`,
    `DESCRIPTION:${esc(`PNR ${booking.pnr}. Seats ${booking.seats.map((s) => s.seat).join(', ')}. Arrive 20 minutes early with a photo ID.`)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Your bus leaves in 3 hours', 'TRIGGER:-PT3H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function downloadCalendar(booking) {
  const blob = new Blob([ticketCalendar(booking)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bookify-${booking.pnr}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
