// Storage, automatic paper corner detection, perspective warp, CamScanner filters, signature and PDF.
const $ = (s) => document.querySelector(s),
  app = $('#app'),
  dlg = $('dialog');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

let docs = [],
  cur = null,
  pi = 0,
  folder = 'All',
  query = '',
  sortMode = 'newest',
  viewMode = 'list',
  db,
  quad,
  dl,
  timer;

dl = window.files;

const toast = (t) => {
  const el = $('#toast');
  if (!el) return;
  el.textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => (el.textContent = ''), 2600);
};

const store = () => db.transaction('d', 'readwrite').objectStore('d');
const keep = (d) => {
  if (!db || !d) return;
  d.updatedAt = Date.now();
  if (!d.createdAt) d.createdAt = parseInt(d.id.slice(0, -4), 36) || Date.now();
  try {
    store().put(d).onerror = () => toast('Couldn’t save on this device');
  } catch (e) {
    toast('Couldn’t save on this device');
  }
};
const drop = (d) => {
  docs = docs.filter((x) => x !== d);
  if (!db || !d) return;
  try {
    store().delete(d.id);
  } catch (e) {}
};

const load = (s) =>
  new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = no;
    i.src = s;
  });

const cv = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

const full = () => [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

function isFullQuad(q) {
  if (!q || q.length !== 4) return true;
  const f = full();
  for (let i = 0; i < 4; i++) {
    if (Math.abs(q[i][0] - f[i][0]) > 0.005 || Math.abs(q[i][1] - f[i][1]) > 0.005) return false;
  }
  return true;
}

// Check whether 4 normalized points form a valid non-self-intersecting convex quad
function isConvexQuad(pts) {
  if (!pts || pts.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i],
      b = pts[(i + 1) % 4],
      c = pts[(i + 2) % 4];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-5) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

// Order 4 points as [TL, TR, BR, BL]
function orderQuad(pts) {
  const sums = pts.map((p) => p[0] + p[1]);
  const diffs = pts.map((p) => p[0] - p[1]);
  const tl = pts[sums.indexOf(Math.min(...sums))];
  const br = pts[sums.indexOf(Math.max(...sums))];
  const tr = pts[diffs.indexOf(Math.max(...diffs))];
  const bl = pts[diffs.indexOf(Math.min(...diffs))];
  const unique = new Set([tl, tr, br, bl]);
  if (unique.size < 4) {
    // Fallback: sort by angle around centroid
    const cx = pts.reduce((s, p) => s + p[0], 0) / 4;
    const cy = pts.reduce((s, p) => s + p[1], 0) / 4;
    const sorted = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    // Rotate so TL (smallest x+y) is first
    let best = 0;
    for (let i = 1; i < 4; i++) if (sorted[i][0] + sorted[i][1] < sorted[best][0] + sorted[best][1]) best = i;
    return [sorted[best], sorted[(best + 1) % 4], sorted[(best + 2) % 4], sorted[(best + 3) % 4]];
  }
  return [tl, tr, br, bl];
}

// Monotone chain convex hull on 2D points [[x, y], ...]
function convexHull(points) {
  if (points.length <= 3) return points;
  const pts = points.slice().sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (let i = 0; i < pts.length; i++) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pts[i]) <= 0) lower.pop();
    lower.push(pts[i]);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pts[i]) <= 0) upper.pop();
    upper.push(pts[i]);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

// Reduce a convex polygon to 4 vertices by iteratively removing the vertex with smallest triangle area
function hullToQuad(hull) {
  if (hull.length < 4) return null;
  const poly = hull.slice();
  while (poly.length > 4) {
    let minArea = Infinity,
      minIdx = 0;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const prev = poly[(i - 1 + n) % n];
      const curr = poly[i];
      const next = poly[(i + 1) % n];
      const area = Math.abs(
        (prev[0] * (curr[1] - next[1]) + curr[0] * (next[1] - prev[1]) + next[0] * (prev[1] - curr[1])) * 0.5,
      );
      if (area < minArea) {
        minArea = area;
        minIdx = i;
      }
    }
    poly.splice(minIdx, 1);
  }
  return orderQuad(poly);
}

function quadArea(q) {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    a += q[i][0] * q[j][1] - q[j][0] * q[i][1];
  }
  return Math.abs(a) * 0.5;
}

