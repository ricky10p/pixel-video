#!/usr/bin/env node
/**
 * Nullholt Universal Adaptive-Worker Lossless Chrome CDP -> flags=neighbor BT.709 Master Renderer (v6.0)
 *
 * Features:
 *   - Auto-detects TOTAL_FRAMES and FPS from window.TOTAL_FRAMES / window.FPS in scene.html
 *   - Adaptive Chromium worker pool (scales cleanly to host CPU count, override with --workers N)
 *   - Uses `optimizeForSpeed: true` on lossless PNG CDP capture for faster throughput with identical pixels
 *   - Concatenates lossless crf 0 yuv444p segments with `scale=1080:1920:flags=neighbor` -> BT.709 H.264 High@L4.2
 *   - Optional `--audit` runs full Stage 5 decode check, ffprobe stream/color check, post-AAC ebur128=peak=true,
 *     and extracts 3 encoded spot PNGs (`qa/spot_1..3.png`) automatically!
 *
 * Usage:
 *   node render_master.mjs --scene ./render/scene.html --audio ./audio/master_final.wav --out ./output/final.mp4 --audit
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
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

async function openWorkerPage(bin, sceneUrl, port) {
  const isHeadlessShell = bin.includes('headless-shell');
  const proc = spawn(bin, [
    ...(isHeadlessShell ? [] : ['--headless=new']),
    '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--disable-gpu', '--disable-extensions', '--hide-scrollbars',
    '--window-size=1080,1920', '--force-device-scale-factor=1',
    `--remote-debugging-port=${port}`, sceneUrl
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let wsUrl = null;
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      const targets = await res.json();
      const page = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  if (!wsUrl) { proc.kill('SIGKILL'); throw new Error(`CDP timeout on port ${port}`); }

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
  return { proc, ws, send };
}

async function runWorker(bin, sceneUrl, segsDir, workerIdx, startF, endF, fps, basePort) {
  const port = basePort + workerIdx;
  const segPath = path.join(segsDir, `seg_${workerIdx}.mkv`);
  console.log(`Launching Worker ${workerIdx}: frames [${startF} .. ${endF}]`);
  const { proc, ws, send } = await openWorkerPage(bin, sceneUrl, port);

  const ff = spawn('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'image2pipe', '-vcodec', 'png', '-r', String(fps), '-i', '-',
    '-c:v', 'libx264', '-crf', '0', '-preset', 'ultrafast', '-pix_fmt', 'yuv444p',
    segPath
  ], { stdio: ['pipe', 'ignore', 'inherit'] });

  const ffDone = new Promise((resolve, reject) => {
    ff.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg seg_${workerIdx} exit ${code}`)));
  });

  const t0 = Date.now();
  const count = endF - startF + 1;
  try {
    for (let f = startF; f <= endF; f++) {
      await send('Runtime.evaluate', { expression: `window.renderFrame(${f})` });
      const shot = await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
      const buf = Buffer.from(shot.data, 'base64');
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
      const done = f - startF + 1;
      if (done % 80 === 0 || done === count) {
        console.log(`[Worker ${workerIdx}] ${done}/${count} frames (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      }
    }
    ff.stdin.end();
    await ffDone;
  } finally {
    try { ws.close(); } catch {}
    try { proc.kill('SIGKILL'); } catch {}
  }
  return segPath;
}

function runStage5Audit(outMp4, qaDir, duration) {
  console.log('\n=== STAGE 5 HARD FINAL AUDIT ===');
  execFileSync('ffmpeg', ['-v', 'error', '-i', outMp4, '-f', 'null', '-'], { stdio: 'inherit' });
  console.log('1) Decode Integrity: OK (0 errors)');

  console.log('2) Stream & BT.709 Color Audit:');
  execFileSync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration,size,bit_rate',
    '-show_entries', 'stream=codec_name,profile,level,width,height,r_frame_rate,avg_frame_rate,pix_fmt,color_space,color_primaries,color_transfer,color_range,sample_aspect_ratio,sample_rate,channels',
    '-of', 'default=noprint_wrappers=1',
    outMp4
  ], { stdio: 'inherit' });

  console.log('3) Post-AAC EBU R128 Loudness & True Peak:');
  const out = execFileSync('ffmpeg', [
    '-hide_banner', '-nostats', '-i', outMp4,
    '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'
  ], { encoding: 'utf-8', stdio: ['ignore', 'ignore', 'pipe'] });
  const lines = out.trim().split('\n').slice(-12);
  for (const ln of lines) console.log(' ', ln);

  fs.mkdirSync(qaDir, { recursive: true });
  const spotTimes = [duration * 0.14, duration * 0.56, duration * 0.82];
  spotTimes.forEach((st, idx) => {
    const dest = path.join(qaDir, `spot_${idx + 1}.png`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', st.toFixed(2), '-i', outMp4, '-vframes', '1', dest], { stdio: 'inherit' });
  });
  console.log(`4) Extracted 3 encoded spot PNGs in ${qaDir}/spot_1..3.png for visual view_file verification.`);
}

async function main() {
  const args = parseArgs(process.argv);
  const scenePath = path.resolve(args.scene || 'render/scene.html');
  const audioWav = path.resolve(args.audio || 'audio/master_final.wav');
  const outMp4 = path.resolve(args.out || 'output/final_pixel_1080p60.mp4');
  const segsDir = path.resolve(args.segs || path.join(path.dirname(scenePath), 'segs'));
  const qaDir = path.resolve(args['qa-dir'] || path.join(path.dirname(outMp4), '..', 'qa'));
  const preset = args.preset || 'medium';
  const basePort = Number(args.port || 9360);
  const bin = findChrome();

  fs.mkdirSync(segsDir, { recursive: true });
  fs.mkdirSync(path.dirname(outMp4), { recursive: true });
  const sceneUrl = pathToFileURL(scenePath).href;

  // Probe TOTAL_FRAMES and FPS directly from scene.html
  let totalFrames = Number(args.frames || 0);
  let fps = Number(args.fps || 0);
  if (!totalFrames || !fps) {
    const probe = await openWorkerPage(bin, sceneUrl, basePort - 1);
    try {
      const r = await probe.send('Runtime.evaluate', {
        expression: 'JSON.stringify({ total: window.TOTAL_FRAMES || 1920, fps: window.FPS || 60 })',
        returnByValue: true
      });
      const meta = JSON.parse(r?.result?.value || '{}');
      totalFrames = totalFrames || meta.total || 1920;
      fps = fps || meta.fps || 60;
    } finally {
      try { probe.ws.close(); } catch {}
      try { probe.proc.kill('SIGKILL'); } catch {}
    }
  }

  const cpuCount = os.cpus().length || 4;
  const numWorkers = Number(args.workers || Math.min(8, Math.max(4, Math.round(cpuCount * 1.5))));
  console.log(`Render Config: ${totalFrames} frames @ ${fps}fps | ${numWorkers} adaptive workers (${cpuCount} cores) | preset=${preset}`);

  const tStart = Date.now();
  const chunk = Math.ceil(totalFrames / numWorkers);
  const jobs = [];
  for (let w = 0; w < numWorkers; w++) {
    const s = w * chunk;
    const e = Math.min(totalFrames - 1, s + chunk - 1);
    if (s <= e) jobs.push(runWorker(bin, sceneUrl, segsDir, w, s, e, fps, basePort));
  }
  const segs = await Promise.all(jobs);

  const concatTxt = path.join(segsDir, 'concat.txt');
  fs.writeFileSync(concatTxt, segs.map(p => `file '${p}'`).join('\n') + '\n');

  console.log(`Concatenating ${segs.length} lossless segments with flags=neighbor -> BT.709 1080p${fps} MP4...`);
  execFileSync('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'concat', '-safe', '0', '-i', concatTxt,
    '-i', audioWav,
    '-map', '0:v:0', '-map', '1:a:0',
    '-vf', 'scale=1080:1920:flags=neighbor,setsar=1:1,format=yuv420p',
    '-r', String(fps), '-fps_mode', 'cfr',
    '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.2',
    '-crf', '17', '-preset', preset, '-maxrate', '10M', '-bufsize', '20M',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', '-shortest',
    outMp4
  ], { stdio: 'inherit' });

  console.log(`Master render complete: ${outMp4}`);
  console.log(`Total pipeline time: ${((Date.now() - tStart) / 1000).toFixed(1)}s`);

  if (args.audit) {
    runStage5Audit(outMp4, qaDir, totalFrames / fps);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
