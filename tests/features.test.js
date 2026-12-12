import test from 'node:test';
import assert from 'node:assert/strict';
import { themes } from '../src/data.js';
import { phrasesByTheme, PHRASE_PER_THEME } from '../src/phrases.js';
import { MOODS, hz, buildNotes, makePhraseGenerator, mulberry32, createRenderer, createBacksound } from '../src/music.js';

/* ---------- Frasa ---------- */
const ARABIC_LETTER = /[\u0621-\u064A]/;
const HARAKAT = /[\u064B-\u0652]/g;

test('Setiap tema punya 10 frasa lengkap (Arab, transliterasi, arti, konteks)', () => {
  assert.deepEqual(Object.keys(phrasesByTheme).sort(), themes.map((t) => t.id).sort());
  for (const t of themes) {
    const list = phrasesByTheme[t.id];
    assert.equal(list.length, PHRASE_PER_THEME, t.id);
    for (const p of list) {
      assert.equal(p.length, 4, `${t.id}: ${p[0]}`);
      p.forEach((x) => assert.ok(typeof x === 'string' && x.trim().length > 1, `${t.id}: kolom kosong pada ${p[0]}`));
    }
  }
});

test('Frasa Arab berharakat, tanpa huruf Latin tercampur, dan tidak ada yang kembar', () => {
  const seen = new Set();
  for (const [id, list] of Object.entries(phrasesByTheme)) {
    for (const [ar, tr, , tip] of list) {
      assert.match(ar, ARABIC_LETTER, `${id}: tidak ada huruf Arab`);
      assert.ok((ar.match(HARAKAT) || []).length >= 3, `${id}: harakat kurang pada ${ar}`);
      assert.ok(!/[A-Za-z]/.test(ar), `${id}: huruf Latin pada kalimat Arab: ${ar}`);
      assert.ok(!seen.has(ar), `frasa kembar: ${ar}`);
      seen.add(ar);
      assert.ok(/^[A-Za-zāīūḥṣḍṭẓʿ’\- .,?!]+$/.test(tr), `${id}: transliterasi memuat karakter tak terduga: ${tr}`);
      // Kolom konteks boleh memuat contoh Arab, tetapi tetap kalimat utuh berakhiran titik.
      assert.ok(tip.endsWith('.') || tip.endsWith('؟'), `${id}: konteks tidak diakhiri titik: ${tip}`);
    }
  }
  assert.equal(seen.size, 60);
});

test('Jumlah kata pada transliterasi sejalan dengan kalimat Arab (menangkap salah ketik)', () => {
  for (const [id, list] of Object.entries(phrasesByTheme)) {
    for (const [ar, tr] of list) {
      const arWords = ar.replace(/[؟?!.]/g, '').trim().split(/\s+/).length;
      const trWords = tr.replace(/[?!.,]/g, '').trim().split(/\s+/).length;
      // wa- / bi- / l- dll. menempel pada kata Arab, jadi transliterasi boleh sedikit lebih banyak, tidak boleh jauh meleset.
      assert.ok(Math.abs(arWords - trWords) <= 2, `${id}: ${ar} (${arWords}) vs ${tr} (${trWords})`);
    }
  }
});

/* ---------- Musik: teori ---------- */
test('hz: A4 = 440 Hz dan D4 = 293,66 Hz; seperempat nada berada di antara dua semitone', () => {
  assert.equal(hz(0), 440);
  assert.ok(Math.abs(hz(-7) - 293.66) < 0.01);
  assert.ok(hz(0, 50) > hz(0) && hz(0, 50) < hz(1));
});

test('Setiap mood punya tangga nada naik 7 tingkat dan tempo masuk akal', () => {
  for (const [name, m] of Object.entries(MOODS)) {
    assert.equal(m.scale.length, 7, name);
    assert.equal(m.scale[0], 0, name);
    m.scale.forEach((c, i) => { if (i) assert.ok(c > m.scale[i - 1] && c < 1200, `${name}: tangga nada tidak menaik`); });
    assert.ok(m.bpm >= 40 && m.bpm <= 120, name);
    assert.ok(m.label && m.desc, name);
  }
  assert.ok(MOODS.tenang.scale.includes(350), 'Rast memakai terts netral (350 cent)');
  assert.ok(MOODS.syahdu.scale.includes(100) && MOODS.syahdu.scale.includes(400), 'Hijaz memakai interval 100 dan 400 cent');
  assert.ok(MOODS.ceria.scale.includes(150), 'Bayati memakai 150 cent');
  assert.equal(MOODS.ceria.rhythm, true);
  assert.equal(MOODS.tenang.rhythm, false);
});

