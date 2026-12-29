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
 *     and extracts 3 encoded spot PNGs (`qa/spot_1..3.png`). Exits with status 1 if any gate fails.
 *   - `--audit-only` runs the same audit on an existing `--out` MP4 without rendering
 *
 * Usage:
 *   node render_master.mjs --scene ./render/scene.html --audio ./audio/master_final.wav --out ./output/final.mp4 --audit
 */
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { closeAllPages, openScenePage, parseArgs } from './chrome_cdp.mjs';

// Convert RGB with the BT.709 matrix (FFmpeg defaults to BT.601) and tag the frames themselves:
// newer FFmpeg versions take the output color tags from the frames, not from the -color_* options.
const TO_BT709 = 'out_color_matrix=bt709:out_range=tv';
const TAG_BT709 = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';

async function runWorker(sceneUrl, segsDir, workerIdx, startF, endF, fps, basePort) {
  const port = basePort + workerIdx;
  const segPath = path.join(segsDir, `seg_${workerIdx}.mkv`);
  console.log(`Launching Worker ${workerIdx}: frames [${startF} .. ${endF}]`);
  const page = await openScenePage(sceneUrl, port);

  const ff = spawn('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'image2pipe', '-vcodec', 'png', '-r', String(fps), '-i', '-',
    '-vf', `scale=${TO_BT709},format=yuv444p,${TAG_BT709}`,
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
      const buf = await page.captureFrame(f).catch(err => {
        throw new Error(`scene.html failed at frame ${f}: ${err.message}`);
      });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
      const done = f - startF + 1;
      if (done % 80 === 0 || done === count) {
        console.log(`[Worker ${workerIdx}] ${done}/${count} frames (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      }
    }
    ff.stdin.end();
    await ffDone;
  } finally {
    await page.close();
  }
  return segPath;
}

/** Runs ffmpeg/ffprobe and returns its output; throws if the tool itself fails. */
function runTool(bin, toolArgs) {
  const r = spawnSync(bin, toolArgs, { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  return r;
}

/**
 * Checks the encoded MP4 against every Stage 5 gate and returns the number of failures.
 * `duration` is the expected length in seconds (omit to skip the length check).
 */
function runStage5Audit(outMp4, qaDir, { fps, duration }) {
  console.log('\n=== STAGE 5 HARD FINAL AUDIT ===');
  let failures = 0;
  const gate = (name, ok, actual, expected) => {
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: ${actual}${ok ? '' : ` (expected ${expected})`}`);
    if (!ok) failures++;
  };

  console.log('1) Decode Integrity:');
  const decode = runTool('ffmpeg', ['-v', 'error', '-i', outMp4, '-f', 'null', '-']);
  const decodeErr = decode.stderr.trim();
  gate('decode errors', decode.status === 0 && !decodeErr, decodeErr.split('\n').slice(0, 3).join(' | ') || 'none', 'none');

  console.log('2) Stream & BT.709 Color Audit:');
  const probe = runTool('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', outMp4]);
  if (probe.status !== 0) throw new Error(`ffprobe cannot read ${outMp4}: ${probe.stderr.trim()}`);
  const info = JSON.parse(probe.stdout);
  const video = info.streams.find(s => s.codec_type === 'video') || {};
  const audio = info.streams.find(s => s.codec_type === 'audio') || {};
  const expectField = (stream, label, field, expected) =>
    gate(`${label} ${field}`, String(stream[field]) === String(expected), stream[field] ?? 'missing', expected);
  for (const [field, expected] of Object.entries({
    codec_name: 'h264', profile: 'High', level: 42, width: 1080, height: 1920,
    r_frame_rate: `${fps}/1`, avg_frame_rate: `${fps}/1`, pix_fmt: 'yuv420p', sample_aspect_ratio: '1:1',
    color_space: 'bt709', color_primaries: 'bt709', color_transfer: 'bt709', color_range: 'tv'
  })) expectField(video, 'video', field, expected);
  for (const [field, expected] of Object.entries({
    codec_name: 'aac', profile: 'LC', sample_rate: 48000, channels: 2
  })) expectField(audio, 'audio', field, expected);
  const actualDur = Number(video.duration ?? info.format.duration);
  if (duration) {
    gate('video duration', Math.abs(actualDur - duration) <= 0.1, `${actualDur.toFixed(2)}s`, `${duration.toFixed(2)}s, is the audio too short?`);
  }

  console.log('3) Post-AAC EBU R128 Loudness & True Peak:');
  const loud = runTool('ffmpeg', [
    '-hide_banner', '-nostats', '-i', outMp4,
    '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'
  ]).stderr;
  const summary = loud.slice(loud.lastIndexOf('Summary:'));
  const lufs = Number(/\bI:\s+(\S+) LUFS/.exec(summary)?.[1] ?? NaN);
  const peakText = /\bPeak:\s+(\S+) dBFS/.exec(summary)?.[1];
  const peak = peakText === '-inf' ? -Infinity : Number(peakText ?? NaN);
  gate('integrated loudness', Math.abs(lufs + 14) <= 0.5 + 1e-9, `${lufs} LUFS`, '-14.0 +/- 0.5 LUFS');
  gate('true peak', peak <= -1.5, `${peak} dBTP`, '<= -1.5 dBTP');

  fs.mkdirSync(qaDir, { recursive: true });
  [0.14, 0.56, 0.82].forEach((frac, idx) => {
    const dest = path.join(qaDir, `spot_${idx + 1}.png`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', (actualDur * frac).toFixed(2), '-i', outMp4, '-frames:v', '1', dest], { stdio: 'inherit' });
  });
  console.log(`4) Extracted 3 encoded spot PNGs in ${qaDir}/spot_1..3.png for visual inspection.`);
  console.log(failures ? `STAGE 5 AUDIT FAILED: ${failures} gate(s).` : 'STAGE 5 AUDIT PASSED');
  return failures;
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

  if (args['audit-only']) {
    if (runStage5Audit(outMp4, qaDir, { fps: Number(args.fps || 60) }) > 0) process.exitCode = 1;
    return;
  }

  fs.mkdirSync(segsDir, { recursive: true });
  fs.mkdirSync(path.dirname(outMp4), { recursive: true });
  const sceneUrl = pathToFileURL(scenePath).href;

  // Probe TOTAL_FRAMES and FPS directly from scene.html
  let totalFrames = Number(args.frames || 0);
  let fps = Number(args.fps || 0);
  if (!totalFrames || !fps) {
    const probe = await openScenePage(sceneUrl, basePort - 1);
    try {
      const meta = await probe.evaluate('({ total: window.TOTAL_FRAMES || 1920, fps: window.FPS || 60 })');
      totalFrames = totalFrames || meta.total;
      fps = fps || meta.fps;
    } finally {
      await probe.close();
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
    if (s <= e) jobs.push(runWorker(sceneUrl, segsDir, w, s, e, fps, basePort));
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
    '-vf', `scale=1080:1920:flags=neighbor:in_color_matrix=bt709:in_range=tv:${TO_BT709},setsar=1:1,format=yuv420p,${TAG_BT709}`,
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
    if (runStage5Audit(outMp4, qaDir, { fps, duration: totalFrames / fps }) > 0) process.exitCode = 1;
  }
}

main().catch(async err => {
  console.error(err);
  await closeAllPages(); // stop the other workers
  process.exit(1);
});