function quadMinMaxAngles(q) {
  let minDeg = 180,
    maxDeg = 0;
  for (let i = 0; i < 4; i++) {
    const prev = q[(i + 3) % 4],
      curr = q[i],
      next = q[(i + 1) % 4];
    const v1x = prev[0] - curr[0],
      v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0],
      v2y = next[1] - curr[1];
    const d1 = Math.hypot(v1x, v1y),
      d2 = Math.hypot(v2x, v2y);
    if (d1 < 1e-4 || d2 < 1e-4) return { minDeg: 0, maxDeg: 180 };
    const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (d1 * d2)));
    const deg = (Math.acos(cos) * 180) / Math.PI;
    if (deg < minDeg) minDeg = deg;
    if (deg > maxDeg) maxDeg = deg;
  }
  return { minDeg, maxDeg };
}

// Reusable scratch canvas for real-time paper detection
const _detCv = cv(200, 200);
const _detCtx = _detCv.getContext('2d', { willReadFrequently: true });

/**
 * Automatic Paper Corner Detector (pure JS, ~12-25ms on 200px working frame).
 * Combines Edge-Contour Quad Detection and Adaptive Bright-Region Segmentation.
 * Returns { quad: [[x,y],...4] (normalized 0..1), detected: boolean, confidence: number }
 */
