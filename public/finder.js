// Dates come from two different ICAI portals. Treat both as calendar days, never local instants.
const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');

export function isoDay(raw) {
  const match = /^(\d{1,2})[-/](\d{1,2}|[A-Z]{3})[-/](\d{4})$/i.exec(String(raw).trim());
  if (!match) return '';
  const [, day, month, year] = match;
  const m = Number(month) || months.indexOf(month.toUpperCase()) + 1;
  const date = new Date(Date.UTC(+year, m - 1, +day));
  return date.getUTCFullYear() === +year && date.getUTCMonth() === m - 1 && date.getUTCDate() === +day
    ? date.toISOString().slice(0, 10) : '';
}

export function displayDate(raw) {
  const iso = isoDay(raw);
  if (!iso) return raw || '';
  return new Date(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
}

export function displayTime(raw) {
  return String(raw || '').replace(/(\d{1,2})-(\d{1,2})-(AM|PM)/gi,
    (_, hour, min, period) => hour + ':' + min.padStart(2, '0') + ' ' + period);
}

// Keep source indices so sorting and filtering never change which item is monitored.
export function results(rows, spom, { openOnly, from, sort }) {
  const matches = (date, seats) => (!openOnly || seats > 0) && (!from || isoDay(date) >= from);
  const items = [];
  rows.forEach((row, index) => {
    if (spom) {
      const dates = (row.dates || []).filter(d => matches(d.date, d.totalSeats))
        .sort((a, b) => isoDay(a.date).localeCompare(isoDay(b.date)));
      if (!dates.length && (from || openOnly)) return;
      const seats = dates.reduce((sum, d) => sum + Number(d.totalSeats || 0), 0);
      items.push({ index, dates, seats, day: isoDay(dates[0]?.date) });
    } else if (matches(row.fromDate, row.availableSeats)) {
      items.push({ index, seats: Number(row.availableSeats), day: isoDay(row.fromDate) });
    }
  });
  return items.sort((a, b) => (sort === 'seats' && b.seats - a.seats)
    || (a.day || '9999').localeCompare(b.day || '9999') || b.seats - a.seats);
}

function calendarText(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/[,;]/g, '\\$&');
}

function foldLine(line) {
  let bytes = 0;
  let folded = '';
  const encoder = new TextEncoder();
  for (const char of line) {
    const length = encoder.encode(char).length;
    if (bytes + length > 75) {
      folded += '\r\n ';
      bytes = 1;
    }
    bytes += length;
    folded += char;
  }
  return folded;
}

// Export one transparent date range. We don't know which individual days are teaching days.
export function calendarFile({ start, end, id, title, location, note }) {
  const first = isoDay(start);
  const last = isoDay(end || start);
  if (!first || last < first) return null;
  const next = new Date(Date.parse(last) + 86400000).toISOString().slice(0, 10);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ICAI Batch Monitor//Seat finder//EN',
    'BEGIN:VEVENT', 'UID:' + encodeURIComponent(id + '-' + first) + '@icai-batch-monitor.pages.dev',
    'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'DTSTART;VALUE=DATE:' + first.replaceAll('-', ''), 'DTEND;VALUE=DATE:' + next.replaceAll('-', ''),
    'SUMMARY:' + calendarText(title), 'LOCATION:' + calendarText(location),
    'DESCRIPTION:' + calendarText(note + '\nVerify dates and registration on the ICAI portal.'),
    'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR', '',
  ].map(foldLine).join('\r\n');
}
