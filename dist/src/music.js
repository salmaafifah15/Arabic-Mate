// Backsound Arabic Mate: musik latar yang dibangkitkan langsung di browser lewat Web Audio.
// Tanpa berkas audio, jadi tidak ada unduhan tambahan dan tidak ada soal hak cipta.
// Isi: drone lembut, petikan bergaya oud yang berimprovisasi pada tangga nada maqam, gema ruang,
// dan (pada mood Ceria) tabuhan ringan bergaya doumbek.

export const MOODS = {
  tenang: {
    label: 'Tenang', desc: 'Maqam Rast, pelan dan jernih',
    scale: [0, 200, 350, 500, 700, 900, 1050], root: -7, bpm: 54, rest: [2, 4.5], rhythm: false, wet: 0.5,
  },
  syahdu: {
    label: 'Syahdu', desc: 'Maqam Hijaz, hangat dan dalam',
    scale: [0, 100, 400, 500, 700, 800, 1000], root: -7, bpm: 46, rest: [2.5, 5], rhythm: false, wet: 0.62,
  },
  ceria: {
    label: 'Ceria', desc: 'Maqam Bayati dengan tabuhan ringan',
    scale: [0, 150, 300, 500, 700, 800, 1000], root: -2, bpm: 84, rest: [1, 2.5], rhythm: true, wet: 0.42,
  },
};
export const DEFAULT_MOOD = 'tenang';

// Pola maqsum pada kisi per-delapan: D = dum (rendah), T = tak (tinggi), - = diam.
const MAQSUM = ['D', 'T', '-', 'T', 'D', '-', 'T', '-'];

// Pengacak berbenih supaya hasil bisa diuji ulang dengan hasil yang sama.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Frekuensi dari jarak semitone terhadap A4 (440 Hz), ditambah koreksi cent (untuk seperempat nada).
export const hz = (semitonesFromA4, cents = 0) => 440 * Math.pow(2, (semitonesFromA4 * 100 + cents) / 1200);

// Daftar nada yang boleh dimainkan: tangga nada mood diulang tiap oktaf, dibatasi rentang frekuensi yang nyaman di telinga
// (dibatasi dengan Hz, bukan cent, karena mood berakar di nada berbeda dan nada tinggi terasa melengking).
export const NOTE_RANGE_HZ = [200, 900];
export function buildNotes(mood) {
  const out = [];
  for (let oct = -1; oct <= 2; oct++) {
    for (const c of mood.scale) {
      const cents = c + oct * 1200, freq = hz(mood.root, cents);
      if (freq >= NOTE_RANGE_HZ[0] && freq <= NOTE_RANGE_HZ[1]) out.push({ cents, freq });
    }
  }
  return out.sort((a, b) => a.cents - b.cents);
}

// Pembuat frasa melodi: berjalan acak dengan kecenderungan kembali ke tengah, lalu menutup di tonika atau kuint.
export function makePhraseGenerator(mood, rand) {
  const notes = buildNotes(mood);
  const at = (cents) => notes.reduce((best, n, i) => (Math.abs(n.cents - cents) < Math.abs(notes[best].cents - cents) ? i : best), 0);
  const tonic = at(0), fifth = at(700), centre = at(500);
  let idx = tonic;
  const lengths = [0.5, 0.5, 1, 1, 1, 1.5, 2];
  return function next() {
    const count = 3 + Math.floor(rand() * 5);
    const events = [];
    let t = 0;
    for (let i = 0; i < count; i++) {
      const last = i === count - 1;
      if (last) {
        const goals = [tonic, fifth, tonic + 7 <= notes.length - 1 ? tonic + 7 : tonic];
        idx = goals.reduce((b, g) => (Math.abs(g - idx) < Math.abs(b - idx) ? g : b), goals[0]);
      } else {
        const r = rand();
        let step = r < 0.1 ? 0 : r < 0.42 ? 1 : r < 0.74 ? -1 : r < 0.85 ? 2 : r < 0.94 ? -2 : (rand() < 0.5 ? 3 : -3);
        if (idx > centre + 5) step = -Math.max(1, Math.abs(step));
        if (idx < centre - 5) step = Math.max(1, Math.abs(step));
        idx = Math.max(0, Math.min(notes.length - 1, idx + step));
      }
      const len = last ? 2 + Math.floor(rand() * 2) : lengths[Math.floor(rand() * lengths.length)];
      events.push({ freq: notes[idx].freq, at: t, len, vel: 0.6 + rand() * 0.4 });
      t += len;
    }
    const rest = mood.rest[0] + rand() * (mood.rest[1] - mood.rest[0]);
    return { events, length: t + rest };
  };
}