test('buildNotes: terurut, unik, dan dalam rentang nyaman 200-900 Hz untuk semua mood', () => {
  for (const m of Object.values(MOODS)) {
    const notes = buildNotes(m);
    assert.ok(notes.length >= 12);
    notes.forEach((n, i) => {
      if (i) assert.ok(n.cents > notes[i - 1].cents && n.freq > notes[i - 1].freq);
      assert.ok(n.freq >= 200 && n.freq <= 900, `di luar rentang: ${n.freq}`);
    });
  }
});

test('Generator frasa: deterministik, 3-7 nada, menutup di tonika/kuint/oktaf, waktu menaik', () => {
  for (const m of Object.values(MOODS)) {
    const a = makePhraseGenerator(m, mulberry32(7)), b = makePhraseGenerator(m, mulberry32(7));
    const root = hz(m.root), allowed = [1, Math.pow(2, 700 / 1200), 2];
    for (let i = 0; i < 40; i++) {
      const p = a(), q = b();
      assert.deepEqual(p, q, 'benih sama harus menghasilkan frasa sama');
      assert.ok(p.events.length >= 3 && p.events.length <= 7);
      p.events.forEach((e, k) => { if (k) assert.ok(e.at > p.events[k - 1].at); assert.ok(e.vel > 0.55 && e.vel <= 1); });
      const ratio = p.events.at(-1).freq / root;
      assert.ok(allowed.some((r) => Math.abs(ratio - r) < 0.005), `penutup bukan tonika/kuint/oktaf: rasio ${ratio.toFixed(3)}`);
      assert.ok(p.length > p.events.at(-1).at + p.events.at(-1).len, 'ada jeda sebelum frasa berikutnya');
    }
  }
});

/* ---------- Musik: mesin dengan AudioContext tiruan ---------- */
function fakeContext() {
  const counts = {};
  const param = () => ({ value: 0, targets: [], setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime(v) { this.targets.push(v); } });
  const node = (kind, extra = {}) => {
    counts[kind] = (counts[kind] || 0) + 1;
    return { connect: (x) => x, disconnect() {}, start() {}, stop() {}, setPeriodicWave() {}, gain: param(), frequency: param(), detune: param(), Q: param(), delayTime: param(), pan: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), ...extra };
  };
  const ctx = {
    state: 'suspended', currentTime: 0, sampleRate: 8000, destination: {}, counts, resumed: 0, suspended: 0, closed: false,
    createGain: () => node('gain'), createOscillator: () => node('osc'), createBiquadFilter: () => node('filter'),
    createDynamicsCompressor: () => node('comp'), createConvolver: () => node('conv'), createDelay: () => node('delay'),
    createStereoPanner: () => node('pan'), createBufferSource: () => node('src'),
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }),
    createPeriodicWave: () => ({}),
    async resume() { ctx.resumed++; ctx.state = 'running'; },
    async suspend() { ctx.suspended++; ctx.state = 'suspended'; },
    async close() { ctx.closed = true; },
  };
  return ctx;
}
const noTimer = { setTimer: () => 1, clearTimer: () => {} };

test('createRenderer: menjadwalkan petikan (dan tabuhan hanya pada mood Ceria) tanpa galat', () => {
  for (const [name, m] of Object.entries(MOODS)) {
    const ctx = fakeContext();
    const r = createRenderer(ctx, { mood: name, random: mulberry32(3) });
    r.start(0);
    r.scheduleUntil(40);
    assert.ok(ctx.counts.osc > 6, `${name}: hanya ${ctx.counts.osc} osilator`);
    assert.ok(ctx.counts.src > 3, `${name}: klik pick/tabuhan tidak terjadwal`);
    const before = ctx.counts.osc;
    r.scheduleUntil(40);
    assert.equal(ctx.counts.osc, before, 'jadwal tidak boleh digandakan untuk rentang waktu yang sama');
    r.setMood(name === 'tenang' ? 'syahdu' : 'tenang');
    r.stop();
    assert.equal(m.rhythm, name === 'ceria');
  }
});

