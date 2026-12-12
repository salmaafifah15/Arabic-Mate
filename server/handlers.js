// Logika endpoint pencatatan login. Hanya memakai API Node polos (statusCode, setHeader, end)
// sehingga sama persis di Vercel, server lokal (npm run dev), maupun pengujian.
import { createHash, timingSafeEqual } from 'node:crypto';
import { resolveStore } from './store.js';

export const KELAS_RE = /^[A-Za-z0-9 _-]{1,12}$/;
// Satu sekolah sering memakai satu IP bersama, jadi batas dibuat longgar: cukup menahan banjir data, bukan murid sungguhan.
export const LOGIN_LIMIT = { max: 300, windowSec: 600 };   // per alamat IP
const AUTH_LIMIT = { max: 8, windowSec: 900 };     // percobaan kunci salah per alamat IP
const MIN_KEY_LENGTH = 6;

const sha = (s) => createHash('sha256').update(String(s)).digest();
const sameSecret = (a, b) => timingSafeEqual(sha(a), sha(b));

function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

function clientKey(req) {
  const fwd = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown');
  return createHash('sha256').update(fwd.split(',')[0].trim()).digest('hex').slice(0, 24);
}

function readBody(req) {
  const b = req.body;
  if (b && typeof b === 'object') return b;
  if (typeof b === 'string') { try { return JSON.parse(b); } catch { return null; } }
  return null;
}

export function cleanLogin(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kelas = String(raw.kelas ?? '').trim();
  const absen = Number(raw.absen);
  if (!KELAS_RE.test(kelas) || !Number.isInteger(absen) || absen < 1 || absen > 99) return null;
  // Nama hanya ditampilkan setelah di-escape di sisi klien; di sini dibuang karakter kontrol dan tanda kurung sudut.
  const name = String(raw.nama ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return { id: `${kelas.toLowerCase()}:${absen}`, kelas, absen, name };
}

export function createHandlers({ getStore = () => resolveStore(), env = process.env, now = () => Date.now() } = {}) {
  let cached;
  const store = () => (cached === undefined ? (cached = getStore()) : cached);

  async function login(req, res) {
    if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    const s = store();
    if (!s) return send(res, 503, { error: 'not_configured' });
    const user = cleanLogin(readBody(req));
    if (!user) return send(res, 400, { error: 'invalid' });
    try {
      const n = await s.hit(`login:${clientKey(req)}`, LOGIN_LIMIT.windowSec, now());
      if (n > LOGIN_LIMIT.max) return send(res, 429, { error: 'rate_limited' });
      await s.recordLogin(user, now());
      return send(res, 200, { ok: true });
    } catch {
      return send(res, 503, { error: 'store_unavailable' });
    }
  }

  async function logins(req, res) {
    if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
    const adminKey = env.ADMIN_KEY;
    if (!adminKey || String(adminKey).length < MIN_KEY_LENGTH) return send(res, 503, { error: 'admin_not_configured' });
    const s = store();
    if (!s) return send(res, 503, { error: 'not_configured' });
    try {
      const who = clientKey(req);
      if ((await s.failCount(who, now())) >= AUTH_LIMIT.max) return send(res, 429, { error: 'rate_limited' });
      const given = req.headers['x-admin-key'];
      if (typeof given !== 'string' || !sameSecret(given, adminKey)) {
        await s.addFail(who, AUTH_LIMIT.windowSec, now());
        return send(res, 401, { error: 'unauthorized' });
      }
      const [users, events] = await Promise.all([s.listUsers(), s.recentEvents(30)]);
      users.sort((a, b) => b.last - a.last);
      return send(res, 200, { ok: true, now: now(), users, events });
    } catch {
      return send(res, 503, { error: 'store_unavailable' });
    }
  }

  return { login, logins };
}
