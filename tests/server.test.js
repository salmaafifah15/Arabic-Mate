import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandlers, cleanLogin, LOGIN_LIMIT } from '../server/handlers.js';
import { createMemoryStore, createUpstashStore, resolveStore } from '../server/store.js';

const mkRes = () => ({ statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } });
async function call(fn, { method = 'GET', headers = {}, body, ip = '10.0.0.1', url = '/' } = {}) {
  const res = mkRes();
  await fn({ method, url, headers: { 'x-forwarded-for': ip, ...headers }, body }, res);
  return { status: res.statusCode, json: JSON.parse(res.body), headers: res.headers };
}

// Emulator Redis REST mini: cukup untuk perintah yang dipakai server/store.js.
function fakeUpstash() {
  const strings = new Map(), sets = new Map(), hashes = new Map(), lists = new Map(), log = [];
  const run = ([cmd, ...a]) => {
    log.push([cmd, ...a]);
    switch (cmd) {
      case 'SADD': { const s = sets.get(a[0]) || new Set(); const had = s.has(a[1]); s.add(a[1]); sets.set(a[0], s); return had ? 0 : 1; }
      case 'SMEMBERS': return [...(sets.get(a[0]) || [])];
      case 'HSETNX': { const h = hashes.get(a[0]) || new Map(); hashes.set(a[0], h); if (h.has(a[1])) return 0; h.set(a[1], a[2]); return 1; }
      case 'HSET': { const h = hashes.get(a[0]) || new Map(); hashes.set(a[0], h); for (let i = 1; i < a.length; i += 2) h.set(a[i], a[i + 1]); return (a.length - 1) / 2; }
      case 'HINCRBY': { const h = hashes.get(a[0]) || new Map(); hashes.set(a[0], h); const v = Number(h.get(a[1]) || 0) + Number(a[2]); h.set(a[1], String(v)); return v; }
      case 'HGETALL': return [...(hashes.get(a[0]) || new Map())].flat();
      case 'LPUSH': { const l = lists.get(a[0]) || []; l.unshift(a[1]); lists.set(a[0], l); return l.length; }
      case 'LTRIM': { const l = lists.get(a[0]) || []; lists.set(a[0], l.slice(Number(a[1]), Number(a[2]) + 1)); return 'OK'; }
      case 'LRANGE': return (lists.get(a[0]) || []).slice(Number(a[1]), Number(a[2]) + 1);
      case 'INCR': { const v = Number(strings.get(a[0]) || 0) + 1; strings.set(a[0], String(v)); return v; }
      case 'SET': { if (a.includes('NX') && strings.has(a[0])) return null; strings.set(a[0], a[1]); return 'OK'; }
      case 'EXPIRE': return 1;
      case 'GET': return strings.has(a[0]) ? strings.get(a[0]) : null;
      default: throw new Error(`perintah tidak didukung: ${cmd}`);
    }
  };
  const fetchImpl = async (url, init) => {
    assert.equal(url, 'https://redis.example/pipeline');
    assert.equal(init.headers.Authorization, 'Bearer tok');
    const cmds = JSON.parse(init.body);
    return { ok: true, json: async () => cmds.map((c) => ({ result: run(c) })) };
  };
  return { fetchImpl, log };
}

const stores = {
  memori: () => createMemoryStore(),
  upstash: () => createUpstashStore({ url: 'https://redis.example/', token: 'tok', fetchImpl: fakeUpstash().fetchImpl }),
};

test('cleanLogin menerima data valid dan menolak yang salah', () => {
  assert.deepEqual(cleanLogin({ kelas: ' 7A ', absen: '12', nama: 'Budi' }), { id: '7a:12', kelas: '7A', absen: 12, name: 'Budi' });
  assert.equal(cleanLogin({ kelas: '7A', absen: 0 }), null);
  assert.equal(cleanLogin({ kelas: '7A', absen: 100 }), null);
  assert.equal(cleanLogin({ kelas: '7A', absen: 1.5 }), null);
  assert.equal(cleanLogin({ kelas: '', absen: 1 }), null);
  assert.equal(cleanLogin({ kelas: 'kelas-terlalu-panjang', absen: 1 }), null);
  assert.equal(cleanLogin({ kelas: '7<A>', absen: 1 }), null);
  assert.equal(cleanLogin(null), null);
  assert.equal(cleanLogin('x'), null);
});

