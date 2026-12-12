// Penyimpanan catatan login murid.
// - Upstash Redis lewat REST (tanpa dependensi npm): dipakai di Vercel.
// - Memori: hanya untuk pengembangan lokal (data hilang saat server dimatikan).
// Antarmuka sama: recordLogin, listUsers, recentEvents, hit, failCount, addFail.

const MAX_EVENTS = 200;

export function createMemoryStore() {
  const users = new Map();
  const events = [];
  const fails = new Map();
  return {
    kind: 'memory',
    async recordLogin(u, now) {
      const prev = users.get(u.id);
      users.set(u.id, {
        kelas: u.kelas, absen: u.absen,
        name: u.name || prev?.name || '',
        first: prev?.first ?? now, last: now, count: (prev?.count || 0) + 1,
      });
      events.unshift({ kelas: u.kelas, absen: u.absen, name: u.name || prev?.name || '', at: now });
      events.length = Math.min(events.length, MAX_EVENTS);
    },
    async listUsers() { return [...users.values()]; },
    async recentEvents(n) { return events.slice(0, n); },
    // Menambah hitungan dan mengembalikan nilai terbaru (jendela waktu bergulir dari hit pertama).
    async hit(key, windowSec, now) {
      const f = fails.get(key);
      if (f && f.until > now) { f.n++; return f.n; }
      fails.set(key, { n: 1, until: now + windowSec * 1000 });
      return 1;
    },
    async failCount(key, now) {
      const f = fails.get(`fail:${key}`);
      return f && f.until > now ? f.n : 0;
    },
    async addFail(key, windowSec, now) { await this.hit(`fail:${key}`, windowSec, now); },
  };
}

export function createUpstashStore({ url, token, fetchImpl = fetch }) {
  const base = url.replace(/\/+$/, '');

  async function pipeline(commands) {
    const res = await fetchImpl(`${base}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
    });
    if (!res.ok) throw new Error(`Upstash ${res.status}`);
    const out = await res.json();
    return out.map((x) => {
      if (x && x.error) throw new Error(x.error);
      return x ? x.result : null;
    });
  }

  // HGETALL bisa berbentuk larik datar [k, v, k, v] atau objek, tergantung versi API.
  const toObject = (r) => {
    if (!r) return {};
    if (Array.isArray(r)) { const o = {}; for (let i = 0; i + 1 < r.length; i += 2) o[r[i]] = r[i + 1]; return o; }
    return r;
  };

  return {
    kind: 'upstash',
    async recordLogin(u, now) {
      const key = `am:u:${u.id}`;
      const fields = ['kelas', u.kelas, 'absen', String(u.absen), 'last', String(now)];
      if (u.name) fields.push('name', u.name);
      await pipeline([
        ['SADD', 'am:ids', u.id],
        ['HSETNX', key, 'first', String(now)],
        ['HSET', key, ...fields],
        ['HINCRBY', key, 'count', '1'],
        ['LPUSH', 'am:events', JSON.stringify({ id: u.id, kelas: u.kelas, absen: u.absen, name: u.name, at: now })],
        ['LTRIM', 'am:events', '0', String(MAX_EVENTS - 1)],
      ]);
    },
    async listUsers() {
      const [ids] = await pipeline([['SMEMBERS', 'am:ids']]);
      if (!Array.isArray(ids) || !ids.length) return [];
      const rows = await pipeline(ids.map((id) => ['HGETALL', `am:u:${id}`]));
      return rows.map(toObject).filter((o) => o.kelas !== undefined).map((o) => ({
        kelas: String(o.kelas), absen: Number(o.absen), name: String(o.name || ''),
        first: Number(o.first), last: Number(o.last), count: Number(o.count) || 0,
      }));
    },
    async recentEvents(n) {
      const [rows] = await pipeline([['LRANGE', 'am:events', '0', String(n - 1)]]);
      return (rows || []).map((s) => { try { return JSON.parse(s); } catch { return null; } })
        .filter(Boolean).map((e) => ({ kelas: e.kelas, absen: e.absen, name: e.name || '', at: e.at }));
    },
    // SET ... NX EX membuat kunci beserta kedaluwarsanya hanya jika belum ada, lalu INCR menaikkan hitungan.
    // Keduanya satu pipeline, jadi tidak mungkin ada hitungan tanpa kedaluwarsa (yang akan memblokir IP selamanya).
    async hit(key, windowSec) {
      const k = `am:rl:${key}`;
      const res = await pipeline([['SET', k, '0', 'EX', String(windowSec), 'NX'], ['INCR', k]]);
      return Number(res[1]);
    },
    async failCount(key) {
      const [n] = await pipeline([['GET', `am:rl:fail:${key}`]]);
      return Number(n) || 0;
    },
    async addFail(key, windowSec) { await this.hit(`fail:${key}`, windowSec); },
  };
}

// Memilih penyimpanan dari environment variable.
// Di Vercel tanpa Upstash dikembalikan null (artinya "belum dikonfigurasi"), karena memori tidak bertahan antar-permintaan.
export function resolveStore(env = process.env, fetchImpl = fetch) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) return createUpstashStore({ url, token, fetchImpl });
  if (!env.VERCEL) return createMemoryStore();
  return null;
}