function detectPaperCorners(source) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh) return { quad: full(), detected: false, confidence: 0 };

  const MAX = 200;
  const scale = Math.min(1, MAX / Math.max(sw, sh));
  const W = Math.max(32, Math.round(sw * scale));
  const H = Math.max(32, Math.round(sh * scale));
  _detCv.width = W;
  _detCv.height = H;
  _detCtx.drawImage(source, 0, 0, W, H);

  const rgba = _detCtx.getImageData(0, 0, W, H).data;
  const N = W * H;
  const gray = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const p = i * 4;
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }

  // 3x3 Gaussian blur to suppress paper texture & camera noise
  const blur = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) {
    const row = y * W;
    for (let x = 1; x < W - 1; x++) {
      const i = row + x;
      blur[i] =
        (gray[i - W - 1] +
          gray[i - W] * 2 +
          gray[i - W + 1] +
          gray[i - 1] * 2 +
          gray[i] * 4 +
          gray[i + 1] * 2 +
          gray[i + W - 1] +
          gray[i + W] * 2 +
          gray[i + W + 1]) >>
        4;
    }
  }
  // Copy borders
  for (let x = 0; x < W; x++) {
    blur[x] = gray[x];
    blur[(H - 1) * W + x] = gray[(H - 1) * W + x];
  }
  for (let y = 0; y < H; y++) {
    blur[y * W] = gray[y * W];
    blur[y * W + W - 1] = gray[y * W + W - 1];
  }

  // Sobel gradient magnitude
  const mag = new Uint16Array(N);
  const hist = new Uint32Array(256);
  let maxMag = 1;
  for (let y = 1; y < H - 1; y++) {
    const row = y * W;
    for (let x = 1; x < W - 1; x++) {
      const i = row + x;
      const gx =
        -blur[i - W - 1] +
        blur[i - W + 1] -
        2 * blur[i - 1] +
        2 * blur[i + 1] -
        blur[i + W - 1] +
        blur[i + W + 1];
      const gy =
        -blur[i - W - 1] -
        2 * blur[i - W] -
        blur[i - W + 1] +
        blur[i + W - 1] +
        2 * blur[i + W] +
        blur[i + W + 1];
      const m = Math.min(255, (Math.abs(gx) + Math.abs(gy)) >> 2);
      mag[i] = m;
      hist[m]++;
      if (m > maxMag) maxMag = m;
    }
  }

  // Helper: evaluate & score a candidate quad in pixel coordinates
  const scoreQuad = (qPx) => {
    if (!qPx || qPx.length !== 4) return null;
    const area = quadArea(qPx);
    const areaRatio = area / N;
    if (areaRatio < 0.11 || areaRatio > 0.96) return null;

    const { minDeg, maxDeg } = quadMinMaxAngles(qPx);
    if (minDeg < 42 || maxDeg > 138) return null;

    // Sample gradient strength along the 4 edges (within +/- 1px normal)
    let edgeHits = 0,
      edgeSamples = 0,
      edgeMagSum = 0;
    let inLumSum = 0,
      outLumSum = 0,
      contrastSamples = 0;
    const cx = (qPx[0][0] + qPx[1][0] + qPx[2][0] + qPx[3][0]) * 0.25;
    const cy = (qPx[0][1] + qPx[1][1] + qPx[2][1] + qPx[3][1]) * 0.25;

    for (let e = 0; e < 4; e++) {
      const a = qPx[e],
        b = qPx[(e + 1) % 4];
      const dx = b[0] - a[0],
        dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < Math.min(W, H) * 0.14) return null;
      const steps = Math.max(12, Math.min(48, Math.round(len / 2)));
      // Outward normal
      let nx = -dy / len,
        ny = dx / len;
      const mx = (a[0] + b[0]) * 0.5,
        my = (a[1] + b[1]) * 0.5;
      if ((mx - cx) * nx + (my - cy) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }

      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const px = Math.round(a[0] + dx * t);
        const py = Math.round(a[1] + dy * t);
        if (px < 1 || px >= W - 1 || py < 1 || py >= H - 1) continue;
        // Max gradient in small 3x3 around sample point
        let localMax = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const r = (py + oy) * W + px;
          for (let ox = -1; ox <= 1; ox++) {
            const v = mag[r + ox];
            if (v > localMax) localMax = v;
          }
        }
        edgeMagSum += localMax;
        if (localMax >= 16) edgeHits++;
        edgeSamples++;

        // Inside vs outside brightness contrast
        const ix = Math.max(0, Math.min(W - 1, Math.round(px - nx * 4)));
        const iy = Math.max(0, Math.min(H - 1, Math.round(py - ny * 4)));
        const ox2 = Math.max(0, Math.min(W - 1, Math.round(px + nx * 4)));
        const oy2 = Math.max(0, Math.min(H - 1, Math.round(py + ny * 4)));
        inLumSum += blur[iy * W + ix];
        outLumSum += blur[oy2 * W + ox2];
        contrastSamples++;
      }
    }

    if (edgeSamples < 24) return null;
    const hitRatio = edgeHits / edgeSamples;
    const avgEdge = edgeMagSum / edgeSamples;
    const lumDiff = contrastSamples ? Math.abs(inLumSum - outLumSum) / contrastSamples : 0;
    const rectScore = 1 - Math.abs(90 - minDeg) / 90;

    // Combined score favoring strong edges, good area, rectangularity, and inside/outside contrast
    const score =
      hitRatio * 42 +
      Math.min(1, avgEdge / 45) * 28 +
      Math.min(1, lumDiff / 35) * 18 +
      rectScore * 12 +
      Math.min(0.85, areaRatio) * 10;

    if (hitRatio < 0.35 && lumDiff < 18) return null;
    return { qPx, score, areaRatio, hitRatio };
  };

  const candidates = [];

  // --- STRATEGY A: Edge-based largest contour convex hull ---
  // Pick 88th percentile gradient threshold
  let acc = 0,
    edgeThresh = 24;
  const targetCount = Math.floor(N * 0.88);
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= targetCount) {
      edgeThresh = Math.max(18, v);
      break;
    }
  }

  const edgeBin = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (mag[i] >= edgeThresh) edgeBin[i] = 1;

  // 1-pass 3x3 dilation to connect broken paper edges
  const dilated = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) {
    const row = y * W;
    for (let x = 1; x < W - 1; x++) {
      const i = row + x;
      if (
        edgeBin[i] ||
        edgeBin[i - 1] ||
        edgeBin[i + 1] ||
        edgeBin[i - W] ||
        edgeBin[i + W]
      ) {
        dilated[i] = 1;
      }
    }
  }

  // Extract connected components of edge pixels (BFS)
  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  const comps = [];
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const start = y * W + x;
      if (!dilated[start] || visited[start]) continue;
      let head = 0,
        tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      let minX = x,
        maxX = x,
        minY = y,
        maxY = y;
      const pts = [];
      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % W,
          cy = (idx / W) | 0;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if ((head & 1) === 1 || pts.length < 300) pts.push([cx, cy]);
        // 8-neighbors
        const n1 = idx - 1,
          n2 = idx + 1,
          n3 = idx - W,
          n4 = idx + W;
        if (cx > 1 && dilated[n1] && !visited[n1]) {
          visited[n1] = 1;
          queue[tail++] = n1;
        }
        if (cx < W - 2 && dilated[n2] && !visited[n2]) {
          visited[n2] = 1;
          queue[tail++] = n2;
        }
        if (cy > 1 && dilated[n3] && !visited[n3]) {
          visited[n3] = 1;
          queue[tail++] = n3;
        }
        if (cy < H - 2 && dilated[n4] && !visited[n4]) {
          visited[n4] = 1;
          queue[tail++] = n4;
        }
      }
      const bw = maxX - minX,
        bh = maxY - minY;
      if (tail >= 35 && bw > W * 0.2 && bh > H * 0.2) {
        comps.push({ pts, boxArea: bw * bh });
      }
    }
  }

  comps.sort((a, b) => b.boxArea - a.boxArea);
  for (let c = 0; c < Math.min(4, comps.length); c++) {
    const hull = convexHull(comps[c].pts);
    const q = hullToQuad(hull);
    const scored = scoreQuad(q);
    if (scored) candidates.push(scored);
  }

  // --- STRATEGY B: Otsu & Adaptive Bright Region Segmentation ---
  // Works great for white/cream paper on darker wood/desk/fabric backgrounds
  const lHist = new Uint32Array(256);
  let sumAll = 0;
  for (let i = 0; i < N; i++) {
    lHist[blur[i]]++;
    sumAll += blur[i];
  }
  // Otsu threshold
  let sumB = 0,
    wB = 0,
    maxVar = 0,
    otsu = 128;
  for (let t = 0; t < 256; t++) {
    wB += lHist[t];
    if (!wB) continue;
    const wF = N - wB;
    if (!wF) break;
    sumB += t * lHist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > maxVar) {
      maxVar = v;
      otsu = t;
    }
  }

  const mean = sumAll / N;
  const thresholds = [otsu, Math.min(240, Math.round(mean + 18))];
  for (const th of thresholds) {
    visited.fill(0);
    let bestPts = null,
      bestSize = 0;
    for (let y = 2; y < H - 2; y += 2) {
      for (let x = 2; x < W - 2; x += 2) {
        const start = y * W + x;
        if (blur[start] < th || visited[start]) continue;
        let head = 0,
          tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        const borderPts = [];
        while (head < tail) {
          const idx = queue[head++];
          const cx = idx % W,
            cy = (idx / W) | 0;
          let isEdge = false;
          const nb = [idx - 1, idx + 1, idx - W, idx + W];
          for (let k = 0; k < 4; k++) {
            const ni = nb[k];
            const nx = ni % W,
              ny = (ni / W) | 0;
            if (nx <= 0 || nx >= W - 1 || ny <= 0 || ny >= H - 1 || blur[ni] < th) {
              isEdge = true;
            } else if (!visited[ni]) {
              visited[ni] = 1;
              queue[tail++] = ni;
            }
          }
          if (isEdge) borderPts.push([cx, cy]);
        }
        if (tail > bestSize && tail > N * 0.11 && tail < N * 0.94) {
          bestSize = tail;
          bestPts = borderPts;
        }
      }
    }
    if (bestPts && bestPts.length >= 16) {
      const hull = convexHull(bestPts);
      const q = hullToQuad(hull);
      const scored = scoreQuad(q);
      if (scored) candidates.push(scored);
    }
  }

  if (!candidates.length) {
    return { quad: full(), detected: false, confidence: 0 };
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (best.score < 36) {
    return { quad: full(), detected: false, confidence: best.score / 100 };
  }

  const norm = best.qPx.map(([x, y]) => [
    Math.max(0, Math.min(1, x / (W - 1))),
    Math.max(0, Math.min(1, y / (H - 1))),
  ]);
  if (!isConvexQuad(norm)) {
    return { quad: full(), detected: false, confidence: 0 };
  }

  return {
    quad: norm,
    detected: true,
    confidence: Math.min(1, best.score / 100),
  };
}

