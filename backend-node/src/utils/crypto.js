import crypto from 'node:crypto';

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function randomOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function timingSafeEqualHexOrString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hmacSha256Hex(secret, rawBufferOrString) {
  return crypto.createHmac('sha256', secret).update(rawBufferOrString).digest('hex');
}

export function sanitizeDisplayFilename(name) {
  const base = String(name || 'document.pdf')
    .replace(/[/\\]/g, '_')
    .replace(/[^\w.\- ()]/g, '')
    .trim()
    .slice(0, 140);
  if (!base) return 'document.pdf';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}
