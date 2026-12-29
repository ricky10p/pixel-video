import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findChrome } from '../scripts/chrome_cdp.mjs';
import '../scripts/engine_core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'tests/fixtures/scene.html'), 'utf-8')
  .replace('ENGINE_PATH', pathToFileURL(path.join(ROOT, 'scripts/engine_core.js')).href);
let tmp;
before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-video-test-')); });
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function run(bin, args) {
  const r = spawnSync(bin, args, { encoding: 'utf-8', timeout: 180000 });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
function ffmpeg(...args) {
  const r = run('ffmpeg', ['-y', '-v', 'error', ...args]);
  assert.equal(r.status, 0, r.out);
}
function writeScene(name, edit = s => s) {
  const file = path.join(tmp, `${name}.html`);
  fs.writeFileSync(file, edit(FIXTURE));
  return file;
}
function smokeQa(name, edit) {
  return run(process.execPath, [path.join(ROOT, 'scripts/smoke_qa.mjs'),
    '--scene', writeScene(name, edit), '--qa-dir', path.join(tmp, `qa-${name}`)]);
}
const inject = code => s => s.replace('/* INJECT */', code);

test('smoke QA passes a clean scene', () => {
  const r = smokeQa('clean');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /SMOKE QA PASSED/);
});

const badScenes = {
  'black corner': [inject("g.fillStyle = '#000'; g.fillRect(0, 0, 4, 4);"), /CORNER LEAK/],
  'clipped HUD': [inject("audit.push({ name: 'X', x: -5, y: 300, w: 20, h: 9, isBoxed: true });"), /HUD CLIP/],
  'overlapping HUD': [inject("audit.push({ name: 'X', x: 14, y: 16, w: 20, h: 9, isBoxed: true });"), /HUD OVERLAP/],
  'low contrast': [inject("g.fillStyle = '#fff'; g.fillRect(100, 100, 80, 40); audit.push({ name: 'X', x: 110, y: 110, w: 40, h: 9 });"), /LOW CONTRAST/],
  'exception mid-render': [inject("if (f > 30) throw new Error('boom');"), /SCENE ERROR.*boom/],
  'missing glyph': [inject("C.drawPixelText(g, '漢', 120, 120);"), /no glyph for: 漢/],
  'missing getHudAudit': [s => s.replace('window.getHudAudit = () => audit;', ''), /does not define window.getHudAudit/],
  'load-time exception': [s => s.replace('let audit = [];', "let audit = []; throw new Error('load-boom');"), /load-boom/]
};
for (const [name, [edit, expected]] of Object.entries(badScenes)) {
  test(`smoke QA fails on: ${name}`, () => {
    const r = smokeQa(name.replaceAll(' ', '-'), edit);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, expected);
  });
}

function render(scene, wav, mp4) {
  return run(process.execPath, [path.join(ROOT, 'scripts/render_master.mjs'), '--scene', scene, '--audio', wav,
    '--out', mp4, '--qa-dir', path.join(tmp, 'qa-render'), '--segs', path.join(tmp, 'segs'),
    '--workers', '2', '--preset', 'veryfast', '--audit']);
}
function sine(name, volume, seconds) {
  const wav = path.join(tmp, name);
  ffmpeg('-f', 'lavfi', '-i', `sine=440:r=48000:d=${seconds}`, '-af', `volume=${volume}`, '-ac', '2', wav);
  return wav;
}

test('render --audit passes a valid video and fails one that is too quiet', () => {
  const scene = writeScene('render');
  const mp4 = path.join(tmp, 'ok.mp4');
  const ok = render(scene, sine('ok.wav', '7.8dB', 1), mp4);
  assert.equal(ok.status, 0, ok.out);
  assert.match(ok.out, /STAGE 5 AUDIT PASSED/);

  // Encoded colors must match the canvas: #203040 background, #e0a040 box (frame 0, x 80-240, y 880-1040)
  for (const [x, y, expected] of [[600, 1500, [0x20, 0x30, 0x40]], [160, 960, [0xe0, 0xa0, 0x40]]]) {
    const rgb = path.join(tmp, 'pixel.rgb');
    ffmpeg('-i', mp4, '-frames:v', '1', '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', rgb);
    const actual = [...fs.readFileSync(rgb)];
    assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) <= 4), `color ${actual} at ${x},${y}, expected ${expected}`);
  }

  // Same picture, quieter sound: exactly the loudness gate must fail.
  const quiet = path.join(tmp, 'quiet.mp4');
  ffmpeg('-i', mp4, '-c:v', 'copy', '-af', 'volume=-6dB', '-c:a', 'aac', quiet);
  const bad = run(process.execPath, [path.join(ROOT, 'scripts/render_master.mjs'), '--audit-only',
    '--out', quiet, '--qa-dir', path.join(tmp, 'qa-quiet')]);
  assert.equal(bad.status, 1, bad.out);
  assert.match(bad.out, /\[FAIL\] integrated loudness/);
  assert.match(bad.out, /AUDIT FAILED: 1 gate/);
});

test('render --audit fails when short audio truncates the video', () => {
  const r = render(writeScene('short'), sine('short.wav', '7.8dB', 0.5), path.join(tmp, 'short.mp4'));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /\[FAIL\] video duration/);
});

test('render stops when the scene throws', () => {
  const r = render(writeScene('throws', inject("if (f === 40) throw new Error('boom');")),
    sine('throws.wav', '7.8dB', 1), path.join(tmp, 'throws.mp4'));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /failed at frame 40: Error: boom/);
  assert.equal(fs.existsSync(path.join(tmp, 'throws.mp4')), false);
});

test('findChrome picks the newest Playwright headless shell and rejects a bad CHROME_BIN', () => {
  const root = path.join(tmp, 'browsers');
  for (const v of ['chromium_headless_shell-999', 'chromium_headless_shell-1300', 'chromium-1400']) {
    for (const rel of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux64/chrome']) {
      fs.mkdirSync(path.dirname(path.join(root, v, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, v, rel), '');
    }
  }
  assert.match(findChrome({ PLAYWRIGHT_BROWSERS_PATH: root }), /chromium_headless_shell-1300/);
  assert.throws(() => findChrome({ CHROME_BIN: '/nope' }), /CHROME_BIN points to a missing file/);
});

test('pixel font glyphs are 5x7 and cover HUD punctuation, chemistry and arrows', () => {
  const { FONT5X7 } = globalThis.NullholtCore;
  for (const [ch, rows] of Object.entries(FONT5X7)) {
    assert.ok(rows.length === 7 && rows.every(r => /^[01]{5}$/.test(r)), `bad glyph ${ch}`);
  }
  const text = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:;!?()+-/%°~&\'"=<>#*×↑↓←→µ₀₁₂₃₄₅₆₇₈₉²³⁺⁻';
  for (const ch of text.toUpperCase()) assert.ok(FONT5X7[ch], `no glyph for ${ch}`);
});
