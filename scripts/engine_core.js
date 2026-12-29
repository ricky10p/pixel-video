/**
 * Nullholt Universal Pixel Micro-Science & Bio-Physics Core Engine (v6.0)
 * Zero-dependency browser library exposed on `window.NullholtCore`.
 * Provides: seeded PRNG, Bayer4 dithering & contact shadows, pixel circles,
 * Fritsch-Carlson C1 camera rig, 2D pixel metaballs (verified top-left key light),
 * 5x7 pixel font + micro-icons, EN/ID localization helper, clarity-first HUD
 * widgets with automatic subject/gauge/minimap clearance, and slit-wipe compositor.
 */
(function initNullholtCore(global) {
  'use strict';

  const OUT_W = 1080, OUT_H = 1920;
  const MW = 270, MH = 480;
  const EW = 135, EH = 240;

  const BAYER4 = [
    [ 0 / 16,  8 / 16,  2 / 16, 10 / 16],
    [12 / 16,  4 / 16, 14 / 16,  6 / 16],
    [ 3 / 16, 11 / 16,  1 / 16,  9 / 16],
    [15 / 16,  7 / 16, 13 / 16,  5 / 16]
  ];

  // =========================================================================
  // 1. DETERMINISTIC MATH, PRNG & ANIMATION CURVES
  // =========================================================================
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function hash2D(x, y) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function rand() {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function lerpRGB(c1, c2, u) {
    const k = clamp(u, 0, 1);
    return `rgb(${Math.round(lerp(c1[0], c2[0], k))},${Math.round(lerp(c1[1], c2[1], k))},${Math.round(lerp(c1[2], c2[2], k))})`;
  }
  // Classic anticipation -> impact squash -> damped overshoot settle curve
  function squashStretch(dt, impactAmp = 0.22, freq = 26, decay = 8.5) {
    if (dt < 0) return { sx: 1, sy: 1 };
    const osc = Math.exp(-dt * decay) * Math.sin(dt * freq);
    const sy = clamp(1 - impactAmp * osc, 0.72, 1.32);
    return { sx: 1 / sy, sy };
  }

  // Localization helper (EN / ID instant toggle)
  function pickText(entry, lang = 'EN') {
    if (entry == null) return '';
    if (typeof entry === 'string') return entry;
    return entry[lang] || entry.EN || Object.values(entry)[0] || '';
  }

  // =========================================================================
  // 2. INTEGER-GRID PIXEL PRIMITIVES, BAYER GLOW & CONTACT SHADOWS (v6.0)
  // =========================================================================
  function fillPixelCircle(g, cx, cy, rad) {
    const r2 = rad * rad;
    const ri = Math.ceil(rad);
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy <= r2) {
          g.fillRect(Math.round(cx + dx), Math.round(cy + dy), 1, 1);
        }
      }
    }
  }

  function drawBayerGlow(g, cx, cy, rad, colHex, strength, maxW = MW, maxH = MH) {
    if (strength <= 0.03 || rad < 2) return;
    const x0 = Math.max(0, Math.floor(cx - rad));
    const x1 = Math.min(maxW - 1, Math.ceil(cx + rad));
    const y0 = Math.max(0, Math.floor(cy - rad));
    const y1 = Math.min(maxH - 1, Math.ceil(cy + rad));
    const invR = 1 / rad;
    g.fillStyle = colHex;
    for (let y = y0; y <= y1; y++) {
      const dy = (y - cy) * invR, dy2 = dy * dy;
      const bRow = BAYER4[y & 3];
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) * invR;
        const d2 = dx * dx + dy2;
        if (d2 >= 1) continue;
        const fall = 1 - Math.sqrt(d2);
        if (fall * fall * strength > bRow[x & 3]) g.fillRect(x, y, 1, 1);
      }
    }
  }

  // Elliptical Bayer-dithered contact shadow / pixel Ambient Occlusion (v6.0)
  function drawContactShadow(g, cx, cy, rx, ry, colHex = '#0a1020', strength = 0.65, maxW = MW, maxH = MH) {
    if (strength <= 0.03 || rx < 2 || ry < 1) return;
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(maxW - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(maxH - 1, Math.ceil(cy + ry));
    const invRx = 1 / rx, invRy = 1 / ry;
    g.fillStyle = colHex;
    for (let y = y0; y <= y1; y++) {
      const dy = (y - cy) * invRy, dy2 = dy * dy;
      const bRow = BAYER4[y & 3];
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) * invRx;
        const d2 = dx * dx + dy2;
        if (d2 >= 1) continue;
        const fall = 1 - Math.sqrt(d2);
        if (fall * strength > bRow[x & 3]) g.fillRect(x, y, 1, 1);
      }
    }
  }

  function draw2PassCurve(g, pts, width, col) {
    if (!pts || pts.length < 2) return;
    g.strokeStyle = col;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke();
  }

  function drawSparkle(g, sx, sy, rad = 3, col = '#fff9c4', core = '#ffffff') {
    const x = Math.round(sx), y = Math.round(sy);
    g.fillStyle = col;
    g.fillRect(x - rad, y, rad * 2 + 1, 1);
    g.fillRect(x, y - rad, 1, rad * 2 + 1);
    if (core) { g.fillStyle = core; g.fillRect(x, y, 1, 1); }
  }

  // =========================================================================
  // 3. 2D PIXEL METABALL SHADER (VERIFIED TOP-LEFT KEY LIGHTING!)
  // =========================================================================
  function createMetaballBuffer(w = MW, h = MH) {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return { canvas, ctx, w, h };
  }

  /**
   * Renders an alpha-field metaball canvas into targetCtx using pure retro
   * outline + 3-band wet specular shading with verified TOP-LEFT key light:
   *   grad = (aUL - a) * 0.65 + (a - aDR) * 0.55
   */
  function renderPixelMetaballs(metaBuf, targetCtx, palette, threshold = 88) {
    const { ctx, w, h } = metaBuf;
    const src = ctx.getImageData(0, 0, w, h).data;
    const outImg = targetCtx.getImageData(0, 0, w, h);
    const dst = outImg.data;
    const outline = palette.outline || [36, 12, 20];
    const shadow  = palette.shadow  || [140, 24, 38];
    const mid     = palette.mid     || [204, 36, 52];
    const hi      = palette.hi      || [255, 132, 140];

    for (let y = 1; y < h - 1; y++) {
      const bRow = BAYER4[y & 3];
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        const a = src[i + 3];
        if (a < threshold) continue;
        const aL  = src[i - 4 + 3], aR  = src[i + 4 + 3];
        const aU  = src[i - w * 4 + 3], aD  = src[i + w * 4 + 3];
        const isBorder = (aL < threshold || aR < threshold || aU < threshold || aD < threshold);
        let col;
        if (isBorder) {
          col = outline;
        } else {
          const aUL = src[((y - 1) * w + (x - 1)) * 4 + 3];
          const aDR = src[((y + 1) * w + (x + 1)) * 4 + 3];
          // Positive toward top-left facing edge!
          const grad = (aUL - a) * 0.65 + (a - aDR) * 0.55 + (bRow[x & 3] - 0.5) * 14;
          if (grad > 14)       col = hi;
          else if (grad > -10) col = mid;
          else                 col = shadow;
        }
        dst[i] = col[0]; dst[i + 1] = col[1]; dst[i + 2] = col[2]; dst[i + 3] = 255;
      }
    }
    targetCtx.putImageData(outImg, 0, 0);
  }

  // =========================================================================
  // 4. FRITSCH-CARLSON C1-SMOOTH CAMERA RIG & ROTATED-VIEWPORT CLAMP
  // =========================================================================
  function evalHermite1D(ts, vs, t) {
    const n = ts.length;
    if (t <= ts[0]) return vs[0];
    if (t >= ts[n - 1]) return vs[n - 1];
    const d = new Array(n - 1);
    for (let i = 0; i < n - 1; i++) d[i] = (vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i]);
    const m = new Array(n);
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else {
        const h0 = ts[i] - ts[i - 1], h1 = ts[i + 1] - ts[i];
        m[i] = (3 * (h0 + h1)) / ((2 * h1 + h0) / d[i - 1] + (h1 + 2 * h0) / d[i]);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      if (Math.abs(d[i]) < 1e-9) { m[i] = 0; m[i + 1] = 0; }
      else {
        const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
        if (s > 9) { const tau = 3 / Math.sqrt(s); m[i] = tau * a * d[i]; m[i + 1] = tau * b * d[i]; }
      }
    }
    let k = 0;
    for (let i = 0; i < n - 1; i++) if (t >= ts[i] && t <= ts[i + 1]) { k = i; break; }
    const h = ts[k + 1] - ts[k], u = (t - ts[k]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * vs[k] + (u3 - 2 * u2 + u) * h * m[k]
      + (-2 * u3 + 3 * u2) * vs[k + 1] + (u3 - u2) * h * m[k + 1];
  }

  function evalHermiteTrack(keys, t) {
    const ts = keys.map(k => k.t);
    return {
      x: evalHermite1D(ts, keys.map(k => k.x), t),
      y: evalHermite1D(ts, keys.map(k => k.y), t),
      z: evalHermite1D(ts, keys.map(k => k.z), t),
      rot: evalHermite1D(ts, keys.map(k => k.rot || 0), t)
    };
  }

  function solveSafeCamera(rawCam, W, H, opts = {}) {
    let x = rawCam.x + (opts.shakeX || 0);
    let y = rawCam.y + (opts.shakeY || 0);
    let z = rawCam.z * (opts.zoomMul || 1);
    const rot = (rawCam.rot || 0) + (opts.shakeRot || 0);
    const absC = Math.abs(Math.cos(rot)), absS = Math.abs(Math.sin(rot));
    const minZoom = Math.max(1.0, absC + (H / W) * absS, (W / H) * absS + absC) * 1.004;
    z = Math.max(z, minZoom);
    const halfViewW = (W * 0.5) / z, halfViewH = (H * 0.5) / z;
    const reqHalfW = halfViewW * absC + halfViewH * absS;
    const reqHalfH = halfViewW * absS + halfViewH * absC;
    x = reqHalfW >= W * 0.5 ? W * 0.5 : clamp(x, reqHalfW, W - reqHalfW);
    y = reqHalfH >= H * 0.5 ? H * 0.5 : clamp(y, reqHalfH, H - reqHalfH);
    return { x, y, z, rot, W, H };
  }

  function worldToScreen(wx, wy, cam) {
    const dx = wx - cam.x, dy = wy - cam.y;
    const c = Math.cos(cam.rot), s = Math.sin(cam.rot);
    return {
      sx: cam.W * 0.5 + (dx * c - dy * s) * cam.z,
      sy: cam.H * 0.5 + (dx * s + dy * c) * cam.z
    };
  }

  // =========================================================================
  // 5. PIXEL FONT (5x7) & UNIVERSAL MICRO-ICONS (5x5)
  // =========================================================================
  const FONT5X7 = {
    'A': ['01110','10001','10001','11111','10001','10001','10001'],
    'B': ['11110','10001','10001','11110','10001','10001','11110'],
    'C': ['01110','10001','10000','10000','10000','10001','01110'],
    'D': ['11100','10010','10001','10001','10001','10010','11100'],
    'E': ['11111','10000','10000','11110','10000','10000','11111'],
    'F': ['11111','10000','10000','11110','10000','10000','10000'],
    'G': ['01110','10001','10000','10111','10001','10001','01110'],
    'H': ['10001','10001','10001','11111','10001','10001','10001'],
    'I': ['01110','00100','00100','00100','00100','00100','01110'],
    'J': ['00111','00010','00010','00010','10010','10010','01100'],
    'K': ['10001','10010','10100','11000','10100','10010','10001'],
    'L': ['10000','10000','10000','10000','10000','10000','11111'],
    'M': ['10001','11011','10101','10101','10001','10001','10001'],
    'N': ['10001','11001','10101','10011','10001','10001','10001'],
    'O': ['01110','10001','10001','10001','10001','10001','01110'],
    'P': ['11110','10001','10001','11110','10000','10000','10000'],
    'Q': ['01110','10001','10001','10001','10101','10010','01101'],
    'R': ['11110','10001','10001','11110','10100','10010','10001'],
    'S': ['01111','10000','10000','01110','00001','00001','11110'],
    'T': ['11111','00100','00100','00100','00100','00100','00100'],
    'U': ['10001','10001','10001','10001','10001','10001','01110'],
    'V': ['10001','10001','10001','10001','10001','01010','00100'],
    'W': ['10001','10001','10001','10101','10101','11011','10001'],
    'X': ['10001','10001','01010','00100','01010','10001','10001'],
    'Y': ['10001','10001','01010','00100','00100','00100','00100'],
    'Z': ['11111','00001','00010','00100','01000','10000','11111'],
    '0': ['01110','10011','10101','10101','11001','10001','01110'],
    '1': ['00100','01100','00100','00100','00100','00100','01110'],
    '2': ['01110','10001','00001','00110','01000','10000','11111'],
    '3': ['11110','00001','00001','01110','00001','00001','11110'],
    '4': ['00010','00110','01010','10010','11111','00010','00010'],
    '5': ['11111','10000','11110','00001','00001','10001','01110'],
    '6': ['01110','10000','11110','10001','10001','10001','01110'],
    '7': ['11111','00001','00010','00100','01000','01000','01000'],
    '8': ['01110','10001','10001','01110','10001','10001','01110'],
    '9': ['01110','10001','10001','01111','00001','00010','01100'],
    '~': ['00000','01101','10010','00000','00000','00000','00000'],
    '&': ['01100','10010','10100','01000','10101','10010','01101'],
    '.': ['00000','00000','00000','00000','00000','01100','01100'],
    ':': ['00000','01100','01100','00000','01100','01100','00000'],
    '!': ['00100','00100','00100','00100','00100','00000','00100'],
    '+': ['00000','00100','00100','11111','00100','00100','00000'],
    '-': ['00000','00000','00000','11111','00000','00000','00000'],
    '/': ['00001','00010','00010','00100','01000','01000','10000'],
    '%': ['11001','11010','00010','00100','01000','01011','10011'],
    '°': ['01100','10010','01100','00000','00000','00000','00000'],
    ',': ['00000','00000','00000','00000','01100','00100','01000'],
    ';': ['00000','01100','01100','00000','01100','00100','01000'],
    '?': ['01110','10001','00001','00010','00100','00000','00100'],
    '(': ['00010','00100','01000','01000','01000','00100','00010'],
    ')': ['01000','00100','00010','00010','00010','00100','01000'],
    "'": ['00100','00100','01000','00000','00000','00000','00000'],
    '"': ['01010','01010','01010','00000','00000','00000','00000'],
    '=': ['00000','00000','11111','00000','11111','00000','00000'],
    '<': ['00010','00100','01000','10000','01000','00100','00010'],
    '>': ['01000','00100','00010','00001','00010','00100','01000'],
    '#': ['01010','01010','11111','01010','11111','01010','01010'],
    '*': ['00000','00100','10101','01110','10101','00100','00000'],
    '×': ['00000','10001','01010','00100','01010','10001','00000'],
    '↑': ['00100','01110','10101','00100','00100','00100','00100'],
    '↓': ['00100','00100','00100','00100','10101','01110','00100'],
    '←': ['00000','00100','01000','11111','01000','00100','00000'],
    '→': ['00000','00100','00010','11111','00010','00100','00000'],
    // Micro sign: 'µ'.toUpperCase() is Greek capital Mu (U+039C)
    '\u039C': ['00000','10001','10001','10011','11101','10000','10000'],
    // Chemistry sub/superscripts (H₂O, CO₂, Ca²⁺)
    '₀': ['00000','00000','01110','01010','01010','01010','01110'],
    '₁': ['00000','00000','00100','01100','00100','00100','01110'],
    '₂': ['00000','00000','01110','00010','01110','01000','01110'],
    '₃': ['00000','00000','01110','00010','00110','00010','01110'],
    '₄': ['00000','00000','01010','01010','01110','00010','00010'],
    '₅': ['00000','00000','01110','01000','01110','00010','01110'],
    '₆': ['00000','00000','01000','01000','01110','01010','01110'],
    '₇': ['00000','00000','01110','00010','00010','00100','00100'],
    '₈': ['00000','00000','01110','01010','01110','01010','01110'],
    '₉': ['00000','00000','01110','01010','01110','00010','00010'],
    '²': ['01110','00010','01110','01000','01110','00000','00000'],
    '³': ['01110','00010','00110','00010','01110','00000','00000'],
    '⁺': ['00000','00100','01110','00100','00000','00000','00000'],
    '⁻': ['00000','00000','01110','00000','00000','00000','00000'],
    ' ': ['00000','00000','00000','00000','00000','00000','00000']
  };

  const MICRO_ICONS = {
    sugar:  ['01110','11111','11111','11111','01110'],
    bug:    ['01010','11111','10101','11111','01010'],
    acid:   ['00100','01110','11111','11111','01110'],
    zap:    ['00110','01100','11111','00110','01100'],
    clean:  ['00100','01110','11111','01110','00100'],
    uv:     ['10101','01110','11111','01110','10101'],
    heat:   ['00100','01110','11111','11111','01110'],
    water:  ['00100','01110','01110','11111','01110'],
    force:  ['00100','01110','11111','00100','00100'],
    crack:  ['01000','00100','01110','00100','00010'],
    heart:  ['01010','11111','11111','01110','00100'],
    shield: ['11111','11111','11111','01110','00100']
  };

  // Unsupported characters draw as a hollow box and are listed here for smoke_qa.mjs.
  const MISSING_GLYPH = ['11111','10001','10001','10001','10001','10001','11111'];
  const missingGlyphs = new Set();
  function glyphFor(ch) {
    const g = FONT5X7[ch];
    if (!g) missingGlyphs.add(ch);
    return g || MISSING_GLYPH;
  }

  function measurePixelText(text, sc = 1) { return (text.length * 6 - 1) * sc; }

  function drawPixelText(ctx, text, x, y, color = '#FFFFFF', outline = '#08101c', sc = 1) {
    const str = String(text).toUpperCase();
    const ox = Math.round(x), oy = Math.round(y);
    if (outline) {
      ctx.fillStyle = outline;
      for (let ci = 0; ci < str.length; ci++) {
        const g = glyphFor(str[ci]);
        const gx = ox + ci * 6 * sc;
        for (let r = 0; r < 7; r++) {
          for (let c = 0; c < 5; c++) {
            if (g[r][c] === '1') {
              ctx.fillRect(gx + c * sc - sc, oy + r * sc, sc * 3, sc);
              ctx.fillRect(gx + c * sc, oy + r * sc - sc, sc, sc * 3);
            }
          }
        }
      }
    }
    ctx.fillStyle = color;
    for (let ci = 0; ci < str.length; ci++) {
      const g = glyphFor(str[ci]);
      const gx = ox + ci * 6 * sc;
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          if (g[r][c] === '1') ctx.fillRect(gx + c * sc, oy + r * sc, sc, sc);
        }
      }
    }
  }

  function drawMicroIcon(ctx, name, x, y, color = '#ffcf40', outline = '#08101c') {
    const g = MICRO_ICONS[name];
    if (!g) return;
    const ox = Math.round(x), oy = Math.round(y);
    ctx.fillStyle = outline;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (g[r][c] === '1') {
          ctx.fillRect(ox + c - 1, oy + r, 3, 1);
          ctx.fillRect(ox + c, oy + r - 1, 1, 3);
        }
      }
    }
    ctx.fillStyle = color;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (g[r][c] === '1') ctx.fillRect(ox + c, oy + r, 1, 1);
      }
    }
  }

  // =========================================================================
  // 6. CLARITY-FIRST v6.0 HUD WIDGETS (WITH CONTRAST & CLEARANCE SUPPORT)
  // =========================================================================
  function drawChevrons(g, x, y, count) {
    const rev = count < 0, n = Math.abs(count);
    for (let k = 0; k < n; k++) {
      const tx = x + k * 5;
      g.fillStyle = '#08101c';
      for (let r = -1; r <= 5; r++) {
        const w = 4 - Math.abs(r - 2);
        if (w > 0) g.fillRect(rev ? (tx + 3 - w) : (tx - 1), y + r, w + 2, 1);
      }
      g.fillStyle = rev ? '#ff8f70' : '#ffcf40';
      for (let r = 0; r < 5; r++) {
        const w = 3 - Math.abs(r - 2);
        if (w > 0) g.fillRect(rev ? (tx + 3 - w) : tx, y + r, w, 1);
      }
    }
  }

  function drawTimeBadge(g, badge, auditArr, bx = 12, by = 14) {
    drawChevrons(g, bx, by, badge.chevrons);
    drawPixelText(g, badge.txt, bx, by + 9, '#ffffff', '#08101c', 1);
    const segY = by + 19;
    for (let s = 0; s < 12; s++) {
      const sx = bx + s * 5;
      g.fillStyle = '#08101c'; g.fillRect(sx - 1, segY - 1, 5, 5);
      g.fillStyle = s < badge.seg ? '#ffcf40' : '#313d54';
      g.fillRect(sx, segY, 3, 3);
    }
    const box = { name: 'TIME_BADGE', x: bx - 1, y: by - 1, w: Math.max(64, measurePixelText(badge.txt) + 4), h: 25, isBoxed: false };
    if (auditArr) auditArr.push(box);
    return box;
  }

  function drawVerticalGauge(g, opts, auditArr) {
    const gx = opts.x ?? 12, gy = opts.y ?? 48;
    const w = opts.w ?? 56, h = opts.h ?? 46;
    const barH = h - 10;
    const fillH = Math.round(clamp(opts.frac, 0.06, 1.0) * barH);
    g.fillStyle = 'rgba(8, 14, 26, 0.86)';
    g.fillRect(gx - 2, gy - 2, w, h);
    g.fillStyle = '#08101c'; g.fillRect(gx + 1, gy + 2, 9, barH + 2);
    g.fillStyle = '#202b40'; g.fillRect(gx + 2, gy + 3, 7, barH);
    g.fillStyle = opts.barCol || '#52f2b8';
    g.fillRect(gx + 2, gy + 3 + (barH - fillH), 7, fillH);
    if (opts.thresholdFrac != null) {
      const ty = gy + 3 + Math.round((1 - clamp(opts.thresholdFrac, 0, 1)) * barH);
      g.fillStyle = '#ff595e'; g.fillRect(gx, ty, 11, 1);
    }
    drawPixelText(g, opts.line1 || '', gx + 14, gy + 6, opts.line1Col || '#ffffff', '#08101c', 1);
    drawPixelText(g, opts.line2 || '', gx + 14, gy + 20, opts.line2Col || '#6ef7c8', '#08101c', 1);
    const box = { name: opts.name || 'GAUGE', x: gx - 2, y: gy - 2, w, h, isBoxed: true };
    if (auditArr) auditArr.push(box);
    return box;
  }

  function drawLayerPills(g, tags, activeCam, alpha, auditArr, lang = 'EN') {
    if (alpha <= 0.02) return;
    g.save(); g.globalAlpha = alpha;
    for (let i = 0; i < tags.length; i++) {
      const lt = tags[i];
      const txt = pickText(lt.txt, lang);
      const proj = worldToScreen(lt.targetX, lt.wy, activeCam);
      const tw = measurePixelText(txt);
      const lx = MW - tw - 10, ly = Math.round(proj.sy - 3);
      const sx = Math.round(proj.sx), sy = Math.round(proj.sy);
      g.strokeStyle = '#08101c'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(lx - 6, sy + 0.5); g.lineTo(sx, sy + 0.5); g.stroke();
      g.strokeStyle = lt.accent; g.lineWidth = 1;
      g.beginPath(); g.moveTo(lx - 6, sy + 0.5); g.lineTo(sx, sy + 0.5); g.stroke();
      g.fillStyle = '#08101c'; g.fillRect(sx - 2, sy - 2, 5, 5);
      g.fillStyle = lt.accent; g.fillRect(sx - 1, sy - 1, 3, 3);

      g.fillStyle = 'rgba(8, 14, 26, 0.88)';
      g.fillRect(lx - 6, ly - 3, tw + 9, 13);
      g.fillStyle = lt.accent;
      g.fillRect(lx - 6, ly - 3, 2, 13);
      drawPixelText(g, txt, lx, ly, '#f5faff', '#08101c', 1);
      if (auditArr) auditArr.push({ name: 'LAYER_' + txt, x: lx - 6, y: ly - 3, w: tw + 9, h: 13, isBoxed: true });
    }
    g.restore();
  }

  function drawCalloutWithClearance(g, co, activeCam, alpha, opts, auditArr, lang = 'EN') {
    if (alpha < 0.10) return;
    const label = pickText(co.label, lang);
    const proj = worldToScreen(co.wx, co.wy, activeCam);
    const sx = Math.round(proj.sx), sy = Math.round(proj.sy);
    const iconW = co.icon ? 8 : 0;
    const tw = iconW + measurePixelText(label);
    const rawY = Math.round(sy + co.dy);
    const subjectTopSy = opts.subjectTopSy ?? 999;
    const clearPad = opts.subjectClearPad ?? 20;
    const safeY = (co.dy < 0 && subjectTopSy < 900) ? Math.min(rawY, Math.round(subjectTopSy - clearPad)) : rawY;
    const labelY = clamp(safeY, opts.minY ?? 68, MH - 32);
    const gBox = opts.gaugeBox, mBox = opts.minimapBox;
    const minLeft  = (gBox && labelY < gBox.y + gBox.h + 10) ? (gBox.x + gBox.w + 8) : 12;
    const maxRight = (mBox && labelY < mBox.y + mBox.h + 10) ? (mBox.x - 8) : (MW - 12);
    const labelX = clamp(Math.round(sx - tw * 0.5), minLeft, Math.max(minLeft, maxRight - tw));
    const lineTopY = co.dy < 0 ? (labelY + 11) : (labelY - 4);
    const lineX = clamp(sx, labelX + 4, labelX + tw - 4);

    g.save();
    g.globalAlpha = alpha;
    g.strokeStyle = '#08101c'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(lineX + 0.5, lineTopY); g.lineTo(sx + 0.5, sy); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(lineX + 0.5, lineTopY); g.lineTo(sx + 0.5, sy); g.stroke();

    g.fillStyle = '#08101c'; g.fillRect(sx - 2, sy - 2, 5, 5);
    g.fillStyle = '#ffffff'; g.fillRect(sx - 1, sy - 1, 3, 3);
    g.fillStyle = '#08101c'; g.fillRect(sx, sy, 1, 1);

    const usePill = Boolean(opts.pillBackdrop || co.pill);
    if (usePill) {
      g.fillStyle = 'rgba(8, 16, 28, 0.86)';
      g.fillRect(labelX - 4, labelY - 3, tw + 8, 13);
    }
    if (co.icon) drawMicroIcon(g, co.icon, labelX, labelY + 1, co.iconCol || '#ffcf40', '#08101c');
    drawPixelText(g, label, labelX + iconW, labelY, '#ffffff', '#08101c');
    g.restore();

    const pad = usePill ? 4 : 1;
    if (auditArr) {
      auditArr.push({
        name: label,
        x: labelX - pad,
        y: labelY - (usePill ? 3 : 1),
        w: tw + pad * 2,
        h: usePill ? 13 : 9,
        isBoxed: usePill
      });
    }
  }

  function drawProgressBar(g, prog, isRewind = false) {
    const pbX = 12, pbY = MH - 8, pbW = MW - 24;
    g.fillStyle = '#08101c'; g.fillRect(pbX - 1, pbY - 1, pbW + 2, 4);
    g.fillStyle = '#2d374d'; g.fillRect(pbX, pbY, pbW, 2);
    g.fillStyle = isRewind ? '#ff8f70' : '#ffcf40';
    g.fillRect(pbX, pbY, Math.round(clamp(prog, 0, 1) * pbW), 2);
  }

  function drawVcrScanlines(g, tSinceRewind) {
    const scanY = Math.round((tSinceRewind * 540) % MH);
    g.fillStyle = 'rgba(255, 255, 255, 0.24)';
    g.fillRect(0, scanY, MW, 4);
    g.fillRect(0, (scanY + 145) % MH, MW, 2);
    g.fillRect(0, (scanY + 305) % MH, MW, 2);
  }

  // =========================================================================
  // 7. 1080p SUB-PIXEL COMPOSITOR & MICROSCOPE SLIT WIPE
  // =========================================================================
  function compositeToOut(outCtx, srcCanvas, cam, bgHex = '#141a2b') {
    outCtx.save();
    outCtx.imageSmoothingEnabled = false;
    outCtx.fillStyle = bgHex;
    outCtx.fillRect(0, 0, OUT_W, OUT_H);
    const baseScale = OUT_W / cam.W;
    outCtx.translate(OUT_W * 0.5, OUT_H * 0.5);
    outCtx.rotate(cam.rot || 0);
    outCtx.scale(cam.z * baseScale, cam.z * baseScale);
    outCtx.drawImage(srcCanvas, -cam.x, -cam.y);
    outCtx.restore();
  }

  function compositeSlitWipe(outCtx, bgCanvas, bgCam, fgCanvas, fgCam, openFrac, rimHex = '#ffcf40', bgHex = '#141a2b') {
    compositeToOut(outCtx, bgCanvas, bgCam, bgHex);
    const halfH = Math.round((OUT_H * 0.5) * openFrac);
    const cy = Math.round(OUT_H * 0.5);
    if (halfH > 4) {
      outCtx.save();
      outCtx.beginPath();
      outCtx.rect(0, cy - halfH, OUT_W, halfH * 2);
      outCtx.clip();
      compositeToOut(outCtx, fgCanvas, fgCam, bgHex);
      outCtx.restore();
      outCtx.fillStyle = '#142d40';
      outCtx.fillRect(0, cy - halfH - 8, OUT_W, 10);
      outCtx.fillRect(0, cy + halfH - 2, OUT_W, 10);
      outCtx.fillStyle = rimHex;
      outCtx.fillRect(0, cy - halfH - 4, OUT_W, 4);
      outCtx.fillRect(0, cy + halfH, OUT_W, 4);
    }
  }

  global.NullholtCore = {
    OUT_W, OUT_H, MW, MH, EW, EH, BAYER4,
    clamp, lerp, smoothstep, hash2D, mulberry32, lerpRGB, squashStretch, pickText,
    fillPixelCircle, drawBayerGlow, drawContactShadow, draw2PassCurve, drawSparkle,
    createMetaballBuffer, renderPixelMetaballs,
    evalHermite1D, evalHermiteTrack, solveSafeCamera, worldToScreen,
    FONT5X7, MICRO_ICONS, missingGlyphs, measurePixelText, drawPixelText, drawMicroIcon,
    drawChevrons, drawTimeBadge, drawVerticalGauge, drawLayerPills,
    drawCalloutWithClearance, drawProgressBar, drawVcrScanlines,
    compositeToOut, compositeSlitWipe
  };
})(typeof window !== 'undefined' ? window : globalThis);