function makeImpulse(ctx, rand, seconds = 2.8, decay = 2.4) {
  const rate = ctx.sampleRate, len = Math.floor(rate * seconds), buf = ctx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (rand() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

// Graf audio + penjadwal. Dipakai oleh mesin langsung (AudioContext) maupun render offline untuk pengujian.
export function createRenderer(ctx, { mood: moodName = DEFAULT_MOOD, random = Math.random } = {}) {
  let mood = MOODS[moodName] || MOODS[DEFAULT_MOOD];
  const rand = random;

  const master = ctx.createGain();
  master.gain.value = 0;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14; limiter.knee.value = 12; limiter.ratio.value = 6;
  limiter.attack.value = 0.004; limiter.release.value = 0.25;
  master.connect(limiter); limiter.connect(ctx.destination);

  const dry = ctx.createGain(); dry.gain.value = 1; dry.connect(master);

  const send = ctx.createGain(); send.gain.value = 1;
  const echo = ctx.createDelay(1.5); echo.delayTime.value = 0.375;
  const echoFb = ctx.createGain(); echoFb.gain.value = 0.3;
  const echoTone = ctx.createBiquadFilter(); echoTone.type = 'lowpass'; echoTone.frequency.value = 2200;
  const echoOut = ctx.createGain(); echoOut.gain.value = 0.28;
  send.connect(echo); echo.connect(echoTone); echoTone.connect(echoFb); echoFb.connect(echo);
  echoTone.connect(echoOut); echoOut.connect(dry);

  const verb = ctx.createConvolver(); verb.buffer = makeImpulse(ctx, rand);
  const verbTone = ctx.createBiquadFilter(); verbTone.type = 'lowpass'; verbTone.frequency.value = 3400;
  const verbOut = ctx.createGain(); verbOut.gain.value = mood.wet;
  send.connect(verb); echoTone.connect(verb); verb.connect(verbTone); verbTone.connect(verbOut); verbOut.connect(master);

  const harmonics = 14, real = new Float32Array(harmonics + 1), imag = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n++) imag[n] = (1 / Math.pow(n, 1.15)) * (n % 2 === 0 ? 0.85 : 1);
  const wave = ctx.createPeriodicWave(real, imag);

  let noise = null;
  const noiseBuffer = () => {
    if (noise) return noise;
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.3), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rand() * 2 - 1;
    return noise;
  };

  const pan = (node, amount) => {
    if (typeof ctx.createStereoPanner !== 'function') return node;
    const p = ctx.createStereoPanner();
    p.pan.value = amount;
    node.connect(p);
    return p;
  };

  function pluck(freq, t, vel, dur) {
    const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.setValueAtTime(freq, t);
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.setValueAtTime(freq * 2, t); o2.detune.value = rand() * 8 - 4;
    const body = ctx.createGain(); body.gain.value = 0.25;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.1;
    lp.frequency.setValueAtTime(Math.min(5200, freq * 9), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(520, freq * 1.7), t + 0.55);
    const env = ctx.createGain(); const peak = 0.2 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.004);
    env.gain.exponentialRampToValueAtTime(peak * 0.42, t + 0.16);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp); o2.connect(body); body.connect(lp); lp.connect(env);
    const out = pan(env, rand() * 0.6 - 0.3);
    out.connect(dry); out.connect(send);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
    // klik halus saat pick menyentuh senar
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3200;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.025 * vel, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    n.connect(hp); hp.connect(ng); ng.connect(dry);
    n.start(t); n.stop(t + 0.05);
  }

  function drum(kind, t, vel) {
    if (kind === 'D') {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(58, t + 0.13);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.3 * vel, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g); g.connect(dry); o.start(t); o.stop(t + 0.3);
    } else {
      const n = ctx.createBufferSource(); n.buffer = noiseBuffer();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3800; bp.Q.value = 0.9;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11 * vel, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      n.connect(bp); bp.connect(g); g.connect(dry); n.start(t); n.stop(t + 0.09);
    }
  }

  let droneStop = null;
  function startDrone(t) {
    const root = hz(mood.root);
    const voices = [[root / 2, 0.075], [root * 0.75, 0.05]];
    const stops = [];
    for (const [f, level] of voices) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 620; lp.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(level, t + 3.5);
      const a = ctx.createOscillator(); a.type = 'sine'; a.frequency.value = f; a.detune.value = -5;
      const b = ctx.createOscillator(); b.type = 'triangle'; b.frequency.value = f; b.detune.value = 5;
      const bg = ctx.createGain(); bg.gain.value = 0.55;
      a.connect(lp); b.connect(bg); bg.connect(lp); lp.connect(g); g.connect(dry); g.connect(send);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + rand() * 0.05;
      const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 200; lfo.connect(lfoAmt); lfoAmt.connect(lp.frequency);
      a.start(t); b.start(t); lfo.start(t);
      stops.push((when) => {
        g.gain.cancelScheduledValues(when); g.gain.setTargetAtTime(0.0001, when, 0.5);
        for (const x of [a, b, lfo]) x.stop(when + 3);
      });
    }
    droneStop = (when) => stops.forEach((s) => s(when));
  }

  let gen = makePhraseGenerator(mood, rand);
  let nextPhrase = 0, nextBar = 0, started = false;
  const beat = () => 60 / mood.bpm;

  function scheduleUntil(horizon) {
    if (!started) return;
    while (nextPhrase < horizon) {
      const p = gen(), b = beat();
      for (const e of p.events) {
        const jitter = (rand() - 0.5) * 0.024;
        pluck(e.freq, Math.max(nextPhrase + e.at * b + jitter, ctx.currentTime), e.vel, Math.min(2.6, 1.1 + e.len * b * 0.7));
      }
      nextPhrase += p.length * b;
    }
    if (mood.rhythm) {
      const eighth = beat() / 2;
      while (nextBar < horizon) {
        for (let i = 0; i < MAQSUM.length; i++) {
          const k = MAQSUM[i];
          if (k !== '-') drum(k, nextBar + i * eighth, (k === 'D' ? 1 : 0.8) * (0.85 + rand() * 0.15));
        }
        nextBar += MAQSUM.length * eighth;
      }
    } else nextBar = horizon;
  }

  return {
    master, mood: () => mood,
    start(at = ctx.currentTime) {
      if (started) return;
      started = true; startDrone(at); nextPhrase = at + 1.4; nextBar = at + 1.4;
    },
    scheduleUntil,
    setMood(name) {
      const m = MOODS[name]; if (!m || m === mood) return;
      const t = ctx.currentTime;
      if (started && droneStop) droneStop(t);
      mood = m; gen = makePhraseGenerator(mood, rand);
      verbOut.gain.setTargetAtTime(mood.wet, t, 0.3);
      if (started) { startDrone(t + 0.2); nextPhrase = t + 1.2; nextBar = t + 1.2; }
    },
    stop(at = ctx.currentTime) { if (droneStop) droneStop(at); droneStop = null; started = false; },
  };
}

