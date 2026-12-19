'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('script.js', 'utf8');

// 1. Verify all getElementById references in script.js exist in index.html
const ids = new Set();
const idRe = /\$\('([^']+)'\)|getElementById\('([^']+)'\)/g;
for (let m; (m = idRe.exec(js));) ids.add(m[1] || m[2]);
for (const id of ids) {
  assert(html.includes(`id="${id}"`), `Missing DOM id in index.html: #${id}`);
}

// 2. Run script.js in a minimal DOM/Canvas sandbox to verify boot and frame loop
function makeCtx() {
  const grad = { addColorStop() {} };
  return new Proxy({}, {
    get(_, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => grad;
      if (prop === 'measureText') return s => ({ width: String(s).length * 8 });
      if (prop === 'canvas') return { width: 960, height: 540 };
      return () => {};
    },
    set() { return true; }
  });
}

function makeEl(id) {
  return {
    id,
    textContent: '',
    innerHTML: '',
    hidden: false,
    title: '',
    dataset: {},
    style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {},
    addEventListener() {},
    getContext: () => makeCtx(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 }),
    focus() {},
    blur() {},
    querySelector: () => makeEl('child')
  };
}

const elements = {};
const rafQueue = [];
const winListeners = {};
const docListeners = {};
const sandbox = {
  Math, Number, String, Array, Object, Set, Map, JSON, parseInt, parseFloat, Float64Array,
  setTimeout: () => 0,
  clearTimeout() {},
  requestAnimationFrame: cb => { rafQueue.push(cb); return rafQueue.length; },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  AudioContext: null,
  webkitAudioContext: null,
  window: null,
  document: {
    body: { dataset: {} },
    activeElement: null,
    hidden: false,
    fonts: { load() {} },
    getElementById: id => (elements[id] ||= makeEl(id)),
    createElement: tag => makeEl(tag),
    querySelectorAll: () => [],
    querySelector: () => makeEl('q'),
    addEventListener(ev, fn) { (docListeners[ev] ||= []).push(fn); }
  }
};
sandbox.window = {
  addEventListener(ev, fn) { (winListeners[ev] ||= []).push(fn); },
  matchMedia: () => ({ matches: false })
};
sandbox.globalThis = sandbox;

vm.runInNewContext(js, sandbox, { filename: 'script.js' });
assert(rafQueue.length === 1, 'Expected exactly one rAF callback registered at boot');

function stepFrames(n, startMs = 0) {
  for (let i = 0; i < n; i++) {
    const cb = rafQueue.shift();
    cb(startMs + (i + 1) * 16.67);
  }
  return startMs + n * 16.67;
}

let t = stepFrames(10, 0);
assert(rafQueue.length === 1, 'rAF loop should reschedule itself');
assert.strictEqual(sandbox.document.body.dataset.state, 'menu');

// Simulate Enter to start story, 'S' to skip story to briefing, Enter to start Level 1
const keydown = (code, shiftKey = false) =>
  (winListeners.keydown || []).forEach(fn => fn({ code, shiftKey, repeat: false, preventDefault() {} }));
const keyup = code =>
  (winListeners.keyup || []).forEach(fn => fn({ code }));

keydown('Enter');
assert.strictEqual(sandbox.document.body.dataset.state, 'story');
t = stepFrames(5, t);
keydown('KeyS');
assert.strictEqual(sandbox.document.body.dataset.state, 'brief');
keydown('Enter');
assert.strictEqual(sandbox.document.body.dataset.state, 'playing');

// Simulate 250 frames (~4.1s): 3s countdown + 1.1s active gameplay with input
keydown('ArrowRight');
t = stepFrames(200, t);
keyup('ArrowRight');
keydown('ArrowDown');
t = stepFrames(50, t);
keyup('ArrowDown');

assert.strictEqual(sandbox.document.body.dataset.state, 'playing');
assert(Number(elements.hudTime.textContent) < 65, 'Timer should advance after countdown');

// Pause and resume
keydown('Escape');
assert.strictEqual(sandbox.document.body.dataset.state, 'paused');
keydown('Escape');
assert.strictEqual(sandbox.document.body.dataset.state, 'playing');

console.log(`PASS: Verified ${ids.size} DOM IDs, boot loop, story/briefing transitions, gameplay simulation, and pause/resume.`);
