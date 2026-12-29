#!/usr/bin/env node
/**
 * Nullholt Universal Visual QA & Automated HUD/Contrast/Corner Lint (v6.0)
 *
 * Usage:
 *   node smoke_qa.mjs --scene ./render/scene.html --qa-dir ./qa
 *   node smoke_qa.mjs --scene ./render/scene.html --qa-dir ./qa --keys 0.4,1.2,3.6 --strips 6.0,9.0
 *
 * Automatically reads `window.QA_KEY_TIMES`, `window.QA_STRIP_TIMES`, `window.FPS`,
 * and `window.TOTAL_FRAMES` if defined in scene.html (or evenly samples across duration).
 * Runs 3 automated checks:
 *   1) Corner Leak Lint (0 pure-black corners)
 *   2) HUD Overlap & Viewport Clip Lint (0 overlapping/clipped boxes from window.getHudAudit())
 *   3) Background Luminance Contrast Lint (warns if unboxed white text sits over bright pixels > 155 luma)
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--')) {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) args[k.slice(2)] = true;
      else { args[k.slice(2)] = next; i++; }
    }
  }
  return args;
}

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    '/opt/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
    '/opt/ms-playwright/chromium-1255/chrome-linux64/chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) if (fs.existsSync(p)) return p;
  throw new Error('No Chromium binary found. Set CHROME_BIN or install Chromium.');
}

async function launchCDP(sceneUrl, port) {
  const bin = findChrome();
  const isHeadlessShell = bin.includes('headless-shell');
  const proc = spawn(bin, [
    ...(isHeadlessShell ? [] : ['--headless=new']),
    '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--disable-gpu', '--disable-extensions', '--hide-scrollbars',
    '--window-size=1080,1920', '--force-device-scale-factor=1',
    `--remote-debugging-port=${port}`, sceneUrl
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let stderrBuf = '';
  proc.stderr.on('data', d => { stderrBuf += d.toString(); });

  let wsUrl = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      const targets = await res.json();
      const page = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  if (!wsUrl) { proc.kill('SIGKILL'); throw new Error(`CDP failed: ${stderrBuf.slice(-400)}`); }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  await send('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  for (let i = 0; i < 40; i++) {
    const r = await send('Runtime.evaluate', { expression: 'typeof window.renderFrame' });
    if (r?.result?.value === 'function') break;
    await new Promise(r => setTimeout(r, 100));
  }

  return {
    async evalJSON(expr) {
      const r = await send('Runtime.evaluate', { expression: `JSON.stringify(${expr})`, returnByValue: true });
      return JSON.parse(r?.result?.value || 'null');
    },
    async captureAndAudit(f, outPath) {
      await send('Runtime.evaluate', { expression: `window.renderFrame(${f})` });
      const auditRes = await send('Runtime.evaluate', {
        expression: 'JSON.stringify(window.getHudAudit ? window.getHudAudit() : [])',
        returnByValue: true
      });
      const shot = await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
      fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
      return JSON.parse(auditRes?.result?.value || '[]');
    },
    close() { try { ws.close(); } catch {} try { proc.kill('SIGKILL'); } catch {} }
  };
}

function boxesOverlap(a, b) {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
}

async function main() {
  const args = parseArgs(process.argv);
  const scenePath = path.resolve(args.scene || 'render/scene.html');
  const qaDir = path.resolve(args['qa-dir'] || 'qa');
  const tmpDir = path.join(qaDir, 'tmp_frames');
  const port = Number(args.port || 9240);
  fs.mkdirSync(tmpDir, { recursive: true });

  const cdp = await launchCDP(pathToFileURL(scenePath).href, port);
  let hudViolations = 0;

  try {
    const metaInfo = await cdp.evalJSON('({ fps: window.FPS || 60, total: window.TOTAL_FRAMES || 1920, keys: window.QA_KEY_TIMES || null, strips: window.QA_STRIP_TIMES || null })');
    const FPS = metaInfo.fps;
    const dur = metaInfo.total / FPS;

    const keyTimes = args.keys
      ? args.keys.split(',').map(Number)
      : (metaInfo.keys || Array.from({ length: 20 }, (_, i) => Number(((i + 0.35) * dur / 20).toFixed(2))));
    const stripTimes = args.strips
      ? args.strips.split(',').map(Number)
      : (metaInfo.strips || Array.from({ length: 14 }, (_, i) => Number((dur * 0.18 + i * (dur * 0.78 / 13)).toFixed(2))));

    console.log(`Capturing ${keyTimes.length} keyframe QA panels + automated HUD/Contrast/Corner lint...`);
    const keyFiles = [];
    for (let i = 0; i < keyTimes.length; i++) {
      const f = Math.min(metaInfo.total - 1, Math.max(0, Math.round(keyTimes[i] * FPS)));
      const p = path.join(tmpDir, `key_${String(i).padStart(2, '0')}.png`);
      const boxes = await cdp.captureAndAudit(f, p);
      for (let a = 0; a < boxes.length; a++) {
        const ba = boxes[a];
        if (ba.x < 0 || ba.y < 0 || ba.x + ba.w > 270 || ba.y + ba.h > 480) {
          console.warn(`  [HUD CLIP] t=${keyTimes[i].toFixed(2)}s ${ba.name}`, ba);
          hudViolations++;
        }
        for (let b = a + 1; b < boxes.length; b++) {
          if (boxesOverlap(ba, boxes[b])) {
            console.warn(`  [HUD OVERLAP] t=${keyTimes[i].toFixed(2)}s ${ba.name} <-> ${boxes[b].name}`);
            hudViolations++;
          }
        }
      }
      keyFiles.push({ path: p, label: `t=${keyTimes[i].toFixed(2)}s (f=${f})`, boxes });
    }

    console.log(`Capturing ${stripTimes.length} dense sequence strips...`);
    const stripFiles = [];
    for (let i = 0; i < stripTimes.length; i++) {
      const f = Math.min(metaInfo.total - 1, Math.max(0, Math.round(stripTimes[i] * FPS)));
      const p = path.join(tmpDir, `strip_${String(i).padStart(2, '0')}.png`);
      await cdp.captureAndAudit(f, p);
      stripFiles.push({ path: p, label: `t=${stripTimes[i].toFixed(2)}s` });
    }

    const metaPath = path.join(tmpDir, 'meta.json');
    const outSheet = path.resolve(args['out-sheet'] || path.join(qaDir, 'verify_sheet.jpg'));
    const outStrips = path.resolve(args['out-strips'] || path.join(qaDir, 'sequence_strips.jpg'));
    fs.writeFileSync(metaPath, JSON.stringify({ keyFiles, stripFiles, outSheet, outStrips }));

    execFileSync('python3', ['-c', `
import json, statistics
from PIL import Image, ImageDraw

with open(${JSON.stringify(metaPath)}) as f:
    meta = json.load(f)

black_leaks = 0
low_contrast = 0

for it in meta['keyFiles']:
    im = Image.open(it['path']).convert('RGB')
    w, h = im.size
    for cx, cy in [(0,0), (w-1,0), (0,h-1), (w-1,h-1)]:
        if im.getpixel((cx, cy)) == (0, 0, 0):
            print('  [CORNER LEAK]', it['label'], (cx, cy))
            black_leaks += 1

    # v6.0 Automated Background Luminance Contrast Lint for floating unboxed HUD labels!
    for box in it.get('boxes', []):
        if box.get('isBoxed'):
            continue
        name = box.get('name', '')
        if name in ('MINIMAP', 'PH_GAUGE', 'GAUGE', 'OUTRO_TITLE') or name.startswith('LAYER_'):
            continue
        # Sample background perimeter along top/bottom edge of floating text box (scale 4x -> 1080x1920)
        x0 = max(0, int(box['x'] * 4))
        x1 = min(w - 1, int((box['x'] + box['w']) * 4))
        y0 = max(0, int((box['y'] - 1) * 4))
        y1 = min(h - 1, int((box['y'] + box['h'] + 1) * 4))
        lumas = []
        for sx in range(x0, x1 + 1, 8):
            for sy in (y0, y1):
                r, g, b = im.getpixel((sx, sy))
                lumas.append(0.2126 * r + 0.7152 * g + 0.0722 * b)
        if lumas:
            med = statistics.median(lumas)
            if med > 155:
                print(f"  [LOW CONTRAST] {it['label']} '{name}' sits over bright bg (median luma={med:.0f}/255)")
                low_contrast += 1

print(f'Automated Corner Leak Check: {black_leaks} black corners found')
print(f'Automated Contrast Check: {low_contrast} low-contrast floating labels found')

def make_sheet(items, cols, cell_w, cell_h, out_path):
    rows = (len(items) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * cell_w, rows * cell_h), (11, 16, 30))
    draw = ImageDraw.Draw(sheet)
    for idx, it in enumerate(items):
        im = Image.open(it['path']).convert('RGB').resize((cell_w, cell_h), Image.NEAREST)
        r, c = divmod(idx, cols)
        sheet.paste(im, (c * cell_w, r * cell_h))
        draw.rectangle([c*cell_w, (r+1)*cell_h - 20, c*cell_w + 152, (r+1)*cell_h], fill=(8,14,24))
        draw.text((c*cell_w + 6, (r+1)*cell_h - 16), it['label'], fill=(255, 240, 120))
    sheet.save(out_path, quality=92)
    print('Saved', out_path, sheet.size)

make_sheet(meta['keyFiles'], 5, 270, 480, meta['outSheet'])
make_sheet(meta['stripFiles'], 7, 216, 384, meta['outStrips'])
`], { stdio: 'inherit' });

    console.log(`Automated HUD Lint: ${hudViolations} overlap/clip violations.`);
  } finally {
    cdp.close();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