test('cleanLogin membuang karakter kontrol dan kurung sudut dari nama, dan membatasi panjangnya', () => {
  const u = cleanLogin({ kelas: '7A', absen: 1, nama: '  <img src=x onerror=alert(1)>\u0000Si\n  Budi ' });
  assert.ok(!/[<>\u0000\n]/.test(u.name));
  assert.equal(cleanLogin({ kelas: '7A', absen: 1, nama: 'x'.repeat(200) }).name.length, 60);
  assert.equal(cleanLogin({ kelas: '7A', absen: 1 }).name, '');
});

for (const [nama, make] of Object.entries(stores)) {
  test(`[${nama}] login tercatat, jumlah naik, nama lama dipertahankan, urut terbaru dulu`, async () => {
    let t = 1_000;
    const h = createHandlers({ getStore: make, env: { ADMIN_KEY: 'rahasia123' }, now: () => (t += 1000) });
    assert.equal((await call(h.login, { method: 'POST', body: { kelas: '7A', absen: 3, nama: 'Sari' } })).status, 200);
    assert.equal((await call(h.login, { method: 'POST', body: { kelas: '7B', absen: 1, nama: 'Dewi' } })).status, 200);
    assert.equal((await call(h.login, { method: 'POST', body: { kelas: '7a', absen: 3 } })).status, 200); // tanpa nama, huruf kecil = murid sama

    const r = await call(h.logins, { headers: { 'x-admin-key': 'rahasia123' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.users.length, 2);
    const sari = r.json.users.find((u) => u.absen === 3);
    assert.equal(sari.count, 2);
    assert.equal(sari.name, 'Sari');
    assert.ok(sari.first < sari.last);
    assert.equal(r.json.users[0].absen, 3, 'yang terakhir masuk tampil paling atas');
    assert.equal(r.json.events.length, 3);
    assert.equal(r.json.events[0].absen, 3);
  });
}

test('login: metode salah, data tidak valid, dan penyimpanan belum dikonfigurasi', async () => {
  const h = createHandlers({ getStore: stores.memori, env: {} });
  const get = await call(h.login, { method: 'GET' });
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, 'POST');
  assert.equal((await call(h.login, { method: 'POST', body: { kelas: '', absen: 1 } })).status, 400);
  assert.equal((await call(h.login, { method: 'POST', body: undefined })).status, 400);
  assert.equal((await call(h.login, { method: 'POST', body: '{"kelas":"7A","absen":5}' })).status, 200, 'body berupa string JSON tetap dibaca');
  const none = createHandlers({ getStore: () => null, env: { ADMIN_KEY: 'rahasia123' } });
  const r = await call(none.login, { method: 'POST', body: { kelas: '7A', absen: 1 } });
  assert.equal(r.status, 503);
  assert.equal(r.json.error, 'not_configured');
});

test('login: dibatasi per IP dengan batas longgar untuk jaringan sekolah, IP lain tidak ikut terblokir', async () => {
  assert.ok(LOGIN_LIMIT.max >= 200, 'satu IP sekolah harus cukup untuk beberapa kelas');
  const h = createHandlers({ getStore: stores.memori, env: {} });
  for (let i = 0; i < LOGIN_LIMIT.max; i++) assert.equal((await call(h.login, { method: 'POST', body: { kelas: '7A', absen: 1 }, ip: '9.9.9.9' })).status, 200);
  assert.equal((await call(h.login, { method: 'POST', body: { kelas: '7A', absen: 1 }, ip: '9.9.9.9' })).status, 429);
  assert.equal((await call(h.login, { method: 'POST', body: { kelas: '7A', absen: 1 }, ip: '8.8.8.8' })).status, 200);
});

test('daftar login: wajib kunci admin yang benar, tidak menerima kunci lewat URL, dan tidak disimpan cache', async () => {
  const h = createHandlers({ getStore: stores.memori, env: { ADMIN_KEY: 'rahasia123' } });
  await call(h.login, { method: 'POST', body: { kelas: '7A', absen: 1 } });
  assert.equal((await call(h.logins)).status, 401);
  assert.equal((await call(h.logins, { headers: { 'x-admin-key': 'salah' } })).status, 401);
  const viaQuery = await call(h.logins, { url: '/api/logins?key=rahasia123&x-admin-key=rahasia123' });
  assert.equal(viaQuery.status, 401, 'kunci di URL (yang bisa masuk log server) tidak diterima');
  const ok = await call(h.logins, { headers: { 'x-admin-key': 'rahasia123' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['cache-control'], 'no-store');
  assert.equal((await call(h.logins, { method: 'POST', headers: { 'x-admin-key': 'rahasia123' } })).status, 405);
});

test('daftar login: ditolak bila ADMIN_KEY belum diatur atau terlalu pendek', async () => {
  for (const env of [{}, { ADMIN_KEY: '' }, { ADMIN_KEY: '123' }]) {
    const h = createHandlers({ getStore: stores.memori, env });
    const r = await call(h.logins, { headers: { 'x-admin-key': env.ADMIN_KEY || 'x' } });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'admin_not_configured');
  }
});

test('daftar login: setelah 8 kunci salah, IP itu dikunci walau kemudian memakai kunci benar', async () => {
  const h = createHandlers({ getStore: stores.memori, env: { ADMIN_KEY: 'rahasia123' } });
  for (let i = 0; i < 8; i++) assert.equal((await call(h.logins, { headers: { 'x-admin-key': 'tebakan' + i }, ip: '5.5.5.5' })).status, 401);
  assert.equal((await call(h.logins, { headers: { 'x-admin-key': 'rahasia123' }, ip: '5.5.5.5' })).status, 429);
  assert.equal((await call(h.logins, { headers: { 'x-admin-key': 'rahasia123' }, ip: '6.6.6.6' })).status, 200);
});

test('kegagalan penyimpanan menghasilkan 503, bukan error mentah', async () => {
  const broken = { hit: async () => { throw new Error('down'); }, failCount: async () => { throw new Error('down'); }, addFail: async () => {} };
  const h = createHandlers({ getStore: () => broken, env: { ADMIN_KEY: 'rahasia123' } });
  assert.equal((await call(h.login, { method: 'POST', body: { kelas: '7A', absen: 1 } })).status, 503);
  assert.equal((await call(h.logins, { headers: { 'x-admin-key': 'rahasia123' } })).status, 503);
});

test('store Upstash: hit() menaikkan hitungan dan selalu memasang kedaluwarsa dalam pipeline yang sama', async () => {
  const fake = fakeUpstash();
  const s = createUpstashStore({ url: 'https://redis.example', token: 'tok', fetchImpl: fake.fetchImpl });
  assert.equal(await s.hit('login:abc', 600), 1);
  assert.equal(await s.hit('login:abc', 600), 2);
  assert.equal(await s.hit('login:abc', 600), 3);
  const sets = fake.log.filter((c) => c[0] === 'SET');
  assert.equal(sets.length, 3);
  assert.ok(sets.every((c) => c.includes('EX') && c.includes('600') && c.includes('NX')), 'setiap hit memastikan ada kedaluwarsa');
  assert.ok(!fake.log.some((c) => c[0] === 'EXPIRE'), 'tidak ada panggilan EXPIRE terpisah yang bisa gagal sendirian');
  await s.recordLogin({ id: '7a:3', kelas: '7A', absen: 3, name: '' }, 5000);
  const users = await s.listUsers();
  assert.deepEqual(users, [{ kelas: '7A', absen: 3, name: '', first: 5000, last: 5000, count: 1 }]);
  assert.ok(fake.log.some((c) => c[0] === 'LTRIM' && c[3] === '199'), 'riwayat dibatasi 200 entri');
});

test('store Upstash: respons galat dari Redis dilempar sebagai error', async () => {
  const s = createUpstashStore({ url: 'https://r.example', token: 't', fetchImpl: async () => ({ ok: true, json: async () => [{ error: 'WRONGTYPE' }] }) });
  await assert.rejects(s.listUsers());
  const s2 = createUpstashStore({ url: 'https://r.example', token: 't', fetchImpl: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(s2.listUsers());
});

test('resolveStore memilih penyimpanan sesuai environment', () => {
  assert.equal(resolveStore({ UPSTASH_REDIS_REST_URL: 'https://x', UPSTASH_REDIS_REST_TOKEN: 't' }).kind, 'upstash');
  assert.equal(resolveStore({ KV_REST_API_URL: 'https://x', KV_REST_API_TOKEN: 't', VERCEL: '1' }).kind, 'upstash');
  assert.equal(resolveStore({ VERCEL: '1' }), null, 'di Vercel tanpa Redis = belum dikonfigurasi, bukan memori');
  assert.equal(resolveStore({}).kind, 'memory');
});