function pick(cam, many, cb) {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = 'image/*';
  if (cam) i.capture = 'environment';
  i.multiple = many;
  i.onchange = () => {
    if (i.files && i.files.length) {
      cb([...i.files]).catch(() => toast('Couldn’t read that image. Try a JPG or PNG.'));
    }
  };
  i.click();
}

async function toPage(file, autoDetect = true) {
  const url = await new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = no;
    r.readAsDataURL(file);
  });
  const im = await load(url),
    k = Math.min(1, 2000 / Math.max(im.width, im.height)),
    c = cv(Math.round(im.width * k), Math.round(im.height * k));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  const src = c.toDataURL('image/jpeg', 0.92);
  let q = full(),
    detected = false;
  if (autoDetect) {
    const res = detectPaperCorners(c);
    if (res.detected) {
      q = res.quad;
      detected = true;
    }
  }
  const page = { src, out: src, base: src, q, rot: 0, f: 1, detected };
  await render(page);
  return page;
}

/**
 * CamScanner-style document filters:
 * 0: Original
 * 1: Magic Color (local illumination normalization -> crisp white paper + rich ink/color)
 * 2: Lighten (bright contrast boost)
 * 3: Grayscale (clean high-contrast gray)
 * 4: B&W (adaptive local threshold with noise suppression)
 */
