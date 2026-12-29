export function formatDateTime(utcIso, timeZone = 'Asia/Kolkata') {
  if (!utcIso) return '-';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(utcIso));
  } catch {
    return new Date(utcIso).toISOString();
  }
}

export function formatDateOnly(utcIso, timeZone = 'Asia/Kolkata') {
  if (!utcIso) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(utcIso));
}

export function formatInrFromPaise(paise) {
  const value = Number(paise || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const CATEGORY_LABELS = {
  CIVIL: 'Civil Dispute',
  CRIMINAL: 'Criminal Case',
  CORPORATE: 'Corporate / Business',
  FAMILY: 'Family / Matrimonial',
  WRIT: 'High Court Writ (Govt / Rights)',
  TAX: 'Taxation',
  ARBITRATION: 'Arbitration',
  OTHER: 'Other',
};

export function formatCategory(category) {
  return CATEGORY_LABELS[category] || category || '-';
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
