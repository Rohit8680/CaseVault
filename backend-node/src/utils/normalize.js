const CORP_SUFFIXES = /\b(pvt|private|ltd|limited|llp|inc|incorporated|corp|corporation|co|company|and|&|m\/s|shri|smt|mr|mrs|ms)\b/gi;

export function normalizePartyName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(CORP_SUFFIXES, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugifyFirmName(name) {
  return String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