test('Mood Ceria membuat jauh lebih banyak bunyi per detik daripada Tenang (ada tabuhan)', () => {
  const total = (mood) => { const c = fakeContext(); const r = createRenderer(c, { mood, random: mulberry32(1) }); r.start(0); r.scheduleUntil(60); return c.counts.osc + c.counts.src; };
  assert.ok(total('ceria') > total('tenang') * 2);
});

test('Backsound: baru berbunyi setelah dinyalakan, jeda saat hold (mis. merekam), lanjut saat release', async () => {
  const ctx = fakeContext(), saved = [];
  const m = createBacksound({ makeCtx: () => ctx, prefs: { on: null, vol: 0.5, mood: 'tenang' }, persist: (p) => saved.push(p), ...noTimer });
  assert.equal(m.isUnset(), true);
  assert.equal(ctx.resumed, 0, 'tidak boleh membuat/menjalankan suara sebelum pengguna menyalakan');
  await m.setOn(true);
  assert.equal(ctx.resumed, 1);
  assert.equal(m.snapshot().playing, true);
  assert.equal(saved.at(-1).on, true, 'pilihan tersimpan');
  const master = () => ctx.counts.gain && ctx.__master;
  m.hold('mic');
  assert.equal(m.snapshot().held, true);
  assert.equal(m.snapshot().playing, false);
  m.release('mic');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(m.snapshot().held, false);
  m.hold('mic'); m.hold('hidden'); m.release('mic');
  assert.equal(m.snapshot().held, true, 'masih tertahan karena alasan lain');
  m.release('hidden');
  await m.setOn(false);
  assert.equal(m.snapshot().on, false);
  assert.equal(saved.at(-1).on, false, 'pilihan "mati" diingat');
  m.destroy();
  assert.equal(ctx.closed, true);
  void master;
});

test('Backsound: volume dibatasi 0..1, mood tak dikenal diabaikan, unlock hanya bila preferensi nyala', async () => {
  const ctx = fakeContext();
  const m = createBacksound({ makeCtx: () => ctx, prefs: { on: false, vol: 0.5, mood: 'tenang' }, persist: () => {}, ...noTimer });
  m.setVolume(5); assert.equal(m.snapshot().vol, 1);
  m.setVolume(-3); assert.equal(m.snapshot().vol, 0);
  m.setVolume('abc'); assert.equal(m.snapshot().vol, 0);
  m.setMood('tidak-ada'); assert.equal(m.snapshot().mood, 'tenang');
  m.setMood('ceria'); assert.equal(m.snapshot().mood, 'ceria');
  await m.unlock();
  assert.equal(ctx.resumed, 0, 'preferensi mati: unlock tidak boleh menyalakan suara');
  const m2 = createBacksound({ makeCtx: () => ctx, prefs: { on: true, vol: 0.5, mood: 'tenang' }, persist: () => {}, ...noTimer });
  await m2.unlock();
  assert.equal(ctx.resumed, 1);
});

test('Backsound: aman di browser tanpa Web Audio (tidak melempar, tombol bisa disembunyikan)', async () => {
  const m = createBacksound({ makeCtx: () => null, prefs: { on: null, vol: 0.5, mood: 'tenang' }, persist: () => {}, ...noTimer });
  assert.equal(m.supported(), true, 'makeCtx diberikan, jadi dianggap didukung');
  await m.setOn(true);
  assert.equal(m.snapshot().on, false, 'gagal membuat konteks: kembali ke mati, bukan berpura-pura menyala');
  assert.equal(createBacksound({ prefs: { on: null, vol: 0.5, mood: 'tenang' }, persist: () => {}, ...noTimer }).supported(), false, 'Node tidak punya AudioContext');
});
