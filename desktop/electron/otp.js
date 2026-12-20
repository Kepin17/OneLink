// Kode OTP dari notifikasi HP. Fungsi murni, diuji di otp.test.js.

const KEYWORDS = /\b(otp|kode|code|verifikasi|verification|verify|pin|token|sandi|passcode|one[- ]time|login|masuk)\b/i;
// Bukan OTP: nominal uang, nomor telepon, tanggal, jam
const NOT_CODE = /(rp\.?\s?|idr\s?|\$|€)\s*$|[+/]\s*$|\d[.,]$/i;

/**
 * Cari kode OTP (4 sampai 8 angka) di notifikasi yang menyebut kode/OTP/verifikasi.
 * Mengembalikan { code, from } atau null. `from` = nama app atau judul notifikasi (pengirim).
 */
export function extractOtp({ app = '', title = '', text = '' } = {}) {
  const body = `${title}\n${text}`;
  if (!KEYWORDS.test(body)) return null;
  // Kode yang ditulis berkelompok, mis. "123-456" atau "123 456"
  const split = body.match(/(?<![\d+])(\d{3})[- ](\d{3})(?!\d)/);
  if (split) return { code: split[1] + split[2], from: (title || app).trim().slice(0, 60) || 'HP' };
  for (const m of body.matchAll(/(?<![\d+])(\d{4,8})(?![\d])/g)) {
    const before = body.slice(Math.max(0, m.index - 6), m.index);
    const after = body.slice(m.index + m[1].length, m.index + m[1].length + 3);
    if (NOT_CODE.test(before) || /^[:.,/]\d/.test(after) || /^\s?(rb|ribu|jt|juta)\b/i.test(after)) continue;
    if (/^(19|20)\d{2}$/.test(m[1]) && /\b(19|20)\d{2}\b/.test(body) && /(jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)/i.test(body)) continue;
    return { code: m[1], from: (title || app).trim().slice(0, 60) || 'HP' };
  }
  return null;
}

/** "482913" -> "••••13": cukup untuk mengenali kode, tanpa memperlihatkannya. */
export const maskCode = (code) => '•'.repeat(Math.max(0, code.length - 2)) + code.slice(-2);
