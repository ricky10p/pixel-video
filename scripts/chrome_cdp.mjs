/**
 * Shared headless-Chromium helpers for smoke_qa.mjs and render_master.mjs (v6.0).
 *   - parseArgs():      tiny `--key value` / `--flag` parser
 *   - findChrome():     CHROME_BIN -> any installed Playwright Chromium -> system Chrome/Chromium
 *   - openScenePage():  opens scene.html over CDP. Scene exceptions are never swallowed:
 *                       evaluate() rejects on them, and a scene without renderFrame fails to open.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function parseArgs(argv) {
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

const PLAYWRIGHT_BINARIES = [
  'chrome-headless-shell-linux64/chrome-headless-shell',
  'chrome-headless-shell-linux-arm64/chrome-headless-shell',
  'chrome-headless-shell-mac-arm64/chrome-headless-shell',
  'chrome-headless-shell-mac-x64/chrome-headless-shell',
  'chrome-headless-shell-win64/chrome-headless-shell.exe',
  'chrome-linux/headless_shell',
  'chrome-linux64/chrome',
  'chrome-linux/chrome',
  'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
  'chrome-win64/chrome.exe',
  'chrome-win/chrome.exe'
];

/** Newest Playwright Chromium in `root`, preferring the headless shell. */
function findPlaywrightChromium(root) {
  let entries;
  try { entries = fs.readdirSync(root); } catch { return null; }
  const builds = entries
    .map(name => ({ name, m: /^chromium(_headless_shell)?-(\d+)$/.exec(name) }))
    .filter(b => b.m)
    .sort((a, b) => Boolean(b.m[1]) - Boolean(a.m[1]) || Number(b.m[2]) - Number(a.m[2]));
  for (const { name } of builds) {
    for (const rel of PLAYWRIGHT_BINARIES) {
      const p = path.join(root, name, rel);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

export function findChrome(env = process.env) {
  if (env.CHROME_BIN) {
    if (fs.existsSync(env.CHROME_BIN)) return env.CHROME_BIN;
    throw new Error(`CHROME_BIN points to a missing file: ${env.CHROME_BIN}`);
  }
  const home = os.homedir();
  const roots = [
    env.PLAYWRIGHT_BROWSERS_PATH,
    '/opt/ms-playwright',
    path.join(home, '.cache/ms-playwright'),
    path.join(home, 'Library/Caches/ms-playwright'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'ms-playwright')
  ].filter(Boolean);
  for (const root of roots) {
    const p = findPlaywrightChromium(root);
    if (p) return p;
  }
  const system = [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ...[env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]
      .filter(Boolean).map(d => path.join(d, 'Google/Chrome/Application/chrome.exe'))
  ];
  for (const p of system) if (fs.existsSync(p)) return p;
  throw new Error('No Chromium binary found. Set CHROME_BIN, or run: npx playwright install chromium');
}

// Browsers still open when the process ends abruptly (e.g. Ctrl+C) are killed here.
const openPages = new Set();
process.on('exit', () => { for (const { proc, removeProfile } of openPages) { proc.kill('SIGKILL'); removeProfile(); } });
export async function closeAllPages() {
  await Promise.all([...openPages].map(entry => entry.close()));
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(1));

function describeException(details) {
  return details.exception?.description || details.text || 'unknown scene error';
}

export async function openScenePage(sceneUrl, port) {
  const bin = findChrome();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nullholt-chrome-'));
  const proc = spawn(bin, [
    ...(bin.includes('headless-shell') || bin.includes('headless_shell') ? [] : ['--headless=new']),
    '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--disable-gpu', '--disable-extensions', '--hide-scrollbars', '--no-first-run',
    '--window-size=1080,1920', '--force-device-scale-factor=1',
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`, sceneUrl
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let stderrBuf = '';
  proc.stderr.on('data', d => { stderrBuf = (stderrBuf + d).slice(-2000); });
  proc.on('error', err => { stderrBuf += err.message; });

  let ws = null;
  const exited = new Promise(resolve => { proc.once('exit', resolve); proc.once('error', resolve); });
  const removeProfile = () => {
    try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } catch {}
  };
  const entry = { proc, removeProfile };
  openPages.add(entry);
  const close = async () => {
    try { ws?.close(); } catch {}
    proc.kill('SIGTERM'); // lets Chromium stop its child processes before the profile is removed
    const force = setTimeout(() => proc.kill('SIGKILL'), 3000);
    await exited;
    clearTimeout(force);
    // Chromium's helpers can outlive it briefly and write the profile back, so check again
    for (let i = 0; i < 10; i++) {
      removeProfile();
      await new Promise(r => setTimeout(r, 100));
      if (!fs.existsSync(profileDir)) break;
    }
    openPages.delete(entry);
  };
  entry.close = close;

  try {
    let wsUrl = null;
    for (let attempt = 0; attempt < 80 && proc.exitCode === null; attempt++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json`);
        const targets = await res.json();
        const page = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch {}
      await new Promise(r => setTimeout(r, 150));
    }
    if (!wsUrl) throw new Error(`Chromium did not start on port ${port}: ${stderrBuf.slice(-400)}`);

    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error(`CDP connection failed on port ${port}`)), { once: true });
    });

    let nextId = 1;
    const pending = new Map();
    const uncaught = []; // exceptions thrown outside evaluate(): scene load, timers, promises
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.exceptionThrown') {
        uncaught.push(describeException(msg.params.exceptionDetails));
      } else if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
    ws.addEventListener('close', () => {
      for (const { reject } of pending.values()) reject(new Error('Chromium closed unexpectedly'));
      pending.clear();
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    /** Evaluates `expression` and returns its JSON value; rejects if the scene threw. */
    const evaluate = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (r.exceptionDetails) throw new Error(describeException(r.exceptionDetails));
      if (uncaught.length) throw new Error(uncaught.splice(0).join('\n'));
      return r.result.value;
    };

    await send('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false });
    await send('Page.enable');
    await send('Runtime.enable');
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      ready = await evaluate('typeof window.renderFrame === "function" && document.readyState === "complete"');
      if (!ready) await new Promise(r => setTimeout(r, 100));
    }
    if (!ready) throw new Error('scene.html never defined window.renderFrame(f)');

    return {
      evaluate,
      /** Draws frame f, then returns its lossless PNG. */
      async captureFrame(f) {
        await evaluate(`void window.renderFrame(${f})`);
        const shot = await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
        return Buffer.from(shot.data, 'base64');
      },
      close
    };
  } catch (err) {
    await close();
    throw err;
  }
}