function filter(D, W, H, f) {
  if (!f) return;

  if (f == 2) {
    // Lighten: crisp bright lift with gentle S-curve contrast
    for (let i = 0; i < D.length; i += 4) {
      D[i] = Math.min(255, Math.max(0, D[i] * 1.24 + 12));
      D[i + 1] = Math.min(255, Math.max(0, D[i + 1] * 1.24 + 12));
      D[i + 2] = Math.min(255, Math.max(0, D[i + 2] * 1.24 + 12));
    }
    return;
  }

  // Build grayscale + integral image for Magic Color (1), Grayscale (3), B&W (4)
  const N = W * H;
  const G = new Uint8Array(N);
  const n = W + 1;
  const I = new Float64Array(n * (H + 1));

  for (let y = 0; y < H; y++) {
    let s = 0;
    const row = y * W;
    const iRow = (y + 1) * n;
    const pRow = y * n;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const p = i * 4;
      const g = (D[p] * 77 + D[p + 1] * 150 + D[p + 2] * 29) >> 8;
      G[i] = g;
      s += g;
      I[iRow + x + 1] = I[pRow + x + 1] + s;
    }
  }

  if (f == 3) {
    // Grayscale with clean auto-levels
    for (let i = 0; i < N; i++) {
      const v = Math.min(255, Math.max(0, (G[i] - 14) * 1.15));
      const p = i * 4;
      D[p] = D[p + 1] = D[p + 2] = v;
    }
    return;
  }

  const r = Math.max(12, W >> 4);

  if (f == 1) {
    // Magic Color: divide by local background illumination so shadows vanish & paper turns crisp white,
    // while keeping text dark and colored stamps/highlights vibrant!
    for (let y = 0; y < H; y++) {
      const c = Math.max(0, y - r);
      const e = Math.min(H, y + r);
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const a = Math.max(0, x - r);
        const b = Math.min(W, x + r);
        const localMean = (I[e * n + b] - I[c * n + b] - I[e * n + a] + I[c * n + a]) / ((b - a) * (e - c));
        const p = (row + x) * 4;
        const g = G[row + x];
        // Normalize against local paper brightness
        const ref = Math.max(95, localMean * 1.06);
        const gain = 248 / ref;
        if (g > localMean * 0.92 && g > 110) {
          // Background paper: gently whiten while preserving subtle tint
          D[p] = Math.min(255, D[p] * gain * 1.04 + 6);
          D[p + 1] = Math.min(255, D[p + 1] * gain * 1.04 + 6);
          D[p + 2] = Math.min(255, D[p + 2] * gain * 1.04 + 6);
        } else {
          // Foreground text / ink: deepen contrast and boost saturation slightly
          const rC = D[p] * gain;
          const gC = D[p + 1] * gain;
          const bC = D[p + 2] * gain;
          const lum = rC * 0.3 + gC * 0.59 + bC * 0.11;
          const dark = Math.max(0, (lum - 18) * 0.92);
          const ratio = lum > 1 ? dark / lum : 0;
          D[p] = Math.min(255, Math.max(0, (rC - lum) * 1.25 + lum * ratio));
          D[p + 1] = Math.min(255, Math.max(0, (gC - lum) * 1.25 + lum * ratio));
          D[p + 2] = Math.min(255, Math.max(0, (bC - lum) * 1.25 + lum * ratio));
        }
      }
    }
    return;
  }

  // f == 4: Crisp B&W (adaptive threshold with noise floor)
  const rBW = Math.max(10, W >> 5);
  for (let y = 0; y < H; y++) {
    const c = Math.max(0, y - rBW);
    const e = Math.min(H, y + rBW);
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const a = Math.max(0, x - rBW);
      const b = Math.min(W, x + rBW);
      const mean = (I[e * n + b] - I[c * n + b] - I[e * n + a] + I[c * n + a]) / ((b - a) * (e - c));
      const i = row + x;
      const v = G[i] < mean * 0.87 - 6 ? 0 : 255;
      const p = i * 4;
      D[p] = D[p + 1] = D[p + 2] = v;
    }
  }
}

