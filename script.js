/* ==========================================================================
   Calligraphy Metronome – game logic (vanilla JS, Canvas 2D)
   --------------------------------------------------------------------------
   Core idea: slide the pendulum weight to set your tempo (BPM). Each platform
   (segment) has a target BPM per lane. Matching it speeds the rig up and cools
   the pressure gauge; missing it slows you and heats the gauge. Ink blots push
   the gauge up. Reach the finish gate before the timer ends.
   A single requestAnimationFrame loop runs for the whole page lifetime, and
   all event listeners are registered exactly once, so restarts / level changes
   can never duplicate loops or listeners.
   ========================================================================== */
(() => {
  'use strict';

  /* ---------- Constants ---------- */
  const W = 960, H = 540;                    // logical canvas size
  const TRACK_TOP = 120, TRACK_BOT = 440;    // playfield band
  const RIG_X = 210;                         // fixed screen x of the rig
  const RX0 = 200, RX1 = 760;                // tempo rail extents
  const BPM_MIN = 40, BPM_MAX = 200;
  const LANE_COLORS = ['#e0a526', '#2aa198', '#d4533b', '#8a6ae0'];
  const BLOB_N = 12;
  const BLOB_COS = Array.from({ length: BLOB_N }, (_, j) => Math.cos(j / BLOB_N * Math.PI * 2));
  const BLOB_SIN = Array.from({ length: BLOB_N }, (_, j) => Math.sin(j / BLOB_N * Math.PI * 2));
  const blotX = new Float64Array(BLOB_N), blotY = new Float64Array(BLOB_N);

  const THEMES = [
    { bgA: '#f6e7c3', bgB: '#e3c98f', mount: '80,60,40',  lane1: 'rgba(120,80,30,0.10)', lane2: 'rgba(120,80,30,0.03)', line: 'rgba(60,40,20,0.45)',  text: '#2b2118', accent: '#b3402a', gold: '#c8901a', sun: 'rgba(179,64,42,0.50)',  fiber: 'rgba(90,60,30,0.10)' },
    { bgA: '#e4eee9', bgB: '#b5cfc7', mount: '30,80,85',   lane1: 'rgba(20,80,90,0.12)',  lane2: 'rgba(20,80,90,0.03)',  line: 'rgba(10,50,60,0.50)',  text: '#12333a', accent: '#1f6f78', gold: '#c58a12', sun: 'rgba(31,111,120,0.40)', fiber: 'rgba(20,70,70,0.10)' },
    { bgA: '#3a1f20', bgB: '#1d1011', mount: '160,50,40',  lane1: 'rgba(232,184,74,0.10)', lane2: 'rgba(232,184,74,0.03)', line: 'rgba(232,184,74,0.45)', text: '#f6e7c3', accent: '#e0523a', gold: '#f0c04a', sun: 'rgba(224,82,58,0.55)',  fiber: 'rgba(255,220,150,0.06)' },
    // Level 4 – midnight indigo
    { bgA: '#3b3560', bgB: '#181433', mount: '150,140,230', lane1: 'rgba(190,180,255,0.11)', lane2: 'rgba(190,180,255,0.03)', line: 'rgba(200,190,255,0.50)', text: '#ece6ff', accent: '#8a6ae0', gold: '#f0c04a', sun: 'rgba(210,200,255,0.50)', fiber: 'rgba(200,190,255,0.07)' },
    // Level 5 – gold-leaf scroll
    { bgA: '#6e4c14', bgB: '#33200a', mount: '255,210,110', lane1: 'rgba(255,215,110,0.12)', lane2: 'rgba(255,215,110,0.03)', line: 'rgba(255,225,140,0.55)', text: '#fff1c9', accent: '#e0a526', gold: '#ffd36a', sun: 'rgba(255,230,150,0.60)', fiber: 'rgba(255,230,160,0.07)' }
  ];

  /* ---------- Level definitions ---------- */
  const LEVELS = [
    { name: 'The Tutorial Studio', lanes: 2, length: 9000,  time: 65, speed: 280, tol: 14, rate: 6,  segLen: 1500, firstSeg: 1800, split: 0,  blotStart: 3400, gapMin: 560, gapMax: 800, moverChance: 0,    moverPeriod: [2.5, 3.5], seed: 11,
      hints: [
        { a: 0,    b: 1750, t: 'Slide the weight with ◀ ▶ (or drag the rail) until the handle sits in the gold band.' },
        { a: 1750, b: 2900, t: 'Tempo shifted! Follow the new target. Green = faster rig and a cooling gauge.' },
        { a: 2900, b: 4600, t: 'Ink blots ahead! Switch lanes with ▲ ▼ to dodge, and grab the ink drops.' }
      ] },
    { name: 'Split Lanes',         lanes: 2, length: 11000, time: 65, speed: 320, tol: 10, rate: 9,  segLen: 1300, firstSeg: 1400, split: 22, blotStart: 1800, gapMin: 420, gapMax: 620, moverChance: 0.35, moverPeriod: [2.2, 3.2], seed: 23 },
    { name: 'The Great Blot',      lanes: 3, length: 14000, time: 72, speed: 360, tol: 10, rate: 11, segLen: 1400, firstSeg: 1400, split: 22, blotStart: 1600, gapMin: 400, gapMax: 560, moverChance: 0.4,  moverPeriod: [1.8, 2.7], seed: 37,
      step: [20, 36] },
    // Level 4: 3 lanes sharing ONE tempo; difficulty comes from speed, fast cycling blots and a harsher blot penalty
    { name: 'Midnight Cadence',    lanes: 3, length: 16000, time: 68, speed: 410, tol: 8,  rate: 16, segLen: 1700, firstSeg: 1500, split: 0,  blotStart: 1200, gapMin: 320, gapMax: 460, moverChance: 0.65, moverPeriod: [1.2, 2.0], seed: 53,
      baseMin: 90, baseMax: 148, step: [22, 38], cool: 8, blotPen: 26 },
    // Level 5: 4 lanes sharing ONE tempo; difficulty comes from top speed, relentless blots and a harsh blot penalty
    { name: "The Master's Scroll", lanes: 4, length: 18000, time: 66, speed: 450, tol: 7,  rate: 19, segLen: 1500, firstSeg: 1400, split: 0,  blotStart: 1000, gapMin: 280, gapMax: 400, moverChance: 0.75, moverPeriod: [1.0, 1.7], seed: 71,
      baseMin: 100, baseMax: 145, step: [25, 42], cool: 7, blotPen: 30 }
  ];

/* ---------- cast, chapters, dialogue ---------- */
  const INK = '#17110d', DISP = '"Yuji Boku","Brush Script MT","Kaiti SC",Georgia,serif', BF = '21px "Zen Maru Gothic","Segoe UI",system-ui,sans-serif';
  const META = [
    { no: '一', name: 'First Stroke', tag: 'Slide the weight into the gold band', hits: 2, secs: 18 },
    { no: '二', name: 'Two Hands, Two Tempos', tag: 'Every lane keeps its own beat', hits: 2, secs: 14 },
    { no: '三', name: 'The Great Blot', tag: 'Weave between wandering ink', hits: 1, secs: 12 },
    { no: '四', name: 'Midnight Cadence', tag: 'One shared beat, fast cycling blots', hits: 1, secs: 8 },
    { no: '五', name: 'The Master’s Scroll', tag: 'Four lanes, one shared heartbeat', hits: 1, secs: 6 }
  ];
  const CAST = {
    S: { n: 'Suzu Hanae', c: '#2d6a7a', skin: '#ffe0c8', hair: '#2a1a3a', eye: '#8a3b22' },
    H: { n: 'Master Haku', c: '#3d5a3a', skin: '#ecc9a6', hair: '#eeeae4', eye: '#4a3a2a' },
    R: { n: 'Ren Aoyama', c: '#7a68c0', skin: '#fbe6d8', hair: '#34306e', eye: '#5a4ab0' },
    T: { n: 'Tick', c: '#b3402a' }
  };
  // [speaker|'N' narration|'C' title card, text, optional brush SFX]
  const STORY = [
    [['C', 'Chapter 1', 'First Stroke'],
     ['N', 'Fudeyama at dawn. Mist clings to the paper windows of the Inkwell House. In three days, the Lantern Scroll Festival begins.', 'スッ'],
     ['S', 'Master! Is it true? The Metronome Rig is finally repaired? Can I take it for a run? Please?'],
     ['H', 'Patience, Suzu. A brush has no rhythm of its own, so the rig keeps time for it. Slide the pendulum weight and the tempo changes.'],
     ['H', 'Every stretch of scroll has a target tempo. Slide the weight until your handle sits in the gold band.'],
     ['T', 'Tick-tock! In the band, the rig runs fast and the gauge cools. Out of it, we crawl and the pressure climbs!', 'カチ'],
     ['S', 'Gold band… in sync… got it! Suzu Hanae, apprentice, ready to write!']],
    [['C', 'Chapter 2', 'Two Hands, Two Tempos'],
     ['N', 'The next morning, a lacquered carriage crunches up the gravel path. A woman in a violet coat steps out, fan in hand.', 'ガラガラ'],
     ['R', 'Ren Aoyama, Examiner of the Calligraphy Guild. I am here to inspect your rig. A single tempo? How quaint.'],
     ['S', 'Quaint?! Grr… it runs perfectly!'],
     ['R', 'From now on the scroll is written in lanes, and each lane keeps its own tempo. Change lanes and you must change your beat.'],
     ['T', 'Tick! The coloured badges on the rail show every lane’s target. The big one is YOURS!'],
     ['S', '(Grr! Watch me, Guild lady!)']],
    [['C', 'Chapter 3', 'The Great Blot'],
     ['N', 'Damp air, grey skies. A spill of black ink creeps across the scroll, blot after blot, drifting from lane to lane.', 'ボタッ'],
     ['H', 'The Great Blot. Some blots stand still, but others hop lanes on their own.'],
     ['R', 'A dashed ring warns you where a blot will land next. Each hit adds pressure to the gauge.'],
     ['S', 'So I weave between them and hold the beat… across three lanes?!'],
     ['T', 'Ink drops cool the gauge, and gold seals are worth the most. Tick!'],
     ['R', 'Weave, do not wobble.']],
    [['C', 'Chapter 4', 'Midnight Cadence'],
     ['N', 'Festival eve. Paper lanterns sway along the eaves and the studio turns the colour of midnight.', 'ゆら'],
     ['R', 'Tonight every lane shares a single beat, so you may switch freely. But the blots cycle faster, and the Guild’s finest ear will be listening.'],
     ['H', 'I wrote this scroll by candlelight once. Do not chase the beat, Suzu. Let it settle into your breath.'],
     ['S', 'Breathe… in sync…'],
     ['R', 'I will stay and keep count for you. Do not misunderstand: a fair audit needs a good view.'],
     ['S', 'Ren…?! You’re helping me!']],
    [['C', 'Chapter 5', 'The Master’s Scroll'],
     ['N', 'Festival day. Gold-leaf paper unrolls across the whole courtyard. Four lanes. One heartbeat. One scroll.', 'パァッ'],
     ['H', 'The Master’s Scroll. The one I never finished. Four lanes, one heartbeat shared by all. Keep it steady and the ink will follow.'],
     ['R', 'The Guild is watching. So is the whole town.'],
     ['S', 'Then let’s write them a stroke they will never forget!'],
     ['T', 'Tick-tock, tick-tock! Full rhythm, Suzu!', 'ドン'],
     ['S', 'Inkwell House, writing out loud! Let’s GO!']]
  ];
  const ENDING = [
    ['C', 'Final Chapter', 'The Lantern Scroll'],
    ['N', 'The last stroke dries. Lanterns rise along the scroll, gold against the night sky.', 'キラ'],
    ['R', 'I have filed my report: “Rig approved. Apprentice: exceptional.”'],
    ['S', 'Eh?! E-exceptional? Me?!'],
    ['H', 'You held four lanes in one steady beat and never rushed. That is no apprentice. That is a calligrapher.'],
    ['T', 'Tick… tock. The pendulum is very proud.'],
    ['C', 'The End', 'Thanks for playing Calligraphy Metronome']
  ];
  const LOSE = {
    S: ['Aaah, the ink burst! One more try!', 'Breathe… match the beat… again!'],
    H: ['Even I burst a gauge or two in my day. Again.', 'Do not chase the beat. Let it come to you.'],
    R: ['Rhythm first. Speed follows.', 'Again. Slower hands, steadier ears.'],
    T: ['Tick… that gauge was not meant to do that.', 'Tock! Reset the weight and try again!']
  };
  let prog = { stars: [], best: [] }, story = null;
  try {
    const p = JSON.parse(localStorage.getItem('cm_prog') || 'null');
    if (p && Array.isArray(p.stars)) prog = { stars: p.stars, best: Array.isArray(p.best) ? p.best : [] };
  } catch (e) { /* ignore */ }
  const unlocked = i => i === 0 || (prog.stars[i - 1] || 0) > 0;

  /* ---------- DOM ---------- */
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  const $ = id => document.getElementById(id);
  const hudLevel = $('hudLevel'), hudScore = $('hudScore'), hudTime = $('hudTime');
  const REDUCED_MOTION = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---------- Helpers ---------- */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function rr(x, y, w, h, r) { // rounded rect path
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  const laneH = () => (TRACK_BOT - TRACK_TOP) / G.cfg.lanes;
  const laneY = l => TRACK_TOP + laneH() * (l + 0.5);
  const bpmToX = b => RX0 + (b - BPM_MIN) / (BPM_MAX - BPM_MIN) * (RX1 - RX0);

  /* ---------- Game state ---------- */
  const G = {
    state: 'menu',            // menu | playing | paused | levelcomplete | gameover | victory
    level: 0, cfg: LEVELS[0], lvl: null,
    score: 0, levelStartScore: 0,
    dist: 0, speed: 0, bpm: 70, pressure: 0,
    timeLeft: 0, clock: 0, lane: 0, laneF: 0,
    cd: 0, goFlash: 0, stun: 0, inv: 0, shake: 0, shiftFlash: 0, beatPulse: 0,
    segIdx: 0, phase: 0, lastSign: 1, anim: 0,
    drops: 0, hits: 0, lcTimer: 0,
    sync: 'off', perfect: false, err: 0, target: 0,
    syncTime: 0, bestSyncTime: 0, mult: 1,
    parts: [], texts: [], trail: [],
    best: 0
  };
  try { G.best = parseInt(localStorage.getItem('cm_best') || '0', 10) || 0; } catch (e) { G.best = 0; }

  /* ---------- Audio (tiny WebAudio synth, created after first user gesture) ---------- */
  let actx = null, muted = false;
  function audio() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(a.destination);
    o.start(t); o.stop(t + dur);
  }
  function sfx(k) {
    switch (k) {
      case 'tick':  tone(G.sync === 'in' ? 1500 : 900, 0.04, 'square', 0.02); break;
      case 'drop':  tone(880, 0.12, 'sine', 0.07, 1320); break;
      case 'seal':  tone(660, 0.25, 'triangle', 0.09, 1320); break;
      case 'hit':   tone(160, 0.35, 'sawtooth', 0.1, 60); break;
      case 'shift': tone(500, 0.2, 'triangle', 0.06, 300); break;
      case 'go':    tone(700, 0.3, 'square', 0.05, 1100); break;
      case 'cd':    tone(520, 0.08, 'triangle', 0.05); break;
      case 'lose':  tone(300, 0.7, 'sawtooth', 0.08, 70); break;
      case 'win':   [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.08), i * 140)); break;
    }
  }

  /* ---------- Level generation (deterministic per level via seeded RNG) ---------- */
  function buildLevel(i) {
    const cfg = LEVELS[i], rnd = mulberry32(cfg.seed), n = cfg.lanes;
    const R = (a, b) => a + rnd() * (b - a);

    // Platform segments: each has a target BPM per lane
    const segs = []; let x = 0, base = 105;
    const hasRange = cfg.baseMin !== undefined, bMin = cfg.baseMin || 80, bMax = cfg.baseMax || 150, st = cfg.step || [25, 45];
    while (x < cfg.length + 200) {
      if (segs.length > 0) {
        const step = R(st[0], st[1]); let d = rnd() < 0.5 ? -1 : 1;
        if (base + d * step > bMax || base + d * step < bMin) d = -d;
        base += d * step;
        if (hasRange) base = clamp(base, bMin, bMax);   // harder levels keep every lane inside the rail
      }
      let offs;
      if (cfg.split === 0) offs = new Array(n).fill(0);
      else if (n === 2) offs = rnd() < 0.5 ? [-cfg.split, cfg.split] : [cfg.split, -cfg.split];
      else {
        offs = []; for (let k = 0; k < n; k++) offs.push(-cfg.split + 2 * cfg.split * k / (n - 1));
        for (let k = offs.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [offs[k], offs[j]] = [offs[j], offs[k]]; }
      }
      segs.push({ x, t: offs.map(o => Math.round(clamp(base + o, BPM_MIN + 4, BPM_MAX - 4))) });
      x += segs.length === 1 ? cfg.firstSeg : cfg.segLen;
    }

    const blots = [], items = [];
    // Early collectibles so the player learns pickups before any blots appear
    for (let px = 700; px < cfg.blotStart - 300; px += 650) {
      const il = Math.floor(rnd() * n);
      for (let k = 0; k < 3; k++) items.push({ x: px + k * 55, lane: il, type: 'drop', got: false });
    }
    // Blot rows + items in the gaps
    let bx = cfg.blotStart;
    while (bx < cfg.length - 900) {
      if (rnd() < cfg.moverChance) {
        // "Cycling" blot: hops lane to lane on a timer (warning ring shows the next lane)
        const start = Math.floor(rnd() * n);
        blots.push({ x: bx, mover: true, period: R(cfg.moverPeriod[0], cfg.moverPeriod[1]), start, lane: start, laneF: start, hit: false, pts: blobPts(rnd) });
      } else {
        const free = Math.floor(rnd() * n);
        for (let l = 0; l < n; l++) if (l !== free) blots.push({ x: bx, mover: false, lane: l, laneF: l, hit: false, pts: blobPts(rnd) });
      }
      const gap = R(cfg.gapMin, cfg.gapMax), il = Math.floor(rnd() * n);
      for (let k = 0; k < 3; k++) items.push({ x: bx + gap * 0.35 + k * 55, lane: il, type: rnd() < 0.12 ? 'seal' : 'drop', got: false });
      bx += gap;
    }
    return { segs, blots, items };
  }
  function blobPts(rnd) { const p = []; for (let j = 0; j < 12; j++) p.push(24 + rnd() * 12); return p; }

  /* ---------- Pre-rendered paper textures ---------- */
  const paper = THEMES.map((th, i) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), r = mulberry32(100 + i);
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, th.bgA); grad.addColorStop(1, th.bgB);
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    g.strokeStyle = th.fiber;
    for (let k = 0; k < 500; k++) {
      const x = r() * W, y = r() * H, l = 4 + r() * 14, a = r() * Math.PI;
      g.lineWidth = 0.5 + r() * 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H * 0.95);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.28)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
    return c;
  });

  /* ---------- State / screen management ---------- */
  function setState(s) { G.state = s; document.body.dataset.state = s; syncBar(); }
  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(el => el.classList.toggle('active', el.id === id));
    if (id && id !== 'screen-start') {
      const btn = document.querySelector('#' + id + ' .btn');
      if (btn) btn.focus({ preventScroll: true });
    }
  }
  const keys = new Set(), touch = { left: false, right: false };

  function startLevel(i) {
    G.level = i; G.cfg = LEVELS[i]; G.lvl = buildLevel(i);
    G.dist = 0; G.speed = 0; G.bpm = 70; G.pressure = 0;
    G.timeLeft = G.cfg.time; G.clock = 0;
    G.lane = Math.floor((G.cfg.lanes - 1) / 2); G.laneF = G.lane;
    G.cd = 3; G.goFlash = 0; G.stun = 0; G.inv = 0; G.shake = 0; G.shiftFlash = 0; G.beatPulse = 0;
    G.segIdx = 0; G.phase = 0; G.lastSign = 1;
    G.drops = 0; G.hits = 0; G.syncTime = 0; G.bestSyncTime = 0; G.mult = 1; G.parts = []; G.texts = []; G.trail = [];
    keys.clear(); touch.left = touch.right = false;
    computeSync();
    setState('playing'); showScreen(null);
  }
  function startGame() { G.score = 0; G.levelStartScore = 0; begin(0); }
  function retryLevel() { G.score = G.levelStartScore; startLevel(G.level); }
  function nextLevel() { G.levelStartScore = G.score; begin(G.level + 1); }
  function toMenu() {
    story = null; setState('menu'); G.level = 0; G.cfg = LEVELS[0]; renderChapters();
    keys.clear(); touch.left = touch.right = false;
    $('bestStart').textContent = G.best;
    showScreen('screen-start');
  }
  function togglePause() {
    if (G.state === 'playing') {
      const pct = Math.round(clamp(G.dist / G.cfg.length, 0, 1) * 100);
      $('pauseInfo').textContent = 'Chapter ' + (G.level + 1) + ' (' + pct + '% complete) · Pressure ' + Math.round(G.pressure) + '% · Score ' + Math.floor(G.score);
      setState('paused'); keys.clear(); touch.left = touch.right = false; showScreen('screen-pause');
    }
    else if (G.state === 'paused') { setState('playing'); showScreen(null); }
  }
  function toggleMute() {
    muted = !muted;
    const btn = $('btnMute');
    btn.textContent = muted ? '✕' : '♪';
    btn.setAttribute('aria-pressed', String(muted));
    btn.title = muted ? 'Unmute (M)' : 'Sound (M)';
  }

  function saveBest() {
    if (G.score > G.best) { G.best = Math.floor(G.score); try { localStorage.setItem('cm_best', String(G.best)); } catch (e) { /* ignore */ } }
  }
  function completeLevel() {
    const L = META[G.level], timeBonus = Math.floor(G.timeLeft) * 20, clean = G.hits === 0 ? 300 : 0;
    G.score += timeBonus + clean; saveBest();
    const stars = [true, G.hits <= L.hits, G.timeLeft >= L.secs], n = stars.filter(Boolean).length, cs = Math.floor(G.score - G.levelStartScore);
    prog.stars[G.level] = Math.max(prog.stars[G.level] || 0, n); prog.best[G.level] = Math.max(prog.best[G.level] || 0, cs);
    try { localStorage.setItem('cm_prog', JSON.stringify(prog)); } catch (e) { /* ignore */ }
    spawn(RIG_X, laneY(G.laneF), 40, '#f0c04a', 260, 1.2, 200); sfx('win');
    if (G.level >= LEVELS.length - 1) {
      $('vicScore').textContent = Math.floor(G.score); $('vicBest').textContent = G.best;
      startStory(ENDING, 'victory', 4, true);
    } else {
      $('lcTitle').textContent = 'Chapter ' + (G.level + 1) + ' Complete!';
      $('lcStars').innerHTML = stars.map(on => '<i class="' + (on ? 'on' : '') + '">★</i>').join('');
      const goals = [
        { ok: stars[0], t: 'Cleared' },
        { ok: stars[1], t: '≤' + L.hits + ' blot' + (L.hits === 1 ? '' : 's') },
        { ok: stars[2], t: '≥' + L.secs + 's left' }
      ];
      $('lcGoals').innerHTML = goals.map(g => '<span class="' + (g.ok ? 'ok' : 'no') + '">' + (g.ok ? '✓ ' : '✕ ') + g.t + '</span>').join(' &nbsp;·&nbsp; ');
      $('lcDrops').textContent = G.drops; $('lcHits').textContent = G.hits;
      $('lcTime').textContent = '+' + timeBonus; $('lcClean').textContent = clean ? '+300' : '—';
      $('lcScore').textContent = Math.floor(G.score);
      setState('levelcomplete'); showScreen('screen-complete');
    }
  }
  function gameOver(reason) {
    $('overReason').textContent = reason; loseLine(); $('overScore').textContent = Math.floor(G.score);
    saveBest(); sfx('lose');
    spawn(480, 100, 40, '#d4533b', 300, 1, 300);
    setState('gameover'); showScreen('screen-over');
  }

    // Pre-level briefing: what kind of challenge each chapter is
  const BRIEF = [
    { kind: 'Challenge: learn the basics of tempo matching', rules: [
      'Slide the weight with ◀ ▶ (or drag the rail) until your handle sits inside the gold band.',
      'In the band the rig speeds up and the gauge cools. Outside it, the rig slows and pressure rises.',
      'The target tempo shifts at every gate. Follow the new target.',
      'Ink blots appear later: dodge them with ▲ ▼ and collect the ink drops.'], tip: 'Take it slow: the gauge is forgiving here.' },
    { kind: 'Challenge: every lane has its own tempo', rules: [
      'Each lane has a different target tempo. The badges on the rail show them all, and the big one is your lane.',
      'When you switch lanes with ▲ ▼, retune the weight to that lane’s target.',
      'Some blots hop between lanes, so plan your lane changes.'], tip: 'Switch lanes early, then settle the weight.' },
    { kind: 'Challenge: wandering blots across three lanes', rules: [
      'Lanes still have their own tempos, but they are closer together.',
      'Blots wander. A dashed ring shows the lane a blot will hop to next.',
      'Each blot you hit adds pressure to the gauge. Gold seals are worth the most.'], tip: 'Weave, do not wobble: pick a lane and hold the beat.' },
    { kind: 'Challenge: speed and fast-cycling blots', rules: [
      'All three lanes share ONE tempo, so you can switch lanes without retuning.',
      'The rig is faster and blots cycle quickly, so keep an eye on what is coming.',
      'A blot hit adds a lot of pressure. Stay out of the way.'], tip: 'Tempo shifts at gates: re-centre the weight right after each one.' },
    { kind: 'Challenge: four lanes, one heartbeat, relentless blots', rules: [
      'All four lanes share ONE tempo, so you never retune when changing lanes.',
      'This is the fastest rig, with the densest blots and the harshest penalties.',
      'Keep the gauge cool with ink drops and a steady beat.'], tip: 'Stay calm: lane first, then the weight.' }
  ];
  function showBrief(i) {
    const c = LEVELS[i], b = BRIEF[i], st = prog.stars[i] || 0;
    $('brTitle').textContent = 'Chapter ' + (i + 1) + ': ' + META[i].name;
    $('brKind').textContent = b.kind;
    const chips = [
      c.lanes + ' lanes',
      c.time + ' seconds',
      '±' + c.tol + ' BPM band',
      c.split ? 'Different tempo per lane' : 'One shared tempo',
      c.moverChance ? 'Lane-hopping blots' : 'Standing blots'
    ];
    if (prog.best[i]) chips.push('Best ' + prog.best[i] + ' ' + '★'.repeat(st));
    $('brChips').innerHTML = chips.map(t => '<span>' + t + '</span>').join('');
    $('brRules').innerHTML = b.rules.map(t => '<li>' + t + '</li>').join('');
    $('brTip').textContent = 'Tip: ' + b.tip + ' A 3-2-1 countdown follows, so set your weight before the rig starts.';
    G.level = i; G.cfg = c; setState('brief'); showScreen('screen-brief');
  }
  /* ---------- Story engine (dialogue scenes drawn on the canvas) ---------- */
  function startStory(lines, after, ch, fin) {
    story = { lines, i: 0, t: 0, slots: [null, null], rec: {}, ch, fin: !!fin, after, wi: -1, wl: [] };
    setState('story'); showScreen(null); storyLine();
  }
  function storyLine() {
    const ln = story.lines[story.i]; story.t = 0; if (!ln) return;
    const w = ln[0], sl = story.slots;
    if (CAST[w]) {
      if (!sl.includes(w)) { const k = (story.rec[sl[0]] ?? -1) <= (story.rec[sl[1]] ?? -1) ? 0 : 1; if (sl[0] == null) sl[0] = w; else if (sl[1] == null) sl[1] = w; else sl[k] = w; }
      story.rec[w] = story.i;
    }
  }
  function storyNext() {
    if (!story) return;
    audio();
    const ln = story.lines[story.i];
    if (ln && ln[0] !== 'C' && story.t < ln[1].length) { story.t = ln[1].length; return; }
    story.i++; tone(1300, 0.04, 'square', 0.03);
    if (story.i >= story.lines.length) storyDone(); else storyLine();
  }
  function storyDone() {
    const s = story; story = null;
    if (s.after === 'play') showBrief(s.ch);
    else { setState('victory'); showScreen('screen-victory'); }
  }
  function skipStory() { if (story) storyDone(); }
  function begin(i) { G.level = i; G.cfg = LEVELS[i]; audio(); startStory(STORY[i], 'play', i, false); }
  function chooseChapter(i) { if (!unlocked(i)) return; G.score = 0; G.levelStartScore = 0; begin(i); }
  function continueGame() { const i = META.findIndex((_, k) => !(prog.stars[k] > 0)); chooseChapter(i < 0 ? 0 : i); }
  function enter() {
    const s = G.state;
    if (s === 'menu') continueGame(); else if (s === 'story') storyNext(); else if (s === 'brief') startLevel(G.level);
    else if (s === 'levelcomplete') nextLevel(); else if (s === 'gameover') retryLevel();
  }
  function loseLine() {
    const w = ['S', 'H', 'R', 'T'][Math.floor(Math.random() * 4)], l = LOSE[w];
    $('overLine').textContent = CAST[w].n + ': “' + l[Math.floor(Math.random() * l.length)] + '”';
  }
  function renderChapters() {
    $('chapters').innerHTML = META.map((m, i) => {
      const open = unlocked(i), st = prog.stars[i] || 0;
      return '<button class="chap" data-chap="' + i + '"' + (open ? '' : ' disabled') + ' style="--r:' + ((i - 2) * 0.8) + 'deg"><b class="no">' + m.no + '</b><span class="nm">' + m.name +
        '</span><span class="tg">' + (open ? m.tag : 'Clear the previous scroll first') + '</span><span class="st">' + '★'.repeat(st) + '☆'.repeat(3 - st) +
        '</span><span class="bs">' + (prog.best[i] ? 'Best ' + prog.best[i] : open ? 'Not cleared' : 'Locked') + '</span></button>';
    }).join('');
    $('bestStart').textContent = G.best;
    $('btnStart').textContent = prog.stars.some(Boolean) ? 'Continue' : 'Begin the Story';
    const rp = $('btnResetProg');
    if (rp) {
      rp.hidden = !(prog.stars.some(Boolean) || G.best > 0);
      rp.textContent = 'Reset progress';
      delete rp.dataset.confirm;
    }
  }
  function syncBar() {
    const s = G.state, d = (a, v) => { const b = document.querySelector('#bar [data-action=' + a + ']'); if (b) b.disabled = v; };
    d('continue', !['menu', 'story', 'brief', 'levelcomplete', 'gameover'].includes(s)); d('pause', s !== 'playing' && s !== 'paused');
    d('retry', !['playing', 'paused', 'gameover'].includes(s)); d('menu', s === 'menu'); d('skip', s !== 'story');
  }

  // Characters (original designs, drawn with canvas paths)
  function bust(g, who, cx, cy, s, talk, emo, flip) {
    const c = CAST[who], t = G.anim, gold = '#e0a526';
    g.save(); g.translate(cx, cy); g.scale(flip ? -s : s, s); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 3.5;
    const P = (pts, f) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = f; g.fill(); g.stroke(); };
    const E = (x, y, a, b, f) => { g.beginPath(); g.ellipse(x, y, a, b, 0, 0, 7); g.fillStyle = f; g.fill(); g.stroke(); };
    if (who === 'T') {                                   // Tick, the metronome spirit
      g.save(); g.translate(0, 110); g.rotate(Math.sin(t * 4) * 0.45); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -230); g.lineWidth = 6; g.stroke(); g.lineWidth = 3.5;
      P([[-16, -210], [16, -210], [16, -180], [-16, -180]], gold); g.restore();
      P([[-85, 170], [85, 170], [48, -60], [-48, -60]], c.c); P([[-60, -60], [60, -60], [50, -84], [-50, -84]], gold);
      for (const x of [-1, 1]) { E(x * 24, 30, 15, 17, '#fff'); E(x * 24 + x * 2, 34, 7, 9, INK); }
      g.beginPath(); if (talk) { g.ellipse(0, 78, 12, 9, 0, 0, 7); g.fillStyle = '#7a1d12'; g.fill(); } else g.arc(0, 70, 14, 0.2, Math.PI - 0.2);
      g.stroke(); g.restore(); return;
    }
    const k = emo === 'angry' ? 5 : emo === 'shock' ? -5 : 0, blink = Math.sin(t * 1.7 + cx) > 0.985;
    P([[-110, 175], [-100, 100], [-36, 84], [36, 84], [100, 100], [110, 175]], c.c);
    g.fillStyle = c.skin; g.fillRect(-17, 52, 34, 40); g.strokeRect(-17, 52, 34, 40);
    if (who === 'R') P([[-72, -30], [-76, 70], [-44, 78], [-44, 0], [44, 0], [44, 78], [76, 70], [72, -30], [40, -86], [-40, -86]], c.hair);
    else if (who === 'S') { E(0, -14, 64, 74, c.hair); E(0, -92, 26, 22, c.hair); }
    else { E(-58, 0, 14, 22, c.hair); E(58, 0, 14, 22, c.hair); E(0, -86, 15, 13, c.hair); }
    E(0, 6, 56, 64, c.skin);
    if (who === 'H') { P([[-44, 32], [44, 32], [26, 112], [0, 132], [-26, 112]], c.hair); E(0, 36, 28, 8, c.hair); }
    for (const x of [-1, 1]) {
      const ex = x * 25;
      g.beginPath(); g.moveTo(x * 12, -28 + k); g.lineTo(x * 40, -30 - k); g.lineWidth = who === 'H' ? 8 : 4; g.strokeStyle = who === 'H' ? c.hair : INK; g.stroke(); g.strokeStyle = INK; g.lineWidth = 3.5;
      if (blink) { g.beginPath(); g.arc(ex, 10, 13, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); continue; }
      E(ex, 8, 15, 18, '#fff'); E(ex + x * 2, 11, 10, 13, c.eye); E(ex + x * 2, 12, 5, 7, INK);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + x * 2 - 4, 5, 4, 0, 7); g.fill();
    }
    g.beginPath(); if (talk) { g.ellipse(0, 46, 9, 7, 0, 0, 7); g.fillStyle = '#b8344a'; g.fill(); } else if (emo === 'happy') g.arc(0, 38, 11, 0.2, Math.PI - 0.2); else { g.moveTo(-7, 46); g.lineTo(7, 46); }
    g.stroke(); g.fillStyle = 'rgba(255,120,140,.35)'; g.beginPath(); g.ellipse(-38, 32, 10, 6, 0, 0, 7); g.ellipse(38, 32, 10, 6, 0, 0, 7); g.fill();
    if (who === 'S') {
      P([[-60, -6], [-46, -46], [-22, -14], [0, -54], [22, -14], [46, -46], [60, -6], [60, -44], [0, -76], [-60, -44]], c.hair);
      g.strokeStyle = '#b3402a'; g.lineWidth = 6; g.beginPath(); g.moveTo(-34, -104); g.lineTo(38, -74); g.stroke(); g.strokeStyle = INK; g.lineWidth = 3.5; E(-40, 34, 7, 4, 'rgba(23,17,13,.55)');
    } else if (who === 'R') {
      P([[-62, -8], [-60, -60], [0, -92], [60, -60], [62, -8], [34, -26], [0, -14], [-34, -26]], c.hair); P([[40, -60], [56, -52], [48, -40]], gold);
      g.beginPath(); g.arc(74, 130, 58, Math.PI, 0); g.closePath(); g.fillStyle = '#f6e7c3'; g.fill(); g.stroke();
      g.beginPath(); for (let i = 1; i < 4; i++) { g.moveTo(74, 130); g.lineTo(74 + Math.cos(Math.PI + i * Math.PI / 4) * 58, 130 + Math.sin(Math.PI + i * Math.PI / 4) * 58); } g.stroke();
    }
    if (emo === 'sweat' || emo === 'shock') { g.beginPath(); g.moveTo(68, -52); g.quadraticCurveTo(86, -22, 72, -12); g.quadraticCurveTo(58, -22, 68, -52); g.fillStyle = '#9ed8ff'; g.fill(); g.stroke(); }
    if (emo === 'angry') { g.strokeStyle = '#d4533b'; g.lineWidth = 5; g.beginPath(); g.moveTo(52, -84); g.lineTo(76, -60); g.moveTo(76, -84); g.lineTo(52, -60); g.stroke(); }
    if (emo === 'happy') { g.fillStyle = gold; g.font = '34px serif'; g.fillText('✦', -96, -60); }
    g.restore();
  }
  const emoFor = s => /\?!|!\?|Eh\?|You’re helping/.test(s) ? 'shock' : /Grr/.test(s) ? 'angry' : /!$/.test(s) ? 'happy' : /…$/.test(s) ? 'sweat' : '';
  function wrapLines(s, mw) {
    const out = []; let l = '';
    for (const w of s.split(' ')) { const t = l ? l + ' ' + w : w; if (ctx.measureText(t).width > mw && l) { out.push(l); l = w; } else l = t; }
    out.push(l); return out;
  }
  function lantern(x, y) {
    const g = ctx.createRadialGradient(x, y, 4, x, y, 46); g.addColorStop(0, 'rgba(255,190,90,.55)'); g.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 46, 0, 7); ctx.fill();
    ctx.fillStyle = '#d4533b'; ctx.strokeStyle = INK; ctx.lineWidth = 2.5; rr(x - 14, y - 18, 28, 36, 10); ctx.fill(); ctx.stroke();
  }
  function scenery(idx, fin) {
    const ti = fin ? 3 : idx, th = THEMES[ti], t = G.anim;
    drawBackground(th, ti, t * 18);
    ctx.fillStyle = 'rgba(30,16,8,.35)'; ctx.fillRect(0, 430, W, 110);
    if (idx < 2 && !fin) {                                   // paper-screen windows
      ctx.strokeStyle = th.line; ctx.lineWidth = 3;
      for (const x of [70, 380, 690]) {
        ctx.fillStyle = 'rgba(255,250,230,.35)'; ctx.fillRect(x, 40, 200, 230); ctx.strokeRect(x, 40, 200, 230); ctx.beginPath();
        for (let k = 1; k < 4; k++) { ctx.moveTo(x + k * 50, 40); ctx.lineTo(x + k * 50, 270); }
        for (let k = 1; k < 5; k++) { ctx.moveTo(x, 40 + k * 46); ctx.lineTo(x + 200, 40 + k * 46); }
        ctx.stroke();
      }
    }
    if (idx === 2 && !fin) { ctx.strokeStyle = 'rgba(200,220,230,.5)'; ctx.lineWidth = 2; ctx.beginPath(); for (let i = 0; i < 70; i++) { const x = (i * 97 + t * 260) % 1000 - 20, y = (i * 53 + t * 620) % 560; ctx.moveTo(x, y); ctx.lineTo(x - 8, y + 22); } ctx.stroke(); }
    if (idx === 3 || fin) for (let k = 0; k < 9; k++) lantern(60 + k * 105, fin ? 540 - ((t * 40 + k * 80) % 600) : 70 + Math.sin(t * 1.6 + k) * 8);
    if (idx === 4 && !fin) for (let k = 0; k < 6; k++) { ctx.fillStyle = th.accent; ctx.strokeStyle = th.gold; ctx.lineWidth = 3; ctx.fillRect(60 + k * 165, 0, 46, 130 + (k % 2) * 30); ctx.strokeRect(60 + k * 165, 0, 46, 130 + (k % 2) * 30); }
  }
  function drawStory() {
    const st = story, ln = st.lines[st.i]; if (!ln) return;
    const idx = st.fin ? 4 : st.ch, th = THEMES[st.fin ? 3 : idx], full = ln[0] === 'C' ? 99 : ln[1].length, done = st.t >= full;
    scenery(idx, st.fin); ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
    if (ln[0] === 'C') {
      ctx.fillStyle = 'rgba(14,8,5,.93)'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = th.accent; ctx.lineWidth = 16; ctx.lineCap = 'round'; ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.arc(W / 2, 270, 170, -1.2, -1.2 + Math.PI * 1.85 * Math.min(1, st.t / 30)); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.textAlign = 'center'; ctx.fillStyle = th.gold; ctx.font = '28px ' + DISP; ctx.fillText(ln[1], W / 2, 215);
      ctx.fillStyle = '#fff'; ctx.font = Math.min(66, 860 / ln[2].length * 1.6) + 'px ' + DISP; ctx.fillText(ln[2], W / 2, 295);
      ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = '17px "Zen Maru Gothic",sans-serif'; ctx.fillText('Enter / click to continue', W / 2, 440); return;
    }
    if (ln[0] === 'N') {
      ctx.fillStyle = '#f6e7c3'; ctx.strokeStyle = INK; ctx.lineWidth = 3; rr(80, 250, 800, 80, 8); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 9; ctx.strokeStyle = INK; ctx.beginPath(); ctx.moveTo(110, 300); ctx.bezierCurveTo(260, 240, 340, 330, 480, 285); ctx.bezierCurveTo(620, 240, 720, 330, 850, 280); ctx.stroke();
      ctx.font = BF; if (st.wi !== st.i) { st.wl = wrapLines(ln[1], 780); st.wi = st.i; }
      const h = st.wl.length * 30 + 30, y0 = 510 - h;
      ctx.fillStyle = '#fffaf0'; ctx.strokeStyle = INK; ctx.lineWidth = 4; rr(40, y0, 880, h, 14); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK; ctx.textAlign = 'left'; let n = Math.floor(st.t), y = y0 + 36;
      for (const l of st.wl) { if (n <= 0) break; ctx.fillText(l.slice(0, n), 64, y); n -= l.length; y += 30; }
    } else {
      const w = ln[0], c = CAST[w], side = st.slots.indexOf(w), talk = !done && Math.sin(st.t * 0.9) > -0.2;
      if (/!$/.test(ln[1]) && ln[1].length < 70) { ctx.strokeStyle = th.line; ctx.lineWidth = 3; ctx.beginPath(); for (let i = 0; i < 36; i++) { const a = i / 36 * 6.283; ctx.moveTo(side ? 720 : 240, 260); ctx.lineTo((side ? 720 : 240) + Math.cos(a) * 700, 260 + Math.sin(a) * 700); } ctx.stroke(); }
      st.slots.forEach((who, k) => {
        if (!who) return; const on = who === w; ctx.globalAlpha = on ? 1 : 0.5;
        bust(ctx, who, k ? 720 : 240, on ? 345 + (talk ? Math.sin(G.anim * 20) * 1.5 : 0) : 372, on ? 1.5 : 1.25, on && talk, on ? emoFor(ln[1]) : '', k === 1); ctx.globalAlpha = 1;
      });
      ctx.font = BF; if (st.wi !== st.i) { st.wl = wrapLines(ln[1], 440); st.wi = st.i; }
      const bw = 500, bh = st.wl.length * 30 + 66, bx = side ? 40 : 420, by = 34, b1 = side ? bx + bw - 130 : bx + 70, b2 = b1 + 60;
      ctx.fillStyle = '#fffaf0'; ctx.strokeStyle = INK; ctx.lineWidth = 4; rr(bx, by, bw, bh, 28); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b1, by + bh - 1); ctx.lineTo(side ? 640 : 330, 236); ctx.lineTo(b2, by + bh - 1); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fffaf0'; ctx.fillRect(b1 + 2, by + bh - 4, 56, 7);
      ctx.fillStyle = c.c; ctx.font = '17px ' + DISP; const nw = ctx.measureText(c.n).width + 30; rr(bx + 24, by - 14, nw, 30, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(c.n, bx + 39, by + 7);
      ctx.fillStyle = INK; ctx.font = BF; let n = Math.floor(st.t), y = by + 54;
      for (const l of st.wl) { if (n <= 0) break; ctx.fillText(l.slice(0, n), bx + 30, y); n -= l.length; y += 30; }
    }
    if (ln[2]) { ctx.save(); ctx.translate(ln[0] === 'N' ? 800 : 480, ln[0] === 'N' ? 130 : 480); ctx.rotate(ln[0] === 'N' ? 0.14 : -0.08); ctx.font = '60px ' + DISP; ctx.textAlign = 'center'; ctx.lineWidth = 9; ctx.strokeStyle = INK; ctx.strokeText(ln[2], 0, 0); ctx.fillStyle = th.gold; ctx.fillText(ln[2], 0, 0); ctx.restore(); }
    ctx.textAlign = 'right'; ctx.font = '14px "Zen Maru Gothic",sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.fillStyle = '#fff';
    ctx.strokeText('Enter · next    S · skip', W - 16, H - 10); ctx.fillText('Enter · next    S · skip', W - 16, H - 10);
    if (done && Math.sin(G.anim * 6) > 0) { ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(W - 60, H - 52); ctx.lineTo(W - 40, H - 52); ctx.lineTo(W - 50, H - 38); ctx.fill(); }
  }

  /* ---------- Effects ---------- */
  function spawn(x, y, n, color, sp, life, g) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = sp * (0.3 + Math.random());
      G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.5 + Math.random() * 0.7), max: life, r: 2 + Math.random() * 3, c: color, g });
    }
  }
  function floatText(x, y, text, color) { G.texts.push({ x, y, text, color, life: 1 }); }
  function updateFx(dt) {
    for (const p of G.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.life -= dt; }
    G.parts = G.parts.filter(p => p.life > 0);
    for (const t of G.texts) { t.y -= 40 * dt; t.life -= dt; }
    G.texts = G.texts.filter(t => t.life > 0);
  }

  /* ---------- Input ---------- */
  function changeLane(d) { if (G.state === 'playing') G.lane = clamp(G.lane + d, 0, G.cfg.lanes - 1); }

  window.addEventListener('keydown', e => {
    const c = e.code;
    if ((G.state === 'playing' || G.state === 'story' || G.state === 'brief') && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(c)) e.preventDefault();
    keys.add(c);
    if (e.repeat) return;
    const btnFocused = document.activeElement && document.activeElement.tagName === 'BUTTON';
    if (G.state === 'brief') {
      if (c === 'Space' || (c === 'Enter' && !btnFocused)) startLevel(G.level); else if (c === 'KeyL') toMenu();
      return;
    }
    if (G.state === 'story') {
      if (c === 'Space' || c === 'ArrowRight' || (c === 'Enter' && !btnFocused)) storyNext(); else if (c === 'KeyS') skipStory(); else if (c === 'KeyL') toMenu();
      return;
    }
    if (c === 'ArrowUp' || c === 'KeyW') changeLane(-1);
    else if (c === 'ArrowDown' || c === 'KeyS') changeLane(1);
    else if (c === 'Escape' || c === 'KeyP') togglePause();
    else if (c === 'KeyR') { if (['playing', 'paused', 'gameover'].includes(G.state)) retryLevel(); }
    else if (c === 'KeyM') toggleMute();
    else if (c === 'Enter' && !btnFocused) enter();
    else if (c === 'KeyL' && G.state !== 'menu') toMenu();
    else if (G.state === 'menu' && /^Digit[1-5]$/.test(c)) chooseChapter(+c[5] - 1);
  });
  window.addEventListener('keyup', e => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); touch.left = touch.right = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'playing') togglePause(); });

  function handleInput(dt) {
    const fine = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Space');
    const rate = 110 * (fine ? 0.3 : 1);
    const left = keys.has('ArrowLeft') || keys.has('KeyA') || touch.left;
    const right = keys.has('ArrowRight') || keys.has('KeyD') || touch.right;
    if (left && !right) G.bpm -= rate * dt;
    if (right && !left) G.bpm += rate * dt;
    G.bpm = clamp(G.bpm, BPM_MIN, BPM_MAX);
  }

  // Mouse / touch on canvas: drag the tempo rail, tap a lane
  let dragRail = false;
  function canvasPos(e) { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; }
  function setBpmFromX(x) { G.bpm = clamp(BPM_MIN + (x - RX0) / (RX1 - RX0) * (BPM_MAX - BPM_MIN), BPM_MIN, BPM_MAX); }
  canvas.addEventListener('pointerdown', e => {
    if (G.state === 'story') { audio(); storyNext(); return; }
    if (G.state !== 'playing') return;
    e.preventDefault();
    const p = canvasPos(e);
    if (p.y >= 442 && p.x >= RX0 - 30 && p.x <= RX1 + 30) {
      dragRail = true; try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      setBpmFromX(p.x);
    } else if (p.y >= TRACK_TOP && p.y <= TRACK_BOT) {
      G.lane = clamp(Math.floor((p.y - TRACK_TOP) / laneH()), 0, G.cfg.lanes - 1);
    }
  });
  canvas.addEventListener('pointermove', e => { if (dragRail && G.state === 'playing') setBpmFromX(canvasPos(e).x); });
  ['pointerup', 'pointercancel'].forEach(ev => canvas.addEventListener(ev, () => { dragRail = false; }));
  canvas.addEventListener('wheel', e => {
    if (G.state !== 'playing') return;
    e.preventDefault();
    const dir = e.deltaY < 0 || e.deltaX > 0 ? 1 : -1;
    const step = e.shiftKey ? 1 : 4;
    G.bpm = clamp(G.bpm + dir * step, BPM_MIN, BPM_MAX);
  }, { passive: false });

  // On-screen touch buttons
  document.querySelectorAll('.tbtn').forEach(b => {
    const k = b.dataset.t;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      b.classList.add('on');
      if (k === 'up') changeLane(-1); else if (k === 'down') changeLane(1); else touch[k] = true;
    });
    const off = () => { b.classList.remove('on'); if (k === 'left' || k === 'right') touch[k] = false; };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => b.addEventListener(ev, off));
    b.addEventListener('contextmenu', e => e.preventDefault());
  });

  // All DOM buttons (single delegated listener, registered once)
  document.addEventListener('click', e => {
    const ch = e.target.closest('[data-chap]'); if (ch) { chooseChapter(+ch.dataset.chap); return; }
    const b = e.target.closest('[data-action]'); if (!b) return;
    b.blur();
    switch (b.dataset.action) {
      case 'start': case 'continue': enter(); break;
      case 'restart': startGame(); break;
      case 'skip': skipStory(); break;
      case 'go': startLevel(G.level); break;
      case 'retry': retryLevel(); break;
      case 'resume': if (G.state === 'paused') togglePause(); break;
      case 'pause': togglePause(); break;
      case 'menu': toMenu(); break;
      case 'next': if (G.state === 'levelcomplete') nextLevel(); break;
      case 'mute': toggleMute(); break;
      case 'resetprog': {
        if (!b.dataset.confirm) {
          b.dataset.confirm = '1'; b.textContent = 'Click again to confirm';
          setTimeout(() => { if (b.dataset.confirm) { delete b.dataset.confirm; b.textContent = 'Reset progress'; } }, 3000);
          return;
        }
        prog = { stars: [], best: [] }; G.best = 0;
        try { localStorage.removeItem('cm_prog'); localStorage.removeItem('cm_best'); } catch (err) { /* ignore */ }
        renderChapters();
        break;
      }
    }
  });

  /* ---------- Simulation ---------- */
  // Works out target tempo / error / sync quality for the current lane. Returns 0..1 sync value.
  function computeSync() {
    const seg = G.lvl.segs[G.segIdx], tol = G.cfg.tol;
    G.target = seg.t[G.lane];
    G.err = Math.abs(G.bpm - G.target);
    G.sync = G.err <= tol ? 'in' : (G.err <= tol * 2 ? 'close' : 'off');
    G.perfect = G.err <= tol * 0.4;
    return G.err <= tol ? 1 : Math.max(0, 1 - (G.err - tol) / (tol * 4));
  }

  function hitBlot(b) {
    b.hit = true; G.hits++; G.syncTime = 0; G.mult = 1;
    const pen = G.cfg.blotPen || 22;
    G.pressure = clamp(G.pressure + pen, 0, 100);
    G.stun = 0.8; G.inv = 1.4; G.shake = 0.4;
    const y = laneY(G.laneF);
    spawn(RIG_X, y, 26, '#15110f', 260, 0.8, 500);
    floatText(RIG_X, y - 50, 'BLOT! +' + pen + '% pressure', '#ff7058');
    sfx('hit');
  }

  function updatePlay(dt) {
    const cfg = G.cfg, lvl = G.lvl, segs = lvl.segs;
    G.clock += dt; G.timeLeft -= dt;
    if (G.stun > 0) G.stun -= dt;
    if (G.inv > 0) G.inv -= dt;
    if (G.shiftFlash > 0) G.shiftFlash -= dt;

    // Advance to the next platform when its gate passes the rig
    while (G.segIdx + 1 < segs.length && G.dist >= segs[G.segIdx + 1].x) { G.segIdx++; G.shiftFlash = 1; sfx('shift'); }

    const sync = computeSync();
    if (G.sync === 'in') {
      G.syncTime += dt;
      if (G.syncTime > G.bestSyncTime) G.bestSyncTime = G.syncTime;
      G.mult = 1 + Math.min(3, Math.floor(G.syncTime / 4)) * 0.5;
      G.pressure -= (cfg.cool || 10) * (G.perfect ? 1.25 : 1) * dt;
      G.score += 40 * (G.level + 1) * G.mult * dt;
    } else if (G.sync === 'off') {
      G.syncTime = 0; G.mult = 1;
      G.pressure += cfg.rate * (0.4 + 0.6 * clamp((G.err - cfg.tol * 2) / 60, 0, 1)) * dt;
    }
    G.pressure = clamp(G.pressure, 0, 100);

    let tgt = cfg.speed * (0.4 + 0.6 * sync);
    if (G.stun > 0) tgt *= 0.4;
    G.speed += (tgt - G.speed) * Math.min(1, dt * 4);
    G.dist += G.speed * dt;
    G.laneF += (G.lane - G.laneF) * Math.min(1, dt * 14);
    if (!G.trail.length || G.dist - G.trail[G.trail.length - 1].d >= 12) {
      G.trail.push({ d: G.dist, l: G.laneF, s: G.perfect ? 2 : (G.sync === 'in' ? 1 : 0) });
      if (G.trail.length > 28) G.trail.shift();
    }

    // Blots (cycling ones hop lane on a timer)
    for (const b of lvl.blots) {
      if (b.mover) b.lane = (Math.floor(G.clock / b.period) + b.start) % cfg.lanes;
      b.laneF += (b.lane - b.laneF) * Math.min(1, dt * 10);
      if (b.hit || G.inv > 0) continue;
      if (Math.abs(b.x - G.dist) < 44 && Math.abs(b.laneF - G.laneF) < 0.6) hitBlot(b);
    }
    // Collectibles (swept tolerance prevents tunneling at high rig speeds)
    const itemReach = Math.max(34, G.speed * dt * 0.6);
    for (const it of lvl.items) {
      if (it.got) continue;
      if (Math.abs(it.x - G.dist) < itemReach && Math.abs(it.lane - G.laneF) < 0.55) {
        it.got = true;
        const y = laneY(it.lane);
        if (it.type === 'seal') { G.score += 250; G.pressure = clamp(G.pressure - 15, 0, 100); floatText(RIG_X, y - 40, '+250 SEAL  -15%', '#f0c04a'); spawn(RIG_X, y, 18, '#f0c04a', 200, 0.7, 100); sfx('seal'); }
        else { G.score += 100; G.drops++; G.pressure = clamp(G.pressure - 3, 0, 100); floatText(RIG_X, y - 40, '+100', '#8fd3ff'); spawn(RIG_X, y, 10, '#8fd3ff', 150, 0.5, 100); sfx('drop'); }
      }
    }

    // Win / lose
    if (G.dist >= cfg.length) { G.dist = cfg.length; G.timeLeft = Math.max(0, G.timeLeft); completeLevel(); return; }
    if (G.pressure >= 100) { gameOver('The pressure gauge hit the redline!'); return; }
    if (G.timeLeft <= 0) { G.timeLeft = 0; gameOver('Time ran out before you reached the finish gate.'); }
  }

  function update(dt) {
    if (G.state === 'paused') return;
    G.anim += dt;
    updateFx(dt);
    if (G.shake > 0) G.shake -= dt;
    if (G.beatPulse > 0) G.beatPulse = Math.max(0, G.beatPulse - dt * 5);

    if (G.state === 'story') { story.t += dt * 46; return; }
    if (G.state === 'levelcomplete') return;
    if (G.state !== 'playing') return;

    handleInput(dt);
    // Pendulum animation + metronome tick on each centre crossing
    G.phase += dt * Math.PI * G.bpm / 60;
    const s = Math.sin(G.phase) >= 0 ? 1 : -1;
    if (s !== G.lastSign) {
      G.lastSign = s; G.beatPulse = 1; sfx('tick');
      if (G.cd <= 0 && G.perfect) spawn(RIG_X, laneY(G.laneF), 4, '#ffd36a', 90, 0.45, 20);
    }

    if (G.cd > 0) {                                // 3-2-1 countdown (tweak tempo and lane freely)
      const prevCeil = Math.ceil(G.cd);
      G.cd -= dt;
      if (G.cd > 0 && Math.ceil(G.cd) < prevCeil) sfx('cd');
      G.laneF += (G.lane - G.laneF) * Math.min(1, dt * 14);
      computeSync();
      if (G.cd <= 0) { G.cd = 0; G.goFlash = 0.8; sfx('go'); }
      return;
    }
    if (G.goFlash > 0) G.goFlash -= dt;
    updatePlay(dt);
  }

  function updateHUD() {
    hudLevel.textContent = (G.level + 1) + '/' + LEVELS.length;
    hudScore.textContent = String(Math.floor(G.score)).padStart(6, '0');
    hudTime.textContent = Math.max(0, Math.ceil(G.timeLeft));
    hudTime.classList.toggle('low', G.state === 'playing' && G.timeLeft < 10);
  }

  /* ---------- Rendering ---------- */
  function pill(text, x, y, o) {
    o = o || {};
    ctx.font = o.font || '600 14px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 24, h = o.h || 26;
    let rx = x - w / 2; if (o.align === 'right') rx = x - w; else if (o.align === 'left') rx = x;
    ctx.fillStyle = o.bg || 'rgba(20,12,8,0.75)'; rr(rx, y - h / 2, w, h, h / 2); ctx.fill();
    ctx.fillStyle = o.color || '#f6e7c3'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + w / 2, y + 1);
    ctx.textBaseline = 'alphabetic';
  }

  function drawBackground(th, idx, scroll) {
    ctx.drawImage(paper[idx], 0, 0);
    ctx.fillStyle = th.sun; ctx.beginPath(); ctx.arc(790, 175, 52, 0, Math.PI * 2); ctx.fill();
    const layers = [
      { base: 300, amp: 34, par: 0.05, f: 0.006, a: 0.12 },
      { base: 340, amp: 40, par: 0.12, f: 0.009, a: 0.20 },
      { base: 380, amp: 30, par: 0.25, f: 0.012, a: 0.30 }
    ];
    layers.forEach((L, li) => {
      ctx.fillStyle = 'rgba(' + th.mount + ',' + L.a + ')';
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 12) {
        const sx = x + scroll * L.par;
        ctx.lineTo(x, L.base - L.amp * (0.5 + 0.5 * Math.sin(sx * L.f + li * 2)) - L.amp * 0.4 * Math.sin(sx * L.f * 2.3 + li));
      }
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    });
  }

  function drawTrack(th) {
    const cfg = G.cfg, n = cfg.lanes, lh = laneH(), segs = G.lvl.segs;
    for (let l = 0; l < n; l++) { ctx.fillStyle = l % 2 ? th.lane2 : th.lane1; ctx.fillRect(0, TRACK_TOP + l * lh, W, lh); }

    // Cadence platforms
    for (let i = Math.max(0, G.segIdx - 1); i <= Math.min(segs.length - 1, G.segIdx + 2); i++) {
      const seg = segs[i], nextX = segs[i + 1] ? segs[i + 1].x : seg.x + cfg.segLen;
      const sx = RIG_X + (seg.x - G.dist), ex = RIG_X + (nextX - G.dist);
      if (ex < 0 || sx > W) continue;
      for (let l = 0; l < n; l++) {
        const top = TRACK_TOP + l * lh + 6, hh = lh - 12, cur = (i === G.segIdx && l === G.lane);
        const x0 = sx + 4, x1 = ex - 4;
        ctx.globalAlpha = cur ? (G.sync === 'in' ? 0.38 : 0.22) : 0.10;
        ctx.fillStyle = (cur && G.sync === 'in') ? '#4fd68a' : LANE_COLORS[l];
        ctx.fillRect(x0, top, x1 - x0, hh);
        ctx.globalAlpha = cur ? 0.9 : 0.45; ctx.strokeStyle = LANE_COLORS[l]; ctx.lineWidth = cur ? 3 : 2;
        ctx.strokeRect(x0, top, x1 - x0, hh);
        ctx.globalAlpha = 1;
        // Beat notches: spacing shows the cadence (distance covered per beat at full speed)
        const t = seg.t[l], dd = cfg.speed * 60 / t;
        ctx.strokeStyle = th.line; ctx.lineWidth = 2; ctx.beginPath();
        const k = Math.max(0, Math.ceil((10 - sx) / dd));
        for (let x = sx + k * dd; x < Math.min(ex, W + 10); x += dd) { ctx.moveTo(x, top + hh - 14); ctx.lineTo(x, top + hh - 4); }
        ctx.stroke();
        const lx = Math.max(sx + 14, 34);
        if (ex - lx > 100) { ctx.fillStyle = th.text; ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(t + ' BPM', lx, top + 20); }
      }
      if (i > 0 && sx > -10 && sx < W) {                       // gate line at each tempo shift
        ctx.strokeStyle = th.gold; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(sx, TRACK_TOP); ctx.lineTo(sx, TRACK_BOT); ctx.stroke();
      }
    }

    // Lane separators (scrolling dashes) and borders
    ctx.strokeStyle = th.line; ctx.lineWidth = 2; ctx.setLineDash([26, 18]); ctx.lineDashOffset = G.dist % 44;
    for (let l = 1; l < n; l++) { const y = TRACK_TOP + l * lh; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, TRACK_TOP); ctx.lineTo(W, TRACK_TOP); ctx.moveTo(0, TRACK_BOT); ctx.lineTo(W, TRACK_BOT); ctx.stroke();

    // Finish gate
    const fx = RIG_X + (cfg.length - G.dist);
    if (fx < W + 60) {
      ctx.fillStyle = 'rgba(224,165,38,0.35)'; ctx.fillRect(fx + 40, TRACK_TOP, W, TRACK_BOT - TRACK_TOP);
      for (let y = TRACK_TOP, r = 0; y < TRACK_BOT; y += 20, r++) for (let c = 0; c < 2; c++) {
        ctx.fillStyle = (r + c) % 2 ? '#f6e7c3' : '#15110f'; ctx.fillRect(fx + c * 20, y, 20, Math.min(20, TRACK_BOT - y));
      }
      ctx.fillStyle = th.text; ctx.font = 'bold 14px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('FINISH', fx + 4, TRACK_TOP - 6);
    }

    // Lane tabs on the left edge
    for (let l = 0; l < n; l++) {
      ctx.fillStyle = LANE_COLORS[l]; rr(0, TRACK_TOP + l * lh + lh / 2 - 13, 24, 26, 6); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(l + 1, 12, TRACK_TOP + l * lh + lh / 2 + 5);
    }
  }

  function drawItem(it, th) {
    const sx = RIG_X + (it.x - G.dist); if (sx < -30 || sx > W + 30) return;
    const y = laneY(it.lane) + Math.sin(G.anim * 4 + it.x * 0.05) * 4;
    if (it.got) return;
    if (it.type === 'seal') {
      const g = ctx.createRadialGradient(sx, y, 2, sx, y, 22); g.addColorStop(0, 'rgba(240,192,74,0.6)'); g.addColorStop(1, 'rgba(240,192,74,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, y, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f0c04a'; ctx.strokeStyle = '#7a5410'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, y, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#b3402a'; ctx.fillRect(sx - 6, y - 6, 12, 12);
    } else {
      ctx.beginPath(); ctx.moveTo(sx, y - 14);
      ctx.bezierCurveTo(sx + 14, y + 2, sx + 10, y + 13, sx, y + 13);
      ctx.bezierCurveTo(sx - 10, y + 13, sx - 14, y + 2, sx, y - 14);
      ctx.fillStyle = '#1d2a44'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.ellipse(sx - 3, y + 2, 2, 4, 0.3, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawBlot(b, th) {
    const sx = RIG_X + (b.x - G.dist); if (sx < -60 || sx > W + 60) return;
    const y = TRACK_TOP + laneH() * (b.laneF + 0.5), k = 1 + 0.05 * Math.sin(G.anim * 3 + b.x);
    for (let j = 0; j < BLOB_N; j++) {
      const r = b.pts[j] * k;
      blotX[j] = sx + BLOB_COS[j] * r * 1.15;
      blotY[j] = y + BLOB_SIN[j] * r * 0.9;
    }
    ctx.globalAlpha = b.hit ? 0.3 : 1;
    ctx.beginPath(); ctx.moveTo((blotX[0] + blotX[BLOB_N - 1]) / 2, (blotY[0] + blotY[BLOB_N - 1]) / 2);
    for (let j = 0; j < BLOB_N; j++) {
      const n = (j + 1) % BLOB_N;
      ctx.quadraticCurveTo(blotX[j], blotY[j], (blotX[j] + blotX[n]) / 2, (blotY[j] + blotY[n]) / 2);
    }
    ctx.closePath(); ctx.fillStyle = '#120e0c'; ctx.fill();
    ctx.lineWidth = b.mover ? 2.5 : 1.5; ctx.strokeStyle = b.mover ? '#d4533b' : th.gold; ctx.stroke();
    ctx.fillStyle = '#120e0c';
    ctx.beginPath(); ctx.arc(sx + 38, y - 14, 4, 0, 7); ctx.arc(sx - 36, y + 16, 3, 0, 7); ctx.arc(sx + 12, y + 34, 3.5, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
    if (b.mover && !b.hit) {                       // warning ring + direction cue on the lane it will jump to
      const frac = (G.clock / b.period) % 1;
      if (frac > 0.65) {
        const nextLane = (b.lane + 1) % G.cfg.lanes;
        const ny = laneY(nextLane), alpha = (frac - 0.65) / 0.35;
        ctx.globalAlpha = alpha * 0.65; ctx.strokeStyle = '#d4533b'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(sx, ny); ctx.stroke();
        ctx.globalAlpha = alpha; ctx.lineWidth = 3; ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.arc(sx, ny, 30, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        const dir = ny > y ? 1 : -1;
        ctx.fillStyle = '#d4533b'; ctx.beginPath();
        ctx.moveTo(sx, ny + dir * 10); ctx.lineTo(sx - 6, ny - dir * 2); ctx.lineTo(sx + 6, ny - dir * 2);
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  function drawInkTrail(th) {
    if (G.trail.length < 2) return;
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 1; i < G.trail.length; i++) {
      const a = G.trail[i - 1], b = G.trail[i];
      const x1 = RIG_X + (a.d - G.dist), x2 = RIG_X + (b.d - G.dist);
      if (x2 < -10) continue;
      const t = i / G.trail.length;
      ctx.globalAlpha = t * 0.45;
      ctx.lineWidth = 2 + t * 8;
      ctx.strokeStyle = b.s === 2 ? '#ffd36a' : (b.s === 1 ? '#4fd68a' : th.text);
      ctx.beginPath(); ctx.moveTo(x1, laneY(a.l) + 28); ctx.lineTo(x2, laneY(b.l) + 28); ctx.stroke();
    }
    ctx.restore();
  }

  function drawRig(th) {
    const cfg = G.cfg, y = TRACK_TOP + laneH() * (G.laneF + 0.5), s = Math.min(1, laneH() / 118);
    ctx.save(); ctx.translate(RIG_X, y);
    // Speed streaks
    const sp = G.speed / cfg.speed;
    ctx.strokeStyle = th.line; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      const off = (G.anim * 500 + k * 61) % 180, yy = (k - 2) * 14 * s, x1 = -46 * s - off * 0.5 * sp;
      ctx.beginPath(); ctx.moveTo(x1, yy); ctx.lineTo(x1 - (10 + 30 * sp) * s, yy); ctx.stroke();
    }
    if (G.state === 'playing' && G.sync === 'in') {   // sync glow
      const gr = (76 + G.beatPulse * 14) * s;
      const g = ctx.createRadialGradient(0, 0, 10, 0, 0, gr); g.addColorStop(0, 'rgba(80,220,140,' + (0.34 + G.beatPulse * 0.18).toFixed(2) + ')'); g.addColorStop(1, 'rgba(80,220,140,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, gr, 0, Math.PI * 2); ctx.fill();
    }
    if (G.inv > 0 && Math.floor(G.anim * 18) % 2 === 0) ctx.globalAlpha = 0.45;
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 46, 46, 6, 0, 0, Math.PI * 2); ctx.fill();
    // Sled with brush-curl runner
    ctx.fillStyle = '#3a2414'; rr(-44, 32, 88, 10, 5); ctx.fill();
    ctx.strokeStyle = '#3a2414'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(44, 37); ctx.quadraticCurveTo(60, 38, 55, 22); ctx.stroke();
    // Body
    const g = ctx.createLinearGradient(-26, 0, 26, 0); g.addColorStop(0, th.accent); g.addColorStop(0.5, '#e8b87a'); g.addColorStop(1, th.accent);
    ctx.fillStyle = g; ctx.strokeStyle = '#2a170c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-26, 32); ctx.lineTo(26, 32); ctx.lineTo(12, -34); ctx.lineTo(-12, -34); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1a0f08'; rr(-5, -30, 10, 44, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(40,20,8,0.7)'; ctx.lineWidth = 2;
    for (let k = 0; k < 6; k++) { const yy = -26 + k * 8; ctx.beginPath(); ctx.moveTo(-12 + k, yy); ctx.lineTo(-7, yy); ctx.moveTo(7, yy); ctx.lineTo(12 - k, yy); ctx.stroke(); }
    ctx.fillStyle = th.gold; ctx.fillRect(-14, -38, 28, 6);
    // Pendulum: the weight slides along the rod according to the tempo (higher = slower)
    const pr = (G.bpm - BPM_MIN) / (BPM_MAX - BPM_MIN), d = 80 * (0.18 + 0.74 * (1 - pr));
    ctx.save(); ctx.translate(0, 18); ctx.rotate(Math.sin(G.phase) * 0.5);
    ctx.strokeStyle = '#1a0f08'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, -80); ctx.stroke();
    ctx.fillStyle = th.gold; ctx.strokeStyle = '#2a170c'; ctx.lineWidth = 2; rr(-9, -d - 6, 18, 12, 3); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  function drawFx() {
    for (const p of G.parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center';
    for (const t of G.texts) {
      ctx.globalAlpha = clamp(t.life, 0, 1); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,12,8,0.85)'; ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawProgressBar(th) {
    const x0 = 24, y0 = 76, w = 330, h = 10;
    const pct = clamp(G.dist / G.cfg.length, 0, 1);
    ctx.save();
    ctx.fillStyle = 'rgba(20,12,8,0.78)'; rr(x0 - 8, y0 - 18, w + 16, 38, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(224,165,38,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#d9c392'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('SCROLL PROGRESS', x0, y0 - 5);
    ctx.textAlign = 'right'; ctx.fillStyle = '#f6e7c3';
    ctx.fillText(Math.round(pct * 100) + '%', x0 + w, y0 - 5);
    ctx.fillStyle = 'rgba(243,227,192,0.18)'; rr(x0, y0, w, h, 5); ctx.fill();
    if (pct > 0) {
      ctx.fillStyle = G.sync === 'in' ? '#4fd68a' : '#e0a526';
      rr(x0, y0, Math.max(8, w * pct), h, 5); ctx.fill();
    }
    // Gate markers
    ctx.fillStyle = 'rgba(243,227,192,0.55)';
    for (let i = 1; i < G.lvl.segs.length; i++) {
      const gx = x0 + clamp(G.lvl.segs[i].x / G.cfg.length, 0, 1) * w;
      if (gx < x0 + w - 2) ctx.fillRect(gx - 1, y0 - 1, 2, h + 2);
    }
    ctx.restore();
  }

  function drawStreakBadge() {
    const x0 = 606, y0 = 76, w = 330;
    ctx.save();
    ctx.fillStyle = 'rgba(20,12,8,0.78)'; rr(x0 - 8, y0 - 18, w + 16, 38, 10); ctx.fill();
    ctx.strokeStyle = G.mult > 1 ? 'rgba(79,214,138,0.75)' : 'rgba(224,165,38,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#d9c392'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('RHYTHM STREAK', x0, y0 - 5);
    ctx.fillStyle = G.sync === 'in' ? '#4fd68a' : '#f6e7c3';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(G.syncTime.toFixed(1) + 's', x0, y0 + 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = G.mult > 1 ? '#f0c04a' : '#d9c392';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText(G.mult.toFixed(1) + 'x SCORE', x0 + w, y0 + 10);
    ctx.restore();
  }

  function drawDial() {
    const cx = 480, cy = 100, r = 66, p = G.pressure / 100, danger = p > 0.85;
    ctx.save(); ctx.translate(cx + (!REDUCED_MOTION && danger ? Math.sin(G.anim * 60) * 1.5 : 0), cy);
    ctx.fillStyle = 'rgba(20,12,8,0.82)'; ctx.beginPath(); ctx.arc(0, 0, r + 12, Math.PI, Math.PI * 2); ctx.lineTo(r + 12, 18); ctx.lineTo(-r - 12, 18); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = danger && Math.floor(G.anim * 6) % 2 ? '#ff5a40' : 'rgba(224,165,38,0.7)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.lineWidth = 11; ctx.lineCap = 'butt';
    [[0, 0.6, '#4fd68a'], [0.6, 0.85, '#f2c14e'], [0.85, 1, '#e5442c']].forEach(z => {
      ctx.strokeStyle = z[2]; ctx.beginPath(); ctx.arc(0, 0, r - 6, Math.PI + z[0] * Math.PI, Math.PI + z[1] * Math.PI); ctx.stroke();
    });
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2;
    for (let k = 0; k <= 10; k++) { const a = Math.PI + k / 10 * Math.PI; ctx.beginPath(); ctx.moveTo(Math.cos(a) * (r - 14), Math.sin(a) * (r - 14)); ctx.lineTo(Math.cos(a) * (r - 20), Math.sin(a) * (r - 20)); ctx.stroke(); }
    const a = Math.PI + p * Math.PI;
    ctx.strokeStyle = '#f3e3c0'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * (r - 16), Math.sin(a) * (r - 16)); ctx.stroke();
    ctx.fillStyle = '#e0a526'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d9c392'; ctx.font = '9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('PRESSURE', 0, -26);
    ctx.fillStyle = '#f6e7c3'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillText(Math.round(G.pressure) + '%', 0, 15);
    ctx.fillStyle = '#ff7058'; ctx.font = 'bold 8px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText('REDLINE', r + 8, 14);
    ctx.restore();
  }

  function drawRail() {
    const cfg = G.cfg, segs = G.lvl.segs, seg = segs[G.segIdx], n = cfg.lanes;
    ctx.fillStyle = 'rgba(20,12,8,0.8)'; rr(10, 446, W - 20, 88, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(224,165,38,0.5)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(243,227,192,0.35)'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(RX0, 488); ctx.lineTo(RX1, 488); ctx.stroke();
    ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'center';
    for (let b = BPM_MIN; b <= BPM_MAX; b += 20) {
      const x = bpmToX(b); ctx.strokeStyle = 'rgba(243,227,192,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, 481); ctx.lineTo(x, 495); ctx.stroke();
      ctx.fillStyle = 'rgba(243,227,192,0.7)'; ctx.fillText(b, x, 512);
    }
    // Target band for the current lane
    const bw = cfg.tol / (BPM_MAX - BPM_MIN) * (RX1 - RX0), cx = bpmToX(seg.t[G.lane]);
    ctx.globalAlpha = 0.42 + G.beatPulse * 0.18; ctx.fillStyle = LANE_COLORS[G.lane]; ctx.fillRect(cx - bw, 476, bw * 2, 24); ctx.globalAlpha = 1;
    ctx.strokeStyle = LANE_COLORS[G.lane]; ctx.lineWidth = 2 + G.beatPulse * 1.5; ctx.strokeRect(cx - bw, 476, bw * 2, 24);
    // Lane badges (every lane's target; current lane drawn last and larger)
    const order = []; for (let l = 0; l < n; l++) if (l !== G.lane) order.push(l); order.push(G.lane);
    for (const l of order) {
      const x = bpmToX(seg.t[l]), cur = l === G.lane, rad = cur ? 10 : 8;
      ctx.globalAlpha = cur ? 1 : 0.65; ctx.fillStyle = LANE_COLORS[l]; ctx.beginPath(); ctx.arc(x, 462, rad, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(l + 1, x, 466);
    }
    // Next platform's target (dashed ring)
    const nx = segs[G.segIdx + 1];
    if (nx) {
      ctx.strokeStyle = LANE_COLORS[G.lane]; ctx.lineWidth = 2; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(bpmToX(nx.t[G.lane]), 488, 14, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    // Handle
    const hx = bpmToX(G.bpm), col = G.perfect ? '#ffd36a' : (G.sync === 'in' ? '#4fd68a' : (G.sync === 'close' ? '#f2c14e' : '#e5442c'));
    ctx.fillStyle = col; ctx.strokeStyle = '#17110d'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(hx, 488, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#17110d'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(Math.round(G.bpm), hx, 492);
    // Status (left) and target (right)
    ctx.textAlign = 'left'; ctx.fillStyle = col; ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(G.perfect ? 'PERFECT' : (G.sync === 'in' ? 'IN SYNC' : (G.sync === 'close' ? 'CLOSE' : 'OFF BEAT')), 26, 478);
    ctx.fillStyle = '#d9c392'; ctx.font = '12px system-ui, sans-serif'; ctx.fillText('off by ' + Math.round(G.err) + ' BPM', 26, 497);
    ctx.fillText('Lane ' + (G.lane + 1) + ' of ' + n, 26, 515);
    ctx.textAlign = 'right'; ctx.fillStyle = '#d9c392'; ctx.font = '11px system-ui, sans-serif'; ctx.fillText('TARGET', W - 26, 470);
    ctx.fillStyle = LANE_COLORS[G.lane]; ctx.font = 'bold 30px system-ui, sans-serif'; ctx.fillText(seg.t[G.lane], W - 26, 502);
    ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(243,227,192,0.5)'; ctx.font = '10px system-ui, sans-serif';
    ctx.fillText('◀ ▶ / A D slide weight   ·   ▲ ▼ / W S lane   ·   Shift fine   ·   Esc pause   ·   R retry', W / 2, 529);
  }

  function drawPressureVignette() {
    if (G.pressure < 75 || G.state !== 'playing') return;
    const t = clamp((G.pressure - 75) / 25, 0, 1);
    const pulse = (G.pressure >= 85 && !REDUCED_MOTION) ? (0.75 + 0.25 * Math.sin(G.anim * 8)) : 1;
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.65);
    g.addColorStop(0, 'rgba(229,68,44,0)');
    g.addColorStop(1, 'rgba(229,68,44,' + (0.34 * t * pulse).toFixed(3) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  function drawOverlays(th) {
    const cfg = G.cfg, segs = G.lvl.segs;
    if (G.state === 'playing') {
      // Upcoming tempo-shift warning
      const nx = segs[G.segIdx + 1];
      if (nx && G.cd <= 0) {
        const tt = (nx.x - G.dist) / Math.max(150, G.speed);
        if (tt < 2.5 && (REDUCED_MOTION || Math.floor(G.anim * 4) % 2 === 0)) pill('Tempo shift in ' + tt.toFixed(1) + 's → ' + nx.t[G.lane], W - 16, 140, { align: 'right', color: '#ffd37a' });
      }
      if (G.shiftFlash > 0) {
        ctx.globalAlpha = clamp(G.shiftFlash * 1.5, 0, 1); ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(20,12,8,0.8)'; ctx.strokeText('TEMPO SHIFT!', W / 2, 190);
        ctx.fillStyle = '#ffd37a'; ctx.fillText('TEMPO SHIFT!', W / 2, 190); ctx.globalAlpha = 1;
      }
      const h = (cfg.hints || []).find(x => G.dist >= x.a && G.dist < x.b);
      if (h) pill(h.t, W / 2, 422, { font: '600 14px system-ui, sans-serif' });
      if (G.cd > 0) {
        ctx.fillStyle = 'rgba(10,6,4,0.35)'; ctx.fillRect(0, TRACK_TOP, W, TRACK_BOT - TRACK_TOP);
        const f = G.cd % 1, sc = 1 + (1 - f) * 0.25;
        ctx.textAlign = 'center'; ctx.fillStyle = '#f6e7c3'; ctx.font = 'bold 22px system-ui, sans-serif';
        ctx.fillText('LEVEL ' + (G.level + 1) + ' — ' + cfg.name, W / 2, 190);
        ctx.font = '15px system-ui, sans-serif'; ctx.fillStyle = '#ffd37a'; ctx.fillText('Slide the weight into the gold band before the start!', W / 2, 216);
        ctx.save(); ctx.translate(W / 2, 305); ctx.scale(sc, sc); ctx.fillStyle = '#f6e7c3'; ctx.strokeStyle = 'rgba(20,12,8,0.8)'; ctx.lineWidth = 6;
        ctx.font = 'bold 100px system-ui, sans-serif'; ctx.strokeText(Math.ceil(G.cd), 0, 0); ctx.fillText(Math.ceil(G.cd), 0, 0); ctx.restore();
      } else if (G.goFlash > 0) {
        ctx.globalAlpha = clamp(G.goFlash * 2, 0, 1); ctx.textAlign = 'center'; ctx.font = 'bold 90px system-ui, sans-serif';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(20,12,8,0.8)'; ctx.strokeText('GO!', W / 2, 300); ctx.fillStyle = '#4fd68a'; ctx.fillText('GO!', W / 2, 300); ctx.globalAlpha = 1;
      }
    }
  }

  function draw() {
    if (G.state === 'story') { drawStory(); return; }
    const menu = G.state === 'menu' || G.state === 'brief', idx = G.state === 'menu' ? 0 : G.level, th = THEMES[idx];
    ctx.textBaseline = 'alphabetic';
    ctx.save();
    if (G.shake > 0 && !menu && !REDUCED_MOTION) ctx.translate((Math.random() - 0.5) * 10 * G.shake, (Math.random() - 0.5) * 10 * G.shake);
    drawBackground(th, idx, menu ? G.anim * 60 : G.dist);
    if (!menu) {
      drawTrack(th);
      drawInkTrail(th);
      for (const it of G.lvl.items) drawItem(it, th);
      for (const b of G.lvl.blots) drawBlot(b, th);
      drawRig(th);
      drawFx();
    }
    ctx.restore();
    if (!menu) { drawPressureVignette(); drawProgressBar(th); drawStreakBadge(); drawDial(); drawRail(); drawOverlays(th); }
  }

  /* ---------- Main loop (exactly one rAF chain for the page's lifetime) ---------- */
  let last = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (ts - last) / 1000 || 0);
    last = ts;
    update(dt);
    updateHUD();
    draw();
  }

  /* ---------- Boot ---------- */
  try { ['32px "Yuji Boku"', '20px "Zen Maru Gothic"'].forEach(f => document.fonts.load(f, 'スッAa')); } catch (e) { /* ignore */ }
  setState('menu'); renderChapters();
  requestAnimationFrame(frame);
})();