const PREF_KEY = 'arabicmate:musik';
function loadPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(PREF_KEY));
    if (v && typeof v === 'object') {
      return {
        on: typeof v.on === 'boolean' ? v.on : null,
        vol: Number.isFinite(v.vol) ? Math.min(1, Math.max(0, v.vol)) : 0.6,
        mood: MOODS[v.mood] ? v.mood : DEFAULT_MOOD,
      };
    }
  } catch { /* penyimpanan tidak tersedia */ }
  return { on: null, vol: 0.6, mood: DEFAULT_MOOD };
}
function savePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* abaikan */ } }

// Mesin langsung: mengatur AudioContext, fade, penjeda otomatis (hold), dan pengecilan volume sementara (duck).
export function createBacksound({ makeCtx, random = Math.random, setTimer = setInterval, clearTimer = clearInterval, prefs = loadPrefs(), persist = savePrefs } = {}) {
  const build = makeCtx || (() => {
    const C = globalThis.AudioContext || globalThis.webkitAudioContext;
    return C ? new C() : null;
  });
  let ctx = null, renderer = null, timer = null, suspendTok = 0, ducked = false;
  const holds = new Set(), listeners = new Set();
  const state = { ...prefs };

  const emit = () => listeners.forEach((f) => f(api.snapshot()));
  const supported = () => !!(globalThis.AudioContext || globalThis.webkitAudioContext || makeCtx);
  const audible = () => state.on === true && holds.size === 0;
  const level = () => state.vol * state.vol * (ducked ? 0.3 : 1); // kurva kuadrat: slider terasa lebih alami

  function ramp(target, tc = 0.35) {
    if (!renderer || !ctx) return;
    renderer.master.gain.cancelScheduledValues(ctx.currentTime);
    renderer.master.gain.setTargetAtTime(target, ctx.currentTime, tc);
  }

  function ensure() {
    if (ctx) return true;
    try {
      ctx = build();
      if (!ctx) return false;
      renderer = createRenderer(ctx, { mood: state.mood, random });
    } catch { ctx = null; renderer = null; return false; }
    return true;
  }

  function startTicking() {
    if (timer) return;
    renderer.start();
    renderer.scheduleUntil(ctx.currentTime + 1.6);
    timer = setTimer(() => { if (ctx && ctx.state === 'running') renderer.scheduleUntil(ctx.currentTime + 1.6); }, 250);
  }

  async function apply() {
    if (audible()) {
      if (!ensure()) { state.on = false; emit(); return; }
      suspendTok++;
      try { if (ctx.state === 'suspended') await ctx.resume(); } catch { /* menunggu interaksi pengguna */ }
      startTicking();
      ramp(level());
    } else if (ctx && renderer) {
      ramp(0, 0.2);
      const tok = ++suspendTok;
      setTimeout(() => { if (tok === suspendTok && ctx && ctx.state === 'running') ctx.suspend().catch(() => {}); }, 900);
    }
    emit();
  }

  const api = {
    supported,
    snapshot: () => ({ on: state.on === true, vol: state.vol, mood: state.mood, playing: audible() && !!ctx && ctx.state === 'running', held: holds.size > 0 }),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // Harus dipanggil dari dalam interaksi pengguna (klik/ketuk) agar browser mengizinkan suara.
    setOn(on) { state.on = !!on; persist({ ...state }); return apply(); },
    toggle() { return api.setOn(state.on !== true); },
    // Dipanggil pada interaksi pertama bila preferensi tersimpan = nyala tetapi browser belum mengizinkan suara.
    unlock() { return state.on === true ? apply() : Promise.resolve(); },
    wantsOn: () => state.on === true,
    isUnset: () => state.on === null,
    setVolume(v) { state.vol = Math.min(1, Math.max(0, Number(v) || 0)); persist({ ...state }); if (audible()) ramp(level(), 0.1); emit(); },
    setMood(name) {
      if (!MOODS[name]) return;
      state.mood = name; persist({ ...state });
      if (renderer) renderer.setMood(name);
      emit();
    },
    hold(reason) { if (!holds.has(reason)) { holds.add(reason); apply(); } },
    release(reason) { if (holds.delete(reason)) apply(); },
    duck(on) { if (ducked !== !!on) { ducked = !!on; if (audible()) ramp(level(), 0.15); } },
    destroy() { if (timer) clearTimer(timer); timer = null; if (renderer) renderer.stop(); if (ctx && ctx.close) ctx.close().catch(() => {}); ctx = null; renderer = null; },
  };
  return api;
}