async function render(p) {
  const im = await load(p.src);
  const sw = im.width,
    sh = im.height;
  const sc = cv(sw, sh),
    sx = sc.getContext('2d');
  sx.drawImage(im, 0, 0);

  const q = isConvexQuad(p.q) ? p.q : full();
  const P = q.map(([x, y]) => [x * (sw - 1), y * (sh - 1)]);
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = P;
  const len = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]);
  let W = Math.round(Math.max(len(0, 1), len(3, 2))) || 1;
  let H = Math.round(Math.max(len(0, 3), len(1, 2))) || 1;

  // Cap output dimensions to avoid OOM on large scans
  const maxDim = Math.max(W, H);
  if (maxDim > 2000) {
    const s = 2000 / maxDim;
    W = Math.max(1, Math.round(W * s));
    H = Math.max(1, Math.round(H * s));
  }

  const c = cv(W, H),
    x = c.getContext('2d');

  if (isFullQuad(q)) {
    // Fast path: no perspective warp needed
    x.drawImage(sc, 0, 0, W, H);
  } else {
    // Projective perspective warp with bilinear interpolation + strict bounds clamping
    const a1 = x1 - x2,
      a2 = x3 - x2,
      b1 = y1 - y2,
      b2 = y3 - y2,
      s = x0 - x1 + x2 - x3,
      t = y0 - y1 + y2 - y3,
      den = a1 * b2 - a2 * b1 || 1;
    const g = (s * b2 - a2 * t) / den,
      h = (a1 * t - s * b1) / den;
    const ax = x1 - x0 + g * x1,
      bx = x3 - x0 + h * x3;
    const ay = y1 - y0 + g * y1,
      by = y3 - y0 + h * y3;

    const S = sx.getImageData(0, 0, sw, sh).data;
    const o = x.createImageData(W, H);
    const D = o.data;
    const maxX = sw - 1,
      maxY = sh - 1;

    for (let j = 0; j < H; j++) {
      const v = j / H;
      const hv = h * v + 1;
      const bxv = bx * v + x0;
      const byv = by * v + y0;
      const rowTo = j * W;
      for (let i = 0; i < W; i++) {
        const u = i / W;
        const k = g * u + hv;
        const invK = Math.abs(k) > 1e-6 ? 1 / k : 1;
        let fx = (ax * u + bxv) * invK;
        let fy = (ay * u + byv) * invK;
        if (fx < 0) fx = 0;
        else if (fx > maxX) fx = maxX;
        if (fy < 0) fy = 0;
        else if (fy > maxY) fy = maxY;

        const ix = fx | 0,
          iy = fy | 0;
        const ix1 = ix < maxX ? ix + 1 : maxX;
        const iy1 = iy < maxY ? iy + 1 : maxY;
        const dx = fx - ix,
          dy = fy - iy;
        const w00 = (1 - dx) * (1 - dy),
          w10 = dx * (1 - dy),
          w01 = (1 - dx) * dy,
          w11 = dx * dy;

        const i00 = (iy * sw + ix) * 4;
        const i10 = (iy * sw + ix1) * 4;
        const i01 = (iy1 * sw + ix) * 4;
        const i11 = (iy1 * sw + ix1) * 4;
        const to = (rowTo + i) * 4;

        D[to] = S[i00] * w00 + S[i10] * w10 + S[i01] * w01 + S[i11] * w11;
        D[to + 1] = S[i00 + 1] * w00 + S[i10 + 1] * w10 + S[i01 + 1] * w01 + S[i11 + 1] * w11;
        D[to + 2] = S[i00 + 2] * w00 + S[i10 + 2] * w10 + S[i01 + 2] * w01 + S[i11 + 2] * w11;
        D[to + 3] = 255;
      }
    }
    x.putImageData(o, 0, 0);
  }

  // Save a small cropped+rotated unfiltered thumbnail for accurate filter preview tiles
  const r = ((p.rot || 0) % 4 + 4) % 4;
  const tw = r % 2 ? H : W;
  const th = r % 2 ? W : H;
  const tk = Math.min(1, 160 / Math.max(tw, th));
  const thumbCv = cv(Math.max(1, Math.round(tw * tk)), Math.max(1, Math.round(th * tk)));
  const tz = thumbCv.getContext('2d');
  tz.translate(thumbCv.width / 2, thumbCv.height / 2);
  tz.rotate((r * Math.PI) / 2);
  tz.drawImage(c, (-W * tk) / 2, (-H * tk) / 2, W * tk, H * tk);
  p.base = thumbCv.toDataURL('image/jpeg', 0.72);

  // Apply selected document filter
  if (p.f) {
    const imgData = x.getImageData(0, 0, W, H);
    filter(imgData.data, W, H, p.f);
    x.putImageData(imgData, 0, 0);
  }

  // Rotate & apply signature / watermark
  const out = cv(tw, th),
    z = out.getContext('2d');
  z.translate(out.width / 2, out.height / 2);
  z.rotate((r * Math.PI) / 2);
  z.drawImage(c, -W / 2, -H / 2);
  z.setTransform(1, 0, 0, 1, 0, 0);

  if (p.sig) {
    const m = await load(p.sig.img),
      w = out.width * 0.34,
      hh = (w * m.height) / m.width;
    z.drawImage(m, p.sig.x * out.width - w / 2, p.sig.y * out.height - hh / 2, w, hh);
  }
  if (p.wm) {
    z.save();
    z.translate(out.width / 2, out.height / 2);
    z.rotate(-0.45);
    z.fillStyle = 'rgba(110, 118, 132, 0.36)';
    z.font = `700 ${Math.round(out.width / 10)}px system-ui, sans-serif`;
    z.textAlign = 'center';
    z.textBaseline = 'middle';
    z.fillText(p.wm, 0, 0, out.width * 0.9);
    z.restore();
  }
  p.out = out.toDataURL('image/jpeg', 0.86);
}

