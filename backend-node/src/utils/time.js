export function isValidTimezone(tz) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function formatInTimezone(dateInput, timeZone = 'Asia/Kolkata') {
  const d = new Date(dateInput);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatTimeRangeInTimezone(startUtc, endUtc, timeZone = 'Asia/Kolkata') {
  const fmt = new Intl.DateTimeFormat('en-IN', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${fmt.format(new Date(startUtc))} - ${fmt.format(new Date(endUtc))}`;
}

/**
 * Computes the UTC [start, end) range for a local YYYY-MM-DD calendar date in `timeZone`.
 */
export function getUtcDayBoundsForTimezone(dateStr, timeZone = 'Asia/Kolkata') {
  const [y, m, d] = dateStr.split('-').map(Number);
  // Start with UTC midnight and calculate the timezone offset at that instant.
  const approxUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  const tzParts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .formatToParts(approxUtc)
    .reduce((acc, p) => {
      if (p.type !== 'literal') acc[p.type] = Number(p.value);
      return acc;
    }, {});
  const hour = tzParts.hour === 24 ? 0 : tzParts.hour;
  const tzAsUtcMs = Date.UTC(tzParts.year, tzParts.month - 1, tzParts.day, hour, tzParts.minute, tzParts.second);
  const offsetMs = tzAsUtcMs - approxUtc.getTime();
  const startUtc = new Date(approxUtc.getTime() - offsetMs);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000);
  return { startUtc, endUtc };
}

export function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart) < new Date(bEnd) && new Date(aEnd) > new Date(bStart);
}
