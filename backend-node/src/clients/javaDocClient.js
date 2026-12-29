import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

function mapJavaError(status, payload) {
  const errObj = payload?.error || {};
  const code = errObj.code || 'DOC_ENGINE_ERROR';
  const msg = errObj.message || 'Document engine rejected the request.';
  const mappedStatus = status >= 400 && status < 600 ? status : 502;
  return new AppError(mappedStatus, code, msg);
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new AppError(504, 'DOC_ENGINE_TIMEOUT', 'Document engine request timed out.');
    }
    throw new AppError(503, 'DOC_ENGINE_UNAVAILABLE', 'Document engine service is temporarily unavailable.');
  } finally {
    clearTimeout(timer);
  }
}

function baseHeaders(requestId, contentType, contentLength) {
  const headers = {
    'X-Internal-Token': env.INTERNAL_SERVICE_TOKEN,
    'Content-Type': contentType,
    'Content-Length': String(contentLength),
  };
  if (requestId) headers['X-Request-Id'] = requestId;
  return headers;
}

/**
 * Encodes manifest JSON + PDF buffers into length-prefixed binary format:
 *   [uint32 BE manifestLen][manifest UTF-8 JSON]
 *   [uint32 BE pdf1Len][pdf1 bytes]...
 */
export function buildLengthPrefixedPack(manifest, pdfBuffers) {
  const manifestBuf = Buffer.from(JSON.stringify(manifest), 'utf8');
  const chunks = [];

  const manifestLenBuf = Buffer.alloc(4);
  manifestLenBuf.writeUInt32BE(manifestBuf.length, 0);
  chunks.push(manifestLenBuf, manifestBuf);

  for (const pdfBuf of pdfBuffers) {
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(pdfBuf.length, 0);
    chunks.push(lenBuf, pdfBuf);
  }

  return Buffer.concat(chunks);
}

export const javaDocClient = {
  async validateAndHash(pdfBuffer, { requestId, purpose = 'UPLOAD' } = {}) {
    const url = `${env.JAVA_DOC_ENGINE_URL.replace(/\/$/, '')}/internal/v1/pdf/validate-and-hash`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          ...baseHeaders(requestId, 'application/pdf', pdfBuffer.length),
          'X-Purpose': purpose,
        },
        body: pdfBuffer,
      },
      15_000,
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw mapJavaError(res.status, data);
    return data;
  },

  async mergeBriefPack(manifest, pdfBuffers, { requestId } = {}) {
    const pack = buildLengthPrefixedPack(manifest, pdfBuffers);
    const url = `${env.JAVA_DOC_ENGINE_URL.replace(/\/$/, '')}/internal/v1/pdf/merge-brief-pack`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: baseHeaders(requestId, 'application/octet-stream', pack.length),
        body: pack,
      },
      45_000,
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw mapJavaError(res.status, errData);
    }
    const arrayBuf = await res.arrayBuffer();
    return {
      pdfBuffer: Buffer.from(arrayBuf),
      sha256Hex: res.headers.get('x-sha256-hex') || '',
      pageCount: Number(res.headers.get('x-page-count') || 0),
    };
  },

  async generateCauseListPdf(payload, { requestId } = {}) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const url = `${env.JAVA_DOC_ENGINE_URL.replace(/\/$/, '')}/internal/v1/pdf/generate/cause-list`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: baseHeaders(requestId, 'application/json', body.length),
        body,
      },
      15_000,
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw mapJavaError(res.status, errData);
    }
    return {
      pdfBuffer: Buffer.from(await res.arrayBuffer()),
      sha256Hex: res.headers.get('x-sha256-hex') || '',
      pageCount: Number(res.headers.get('x-page-count') || 0),
    };
  },

  async generateFeeReceiptPdf(payload, { requestId } = {}) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const url = `${env.JAVA_DOC_ENGINE_URL.replace(/\/$/, '')}/internal/v1/pdf/generate/fee-receipt`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: baseHeaders(requestId, 'application/json', body.length),
        body,
      },
      15_000,
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw mapJavaError(res.status, errData);
    }
    return {
      pdfBuffer: Buffer.from(await res.arrayBuffer()),
      sha256Hex: res.headers.get('x-sha256-hex') || '',
      pageCount: Number(res.headers.get('x-page-count') || 0),
    };
  },
};