// Kontrol melayang di pojok kanan bawah: tombol nyala/mati, pilihan mood, dan volume.
export function mountMusicControl(engine, doc = document) {
  if (!engine.supported()) return null;
  const wrap = doc.createElement('div');
  wrap.className = 'music-ctl';
  wrap.innerHTML = `
    <div class="music-panel" id="music-panel" hidden role="group" aria-label="Pengaturan musik latar">
      <strong>Musik latar</strong>
      <div class="music-moods" role="radiogroup" aria-label="Suasana musik">${Object.entries(MOODS).map(([k, m]) =>
        `<button type="button" role="radio" data-mood="${k}" aria-checked="false">${m.label}</button>`).join('')}</div>
      <p class="music-desc" id="music-desc"></p>
      <label class="music-vol">Volume<input type="range" id="music-vol" min="0" max="100" step="1" aria-label="Volume musik latar"></label>
      <small>Dibuat langsung di perangkatmu. Otomatis jeda saat merekam suara.</small>
    </div>
    <div class="music-bar">
      <button type="button" class="music-fab" id="music-toggle" aria-pressed="false" aria-label="Musik latar">
        <span class="music-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="music-label">Musik</span>
      </button>
      <button type="button" class="music-gear" id="music-gear" aria-expanded="false" aria-controls="music-panel" aria-label="Pengaturan musik">⚙</button>
    </div>`;
  doc.body.appendChild(wrap);

  const $ = (s) => wrap.querySelector(s);
  const toggle = $('#music-toggle'), gear = $('#music-gear'), panel = $('#music-panel'), vol = $('#music-vol');

  const paint = (s) => {
    toggle.setAttribute('aria-pressed', String(s.on));
    toggle.classList.toggle('on', s.on && !s.held);
    toggle.setAttribute('aria-label', s.on ? (s.held ? 'Musik latar: dijeda sementara' : 'Musik latar menyala. Ketuk untuk mematikan') : 'Musik latar mati. Ketuk untuk menyalakan');
    $('.music-label').textContent = s.on ? (s.held ? 'Dijeda' : 'Musik') : 'Musik mati';
    vol.value = String(Math.round(s.vol * 100));
    $('#music-desc').textContent = MOODS[s.mood].desc;
    panel.querySelectorAll('[data-mood]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mood === s.mood)));
  };
  engine.subscribe(paint);
  paint(engine.snapshot());

  toggle.addEventListener('click', () => engine.toggle());
  gear.addEventListener('click', () => {
    const open = panel.hidden;
    panel.hidden = !open;
    gear.setAttribute('aria-expanded', String(open));
  });
  vol.addEventListener('input', () => engine.setVolume(Number(vol.value) / 100));
  panel.addEventListener('click', (e) => { const b = e.target.closest('[data-mood]'); if (b) engine.setMood(b.dataset.mood); });
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) { panel.hidden = true; gear.setAttribute('aria-expanded', 'false'); gear.focus(); }
  });
  return wrap;
}