const redo = async () => {
  await render(cur.pages[pi]);
  keep(cur);
  pageView();
};

function modal(html, ok, label = 'OK', onCancel = null) {
  dlg.innerHTML = `${html}<div class="row"><button id="no" type="button">Cancel</button><button id="yes" type="button" class="pri">${label}</button></div>`;
  const finishCancel = () => {
    dlg.close();
    if (onCancel) onCancel();
  };
  $('#no').onclick = finishCancel;
  $('#yes').onclick = () => {
    dlg.close();
    ok();
  };
  dlg.oncancel = (e) => {
    e.preventDefault();
    finishCancel();
  };
  dlg.showModal();
  const inp = dlg.querySelector('input');
  if (inp) {
    inp.focus();
    inp.select();
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('#yes').click();
      }
    };
  }
}

const ask = (title, val, ok) =>
  modal(`<p class="dlg-title">${title}</p><input id="val" value="${esc(val)}">`, () => ok($('#val').value.trim()));

async function give(name, data) {
  if (!dl) return toast('Saving isn’t available in this view');
  try {
    await dl.save({ filename: name.replace(/[\\/:*?"<>|]/g, '-'), data });
  } catch (e) {
    toast('File not saved');
  }
}

function swap(n) {
  const a = cur.pages,
    j = pi + n;
  if (!a[j]) return;
  [a[pi], a[j]] = [a[j], a[pi]];
  pi = j;
  keep(cur);
  pageView();
}

const pageTools = {
  wm: () =>
    ask('Watermark text (leave empty to remove)', cur.pages[pi].wm || '', (t) => {
      cur.pages[pi].wm = t;
      redo();
    }),
  sign: () => {
    let used = false,
      drawing = false;
    const hasSig = !!cur.pages[pi].sig;
    modal(
      `<p class="dlg-title">Draw signature</p><p class="dlg-sub">Sign below, then tap anywhere on the page to position it.</p><canvas id="pad" width="520" height="220"></canvas><div class="pad-bar"><button type="button" id="clrPad">Clear</button>${hasSig ? '<button type="button" id="rmSig" class="danger-link">Remove existing</button>' : ''}</div>`,
      () => {
        if (used) {
          cur.pages[pi].sig = { img: $('#pad').toDataURL(), x: 0.7, y: 0.85 };
          redo();
        }
      },
      'Place',
    );
    const c = $('#pad'),
      x = c.getContext('2d');
    x.lineWidth = 4.5;
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.strokeStyle = '#14246b';
    const at = (e) => {
      const r = c.getBoundingClientRect();
      return [((e.clientX - r.left) * 520) / r.width, ((e.clientY - r.top) * 220) / r.height];
    };
    c.onpointerdown = (e) => {
      e.preventDefault();
      drawing = true;
      used = true;
      c.setPointerCapture(e.pointerId);
      const [px, py] = at(e);
      x.beginPath();
      x.moveTo(px, py);
      x.lineTo(px + 0.1, py + 0.1);
      x.stroke();
    };
    c.onpointermove = (e) => {
      if (!drawing) return;
      e.preventDefault();
      x.lineTo(...at(e));
      x.stroke();
    };
    c.onpointerup = c.onpointercancel = () => (drawing = false);
    $('#clrPad').onclick = () => {
      x.clearRect(0, 0, 520, 220);
      used = false;
    };
    const rm = $('#rmSig');
    if (rm) {
      rm.onclick = () => {
        dlg.close();
        cur.pages[pi].sig = null;
        redo();
      };
    }
  },
  jpg: () => {
    const s = atob(cur.pages[pi].out.split(',')[1]);
    give(
      `${cur.name} p${pi + 1}.jpg`,
      new Blob([Uint8Array.from(s, (c) => c.charCodeAt(0))], { type: 'image/jpeg' }),
    );
  },
  delpage: () =>
    modal(
      '<p class="dlg-title">Delete this page?</p><p class="dlg-sub">This action cannot be undone.</p>',
      () => {
        cur.pages.splice(pi, 1);
        if (cur.pages.length) {
          pi = Math.min(pi, cur.pages.length - 1);
          keep(cur);
          docView();
        } else {
          drop(cur);
          cur = null;
          home();
        }
      },
      'Delete',
    ),
  merge: () => {
    const o = docs.filter((d) => d !== cur);
    if (!o.length) return toast('Scan another document to merge');
    modal(
      `<p class="dlg-title">Merge document</p><p class="dlg-sub">Append all pages from:</p><select id="val">${o.map((d) => `<option value="${d.id}">${esc(d.name)} (${d.pages.length}p)</option>`).join('')}</select>`,
      () => {
        const d = docs.find((d) => d.id == $('#val').value);
        if (!d) return;
        cur.pages.push(...d.pages);
        keep(cur);
        drop(d);
        docView();
        toast('Documents merged');
      },
      'Merge',
    );
  },
  pdf: async () => {
    if (!window.jspdf) return toast('PDF tool didn’t load. Reload and retry.');
    toast('Generating PDF...');
    const id = cur.type == 'id';
    let P = null;
    for (const [i, p] of cur.pages.entries()) {
      const m = await load(p.out);
      const orient = !id && m.width > m.height ? 'l' : 'p';
      const pw = orient === 'l' ? 297 : 210;
      const ph = orient === 'l' ? 210 : 297;
      if (!P) {
        P = new jspdf.jsPDF({ orientation: orient, unit: 'mm', format: 'a4' });
      } else if (!id || i % 2 === 0) {
        P.addPage('a4', orient);
      }
      const k = id ? 85.6 / Math.max(m.width, m.height) : Math.min((pw - 12) / m.width, (ph - 12) / m.height);
      const w = m.width * k,
        h = m.height * k;
      P.addImage(p.out, 'JPEG', (pw - w) / 2, id ? (i % 2 ? 165 : 55) : (ph - h) / 2, w, h);
    }
    give(cur.name + '.pdf', P.output('blob'));
  },
};
