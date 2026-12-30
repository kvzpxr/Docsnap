// CamScanner-style screens, live auto-detect camera, crop confirmation & edge adjustment.
let here = home,
  stream = null,
  qrTimer = null,
  detectTimer = null,
  session = 0,
  mode = 'Single',
  taken = 0,
  lit = false,
  autoDetect = true,
  liveQuad = null,
  liveDetected = false,
  returnToDoc = false;

const tap = (a, i, label, v = '') =>
  `<button class="tool" type="button" data-a="${a}" data-v="${esc(v)}">${ICONS[i]}<span>${label}</span></button>`;
const ico = (a, i, label, v = '', cls = '') =>
  `<button class="ico-btn ${cls}" type="button" data-a="${a}" data-v="${esc(v)}" aria-label="${label}">${ICONS[i]}</button>`;
const find = (id) => docs.find((d) => d.id == id);
const clamp = (v) => Math.min(1, Math.max(0, v));

const TOOLS = [
  ['scan', 'camera', 'Smart Scan'],
  ['imp', 'images', 'Import'],
  ['id', 'id-card', 'ID Card'],
  ['qr', 'qr-code', 'QR Code'],
  ['tMerge', 'combine', 'Merge'],
  ['tSign', 'pen-line', 'Sign'],
  ['tMark', 'stamp', 'Watermark'],
  ['tPdf', 'file-down', 'Save PDF'],
];

const FILTERS = [
  { name: 'Original', cls: 'f0' },
  { name: 'Magic Color', cls: 'f1' },
  { name: 'Lighten', cls: 'f2' },
  { name: 'Grayscale', cls: 'f3' },
  { name: 'B&W', cls: 'f4' },
];

const grid = (list) => `<div class="tools">${list.map((t) => tap(...t)).join('')}</div>`;
const fab = () => `<button class="fab" type="button" data-a="scan" aria-label="Scan">${ICONS.camera}</button>`;

const nav = (on) =>
  `<nav class="nav">${[
    ['home', 'house', 'Home'],
    ['filesView', 'folder', 'Files'],
    ['toolsView', 'layout-grid', 'Tools'],
    ['settings', 'settings', 'Me'],
  ]
    .map(
      ([a, i, l], n) =>
        (n == 2 ? fab() : '') + tap(a, i, l).replace('class="tool"', `class="tool${a == on ? ' on' : ''}"`),
    )
    .join('')}</nav>`;

function docDate(d) {
  const ts = d.updatedAt || d.createdAt || parseInt(d.id.slice(0, -4), 36) || Date.now();
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function sortedDocs(list) {
  return [...list].sort((a, b) => {
    if (sortMode === 'name') return a.name.localeCompare(b.name);
    const ta = a.updatedAt || a.createdAt || parseInt(a.id.slice(0, -4), 36) || 0;
    const tb = b.updatedAt || b.createdAt || parseInt(b.id.slice(0, -4), 36) || 0;
    return tb - ta;
  });
}

const rows = (list, empty) => {
  const items = sortedDocs(list);
  if (!items.length) {
    return `<div class="empty-box"><div class="empty-ico">${ICONS.scan}</div><p>${empty}</p></div>`;
  }
  if (viewMode === 'grid') {
    return `<div class="doc-grid">${items
      .map((d) => {
        const thumb = d.pages?.[0]?.out || '';
        return `<div class="doc-card"><button class="card-open" type="button" data-a="open" data-v="${d.id}"><div class="thumb-wrap">${thumb ? `<img src="${thumb}" alt="">` : ''}<span class="pg-badge">${d.pages.length}</span></div><b>${esc(d.name)}</b><small>${docDate(d)}</small></button><div class="card-foot">${d.folder ? `<span class="tag">${esc(d.folder)}</span>` : '<span></span>'}${ico('menu', 'ellipsis-vertical', 'More', d.id)}</div></div>`;
      })
      .join('')}</div>`;
  }
  return items
    .map((d) => {
      const thumb = d.pages?.[0]?.out || '';
      return `<div class="item"><button class="open" type="button" data-a="open" data-v="${d.id}"><div class="thumb-wrap">${thumb ? `<img src="${thumb}" alt="">` : ''}<span class="pg-badge">${d.pages.length}</span></div><span class="meta"><b>${esc(d.name)}</b><small>${docDate(d)} · ${d.pages.length} ${d.pages.length === 1 ? 'page' : 'pages'}${d.folder ? ` · <span class="tag">${esc(d.folder)}</span>` : ''}</small></span></button>${ico('rowPdf', 'file-down', 'Save PDF', d.id)}${ico('menu', 'ellipsis-vertical', 'More', d.id)}</div>`;
    })
    .join('');
};

function show(screen, html, dark = false) {
  here = screen;
  session++;
  clearInterval(qrTimer);
  clearInterval(detectTimer);
  qrTimer = null;
  detectTimer = null;
  leaveCamera();
  document.body.classList.toggle('dark-screen', dark);
  dl?.setTheme?.(dark);
  app.innerHTML = html;
  scrollTo(0, 0);
}

function home() {
  cur = null;
  returnToDoc = false;
  show(
    home,
    `<header class="brand-head">
      <div class="brand"><span class="brand-mark">${ICONS.scan}</span><span>Docsnap</span></div>
      <div class="head-acts">
        ${ico('toggleSort', 'arrow-up-down', 'Sort documents')}
        ${ico('toggleView', viewMode === 'list' ? 'layout-grid' : 'list', 'Switch view')}
      </div>
    </header>
    <div class="search-wrap"><label class="search">${ICONS.search}<input id="find" type="search" placeholder="Search documents or folders"></label></div>
    <section class="tools-card">${grid([...TOOLS.slice(0, 7), ['toolsView', 'layout-grid', 'All Tools']])}</section>
    <div class="sec-head"><h2>Recent Docs</h2><span class="count">${docs.length}</span></div>
    <div id="list"></div>
    <button class="mini" type="button" data-a="imp" aria-label="Import images">${ICONS.images}</button>
    ${nav('home')}`,
  );
  const box = $('#find');
  box.value = query;
  box.oninput = () => {
    query = box.value;
    list();
  };
  list();
}

function list() {
  const q = query.trim().toLowerCase();
  $('#list').innerHTML = rows(
    docs.filter(
      (d) => d.name.toLowerCase().includes(q) || (d.folder && d.folder.toLowerCase().includes(q)),
    ),
    q ? 'No matching documents.' : 'No scans yet. Tap the green camera button to scan.',
  );
}

function filesView() {
  cur = null;
  const names = ['All', ...new Set(docs.map((d) => d.folder).filter(Boolean))];
  if (!names.includes(folder)) folder = 'All';
  show(
    filesView,
    `<header><h1>Files</h1><div class="head-acts">${ico('toggleSort', 'arrow-up-down', 'Sort')}${ico('toggleView', viewMode === 'list' ? 'layout-grid' : 'list', 'Switch view')}</div></header>
    <div class="chips">${names.map((f) => `<button type="button" class="${f == folder ? 'on' : ''}" data-a="folder" data-v="${esc(f)}">${ICONS.folder}${esc(f)}</button>`).join('')}</div>
    ${rows(
      docs.filter((d) => folder == 'All' || d.folder == folder),
      'No documents in this folder.',
    )}
    ${nav('filesView')}`,
  );
}

function toolsView() {
  cur = null;
  show(
    toolsView,
    `<header><h1>All Tools</h1></header>
    <section class="tools-card">${grid(TOOLS)}</section>
    <div class="tip-card">
      <div class="tip-ico">${ICONS.sparkles}</div>
      <div><b>Smart Auto-Crop</b><small>Docsnap automatically detects paper corners when you scan or import, then lets you confirm or fine-tune edges with a magnifying loupe.</small></div>
    </div>
    ${nav('toolsView')}`,
  );
}

function settings() {
  cur = null;
  const totalPages = docs.reduce((s, d) => s + (d.pages?.length || 0), 0);
  show(
    settings,
    `<header><h1>Settings</h1></header>
    <div class="card stat-grid">
      <div><b>${docs.length}</b><small>Documents</small></div>
      <div><b>${totalPages}</b><small>Total Pages</small></div>
    </div>
    <div class="card">
      <div class="set-row">
        <div><b>Auto-detect paper edges</b><small>Automatically detect & crop paper corners after capture</small></div>
        <button type="button" class="toggle ${autoDetect ? 'on' : ''}" data-a="toggleAuto">${autoDetect ? 'ON' : 'OFF'}</button>
      </div>
    </div>
    <p class="card muted">All scans stay privately on your device — no account or cloud required. Export important documents as PDF before uninstalling.</p>
    ${nav('settings')}`,
  );
}

function docView() {
  if (!cur) return home();
  returnToDoc = false;
  show(
    docView,
    `<header>${ico('home', 'chevron-left', 'Back')}<b class="title-tap" data-a="rename">${esc(cur.name)}</b>${ico('menu', 'ellipsis-vertical', 'More', cur.id)}</header>
    <div class="doc-subbar"><span>${cur.pages.length} ${cur.pages.length === 1 ? 'page' : 'pages'}${cur.type === 'id' ? ' · ID Card' : ''}</span><span>Tap a page to edit</span></div>
    <div class="pages">${cur.pages
      .map(
        (p, i) =>
          `<button class="pg-tile" type="button" data-a="page" data-v="${i}"><img src="${p.out}" alt="Page ${i + 1}"><span class="pg-num">${i + 1}</span></button>`,
      )
      .join('')}<button class="add" type="button" data-a="snap">${ICONS.plus}<span>Add page</span></button></div>
    <nav class="bar">${tap('more', 'images', 'Import')}${tap('snap', 'camera', 'Camera')}${tap('merge', 'combine', 'Merge')}<button class="next" type="button" data-a="pdf">${ICONS['file-down']}<span>PDF</span></button></nav>`,
  );
}

// Auto-Crop Confirmation View: shows the auto-cropped scan and asks whether user wants to confirm or adjust corners
function confirmCropView() {
  if (!cur || !cur.pages[pi]) return home();
  const p = cur.pages[pi];
  const badgeText = p.detected ? 'Paper corners auto-detected' : 'Full page selected';
  const promptSub = p.detected
    ? 'We automatically detected the paper edges and cropped it. Would you like to keep it or adjust the corners?'
    : 'Clear paper edges weren’t found automatically. Would you like to keep the full image or adjust the corners?';
  show(
    confirmCropView,
    `<header class="dark-head">${ico('retake', 'camera', 'Retake')}<b>Confirm Crop</b>${ico('cancelCrop', 'x', 'Close')}</header>
    <div class="studio-stage">
      <div class="detect-pill ${p.detected ? 'ok' : ''}">${p.detected ? ICONS.sparkles : ICONS.scan}<span>${badgeText}</span></div>
      <img class="view" src="${p.out}" alt="Auto-cropped preview">
    </div>
    <div class="confirm-sheet">
      <div class="confirm-copy">
        <b>Keep this auto-crop?</b>
        <small>${promptSub}</small>
      </div>
      <div class="confirm-btns">
        <button type="button" class="btn-outline" data-a="crop">${ICONS.crop}<span>Adjust Corners</span></button>
        <button type="button" class="btn-primary" data-a="confirmCrop">${ICONS.check}<span>Confirm</span></button>
      </div>
    </div>`,
    true,
  );
}

function pageView() {
  if (!cur || !cur.pages[pi]) return docView();
  const p = cur.pages[pi];
  const thumbSrc = p.base || p.out;
  show(
    pageView,
    `<header class="dark-head">${ico('back', 'chevron-left', 'Back')}<b>Page ${pi + 1} / ${cur.pages.length}</b><button type="button" class="done-pill" data-a="back">${ICONS.check}<span>Done</span></button></header>
    <div class="studio-stage">
      <img class="view" src="${p.out}" alt="Scanned page">
      ${p.sig ? '<div class="sig-hint">Tap image to move signature · <button type="button" data-a="rmSig">Remove</button></div>' : ''}
    </div>
    <div class="filters">${FILTERS.map(
      (fl, i) =>
        `<button type="button" class="${p.f == i ? 'on' : ''}" data-a="filter" data-v="${i}"><img class="${fl.cls}" src="${thumbSrc}" alt=""><span>${fl.name}</span></button>`,
    ).join('')}</div>
    <nav class="bar dark-bar">${tap('rot', 'rotate-cw', 'Rotate')}${tap('crop', 'crop', 'Crop')}${tap('sign', 'pen-line', 'Sign')}${tap('wm', 'stamp', 'Watermark')}${tap('jpg', 'image-down', 'Save JPG')}${tap('left', 'arrow-left', 'Earlier')}${tap('right', 'arrow-right', 'Later')}${tap('delpage', 'trash-2', 'Delete')}</nav>`,
    true,
  );
  $('.view').onclick = (e) => {
    if (!p.sig) return;
    const r = e.target.getBoundingClientRect();
    p.sig.x = clamp((e.clientX - r.left) / r.width);
    p.sig.y = clamp((e.clientY - r.top) / r.height);
    redo();
  };
}

// Interactive 4-corner & 4-edge adjustment with CamScanner magnifying loupe
async function cropView() {
  if (!cur || !cur.pages[pi]) return home();
  const p = cur.pages[pi],
    im = await load(p.src);
  quad = isConvexQuad(p.q) ? p.q.map((a) => [...a]) : full();
  if (isFullQuad(quad)) {
    const det = detectPaperCorners(im);
    quad = det.detected
      ? det.quad.map((a) => [...a])
      : [
          [0.06, 0.06],
          [0.94, 0.06],
          [0.94, 0.94],
          [0.06, 0.94],
        ];
  }
  show(
    cropView,
    `<header class="dark-head">${ico('page', 'chevron-left', 'Back', pi)}<b>Adjust Corners</b><span></span></header>
    <div class="studio-stage crop-stage"><canvas id="cropCv"></canvas></div>
    <nav class="bar dark-bar">${tap('retake', 'camera', 'Retake')}${tap('autoCrop', 'sparkles', 'Auto')}${tap('whole', 'maximize', 'Full')}<button type="button" class="next" data-a="cropped">${ICONS.check}<span>Apply</span></button></nav>`,
    true,
  );
  const c = $('#cropCv'),
    x = c.getContext('2d');
  c.width = im.width;
  c.height = im.height;
  let on = -1,
    last = null;

  const handles = () => [
    ...quad,
    ...quad.map((a, i) => [(a[0] + quad[(i + 1) % 4][0]) / 2, (a[1] + quad[(i + 1) % 4][1]) / 2]),
  ];

  const draw = () => {
    const W = c.width,
      H = c.height,
      s = Math.max(W, H);
    x.clearRect(0, 0, W, H);
    x.drawImage(im, 0, 0);

    // Dim area outside the selected paper quad
    x.save();
    x.fillStyle = 'rgba(0, 0, 0, 0.52)';
    x.beginPath();
    x.rect(0, 0, W, H);
    x.moveTo(quad[0][0] * W, quad[0][1] * H);
    for (let i = 1; i < 4; i++) x.lineTo(quad[i][0] * W, quad[i][1] * H);
    x.closePath();
    x.fill('evenodd');
    x.restore();

    // Teal CamScanner border
    x.strokeStyle = '#19B596';
    x.lineWidth = Math.max(3, s / 160);
    x.beginPath();
    quad.forEach(([a, b], idx) => (idx ? x.lineTo(a * W, b * H) : x.moveTo(a * W, b * H)));
    x.closePath();
    x.stroke();

    // Draw handles (4 large circles for corners, 4 smaller pills/circles for edge midpoints)
    const hs = handles();
    hs.forEach(([a, b], idx) => {
      const cx = a * W,
        cy = b * H;
      const rad = idx < 4 ? Math.max(14, s / 36) : Math.max(9, s / 54);
      x.beginPath();
      x.arc(cx, cy, rad, 0, Math.PI * 2);
      x.fillStyle = idx === on ? '#19B596' : 'rgba(255,255,255,0.92)';
      x.fill();
      x.lineWidth = Math.max(3, s / 180);
      x.strokeStyle = idx === on ? '#ffffff' : '#19B596';
      x.stroke();
    });

    // CamScanner Magnifying Loupe while dragging a handle
    if (on >= 0) {
      const [hx, hy] = hs[on];
      const px = hx * W,
        py = hy * H;
      const lRad = Math.min(W, H) * 0.17;
      // Place loupe in top-left or top-right opposite the handle so finger never blocks it
      const lx = hx < 0.5 ? W - lRad - s * 0.03 : lRad + s * 0.03;
      const ly = lRad + s * 0.03;
      const zoom = 2.4;
      const srcR = lRad / zoom;

      x.save();
      x.beginPath();
      x.arc(lx, ly, lRad, 0, Math.PI * 2);
      x.clip();
      x.fillStyle = '#0e1116';
      x.fillRect(lx - lRad, ly - lRad, lRad * 2, lRad * 2);
      x.drawImage(im, px - srcR, py - srcR, srcR * 2, srcR * 2, lx - lRad, ly - lRad, lRad * 2, lRad * 2);

      // Crosshair inside loupe
      x.strokeStyle = '#19B596';
      x.lineWidth = Math.max(2, s / 260);
      x.beginPath();
      x.moveTo(lx - lRad * 0.45, ly);
      x.lineTo(lx + lRad * 0.45, ly);
      x.moveTo(lx, ly - lRad * 0.45);
      x.lineTo(lx, ly + lRad * 0.45);
      x.stroke();
      x.restore();

      // Loupe ring border
      x.beginPath();
      x.arc(lx, ly, lRad, 0, Math.PI * 2);
      x.lineWidth = Math.max(4, s / 150);
      x.strokeStyle = '#19B596';
      x.stroke();
    }
  };

  const pos = (e) => {
    const r = c.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  };

  c.onpointerdown = (e) => {
    e.preventDefault();
    last = pos(e);
    const d = handles().map((h) => Math.hypot((h[0] - last[0]) * c.width, (h[1] - last[1]) * c.height));
    on = d.indexOf(Math.min(...d));
    c.setPointerCapture(e.pointerId);
    draw();
  };

  c.onpointermove = (e) => {
    if (on < 0) return;
    e.preventDefault();
    const m = pos(e),
      dx = m[0] - last[0],
      dy = m[1] - last[1];
    last = m;
    const next = quad.map((pt) => [...pt]);
    for (const i of on < 4 ? [on] : [on - 4, (on - 3) % 4]) {
      next[i] = [clamp(next[i][0] + dx), clamp(next[i][1] + dy)];
    }
    if (isConvexQuad(next)) quad = next;
    draw();
  };

  c.onpointerup = c.onpointercancel = () => {
    on = -1;
    draw();
  };

  // Expose re-detect helper for the "Auto" button
  cropView._redetect = () => {
    const det = detectPaperCorners(im);
    if (det.detected) {
      quad = det.quad.map((a) => [...a]);
      draw();
      toast('Corners auto-detected');
    } else {
      toast('No clear paper edges found');
    }
  };

  draw();
}

// Live CamScanner Camera
function camera(m = 'Single', fromDoc = false) {
  mode = m;
  taken = 0;
  lit = false;
  liveQuad = null;
  liveDetected = false;
  returnToDoc = fromDoc;

  show(
    camera,
    `<div class="cam">
      <header class="cam-head">
        ${ico('camClose', 'x', 'Close')}
        <button type="button" class="auto-pill ${autoDetect ? 'on' : ''}" data-a="camAuto">${ICONS.sparkles}<span>Auto ${autoDetect ? 'ON' : 'OFF'}</span></button>
        ${ico('flash', 'zap', 'Flash', '', 'flash-btn')}
      </header>
      <div class="lens">
        <video autoplay muted playsinline></video>
        <canvas class="overlay"></canvas>
        <div class="frame-guide"></div>
        <p id="hint">${modeHint(m)}</p>
      </div>
      <div class="modes">${['Single', 'Batch', 'ID card', 'QR code']
        .map((n) => `<button type="button" class="${n == m ? 'on' : ''}" data-a="mode" data-v="${n}">${n}</button>`)
        .join('')}</div>
      <div class="shoot">
        ${tap('gallery', 'images', 'Import')}
        <button class="shutter" type="button" data-a="shoot" aria-label="Take photo"></button>
        <button class="done" type="button" data-a="done" aria-label="Finish"></button>
      </div>
    </div>`,
    true,
  );
  badge();
  startStream();
  startCameraLoops();
}

function modeHint(m) {
  if (m === 'ID card') return 'Align front side of ID card';
  if (m === 'QR code') return 'Point camera at a QR code';
  if (m === 'Batch') return 'Batch mode · Auto-crops each page';
  return autoDetect ? 'Point at paper to auto-detect corners' : 'Align document inside frame';
}

function startCameraLoops() {
  clearInterval(qrTimer);
  clearInterval(detectTimer);
  qrTimer = null;
  detectTimer = null;

  if (mode === 'QR code') {
    clearOverlay();
    qrTimer = setInterval(() => {
      const v = $('video');
      if (v?.videoWidth && !dlg.open) readQR(v, v.videoWidth, v.videoHeight);
    }, 320);
  } else {
    detectTimer = setInterval(runLiveDetect, 220);
  }
}

function clearOverlay() {
  const ov = $('.overlay');
  if (!ov) return;
  const ctx = ov.getContext('2d');
  ctx.clearRect(0, 0, ov.width, ov.height);
}

function runLiveDetect() {
  const v = $('video'),
    ov = $('.overlay');
  if (!v || !ov || !v.videoWidth || dlg.open) return;

  const rect = ov.getBoundingClientRect();
  const cw = Math.round(rect.width),
    ch = Math.round(rect.height);
  if (!cw || !ch) return;
  if (ov.width !== cw || ov.height !== ch) {
    ov.width = cw;
    ov.height = ch;
  }
  const ctx = ov.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);

  if (!autoDetect || mode === 'QR code') {
    liveDetected = false;
    return;
  }

  const res = detectPaperCorners(v);
  if (res.detected) {
    // Smooth exponential moving average so the overlay glides smoothly
    if (liveQuad) {
      liveQuad = liveQuad.map((pt, i) => [pt[0] * 0.55 + res.quad[i][0] * 0.45, pt[1] * 0.55 + res.quad[i][1] * 0.45]);
    } else {
      liveQuad = res.quad;
    }
    liveDetected = true;
  } else {
    liveDetected = false;
    liveQuad = null;
  }

  const hint = $('#hint');
  if (hint && mode !== 'ID card') {
    hint.textContent = liveDetected ? 'Document detected · Tap shutter to crop' : modeHint(mode);
    hint.classList.toggle('detected', liveDetected);
  }

  if (!liveQuad) return;

  // Map normalized video coordinates to rendered object-fit:contain rectangle
  const vr = v.videoWidth / v.videoHeight;
  const cr = cw / ch;
  let dw, dh, ox, oy;
  if (vr > cr) {
    dw = cw;
    dh = cw / vr;
    ox = 0;
    oy = (ch - dh) / 2;
  } else {
    dh = ch;
    dw = ch * vr;
    ox = (cw - dw) / 2;
    oy = 0;
  }

  const pts = liveQuad.map(([nx, ny]) => [ox + nx * dw, oy + ny * dh]);

  ctx.save();
  ctx.fillStyle = 'rgba(25, 181, 150, 0.16)';
  ctx.strokeStyle = '#19B596';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing corner dots
  pts.forEach(([px, py]) => {
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#19B596';
    ctx.stroke();
  });
  ctx.restore();
}

async function startStream() {
  const run = session;
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1440 } },
    });
    if (run != session) return s.getTracks().forEach((t) => t.stop());
    stream = s;
    const v = $('video');
    if (v) v.srcObject = s;
  } catch (e) {
    if (run == session && $('#hint')) {
      $('#hint').textContent =
        'No camera preview. Allow camera access, or tap the shutter to use your camera app.';
    }
  }
}

function leaveCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

function resumeCamera() {
  if ($('.cam') && !stream) startStream();
}

function badge() {
  const el = $('.done');
  if (!el) return;
  if (cur?.pages.length) {
    el.innerHTML = `<img src="${cur.pages.at(-1).out}" alt=""><span>${cur.pages.length} ✓</span>`;
  } else {
    el.innerHTML = '';
  }
}

function addPages(pages) {
  if (!cur) {
    const card = mode == 'ID card';
    const now = Date.now();
    cur = {
      id: uid(),
      name: (card ? 'ID Card ' : 'Docsnap ') + new Date(now).toLocaleDateString(),
      folder: '',
      type: card ? 'id' : 'doc',
      createdAt: now,
      updatedAt: now,
      pages: [],
    };
    docs.unshift(cur);
  }
  pi = cur.pages.length;
  cur.pages.push(...pages);
  keep(cur);
}

async function take(files) {
  if (!files.length) return;
  if (mode == 'QR code') {
    const p = await toPage(files[0], false);
    const im = await load(p.src);
    return readQR(im, im.width, im.height) || toast('No QR code found');
  }
  toast(files.length > 1 ? `Auto-cropping ${files.length} pages...` : 'Detecting paper corners...');
  const pages = [];
  for (const f of files) pages.push(await toPage(f, autoDetect));
  addPages(pages);
  if (pages.length === 1) {
    confirmCropView();
  } else {
    docView();
    toast(`${pages.length} pages auto-cropped`);
  }
}

async function shoot() {
  const v = $('video');
  if (!v || !v.videoWidth) return pick(true, false, take);
  if (mode == 'QR code') return readQR(v, v.videoWidth, v.videoHeight) || toast('No QR code found');

  const btn = $('.shutter');
  if (btn) {
    btn.classList.add('snap-pulse');
    setTimeout(() => btn.classList.remove('snap-pulse'), 180);
  }

  const c = cv(v.videoWidth, v.videoHeight);
  c.getContext('2d').drawImage(v, 0, 0);
  const src = c.toDataURL('image/jpeg', 0.92);

  let q = full(),
    detected = false;
  if (autoDetect) {
    const res = detectPaperCorners(c);
    if (res.detected) {
      q = res.quad;
      detected = true;
    } else if (liveDetected && liveQuad && isConvexQuad(liveQuad)) {
      q = liveQuad.map((pt) => [...pt]);
      detected = true;
    }
  }

  const page = { src, out: src, base: src, q, rot: 0, f: 1, detected };
  await render(page);
  addPages([page]);
  taken++;

  if (mode == 'Single') return confirmCropView();
  if (mode == 'ID card' && taken >= 2) {
    toast('ID card front & back auto-cropped');
    return docView();
  }
  if (mode == 'ID card') {
    const hint = $('#hint');
    if (hint) hint.textContent = 'Front saved · Now align back side';
  } else {
    toast(detected ? `Page ${cur.pages.length} auto-cropped` : `Page ${cur.pages.length} captured`);
  }
  badge();
}

function readQR(source, w, h) {
  // Downscale to max 640px for fast, lag-free QR decoding
  const scale = Math.min(1, 640 / Math.max(w, h));
  const dw = Math.max(1, Math.round(w * scale));
  const dh = Math.max(1, Math.round(h * scale));
  const c = cv(dw, dh),
    x = c.getContext('2d');
  x.drawImage(source, 0, 0, dw, dh);
  const r = window.jsQR && jsQR(x.getImageData(0, 0, dw, dh).data, dw, dh);
  if (r) {
    clearInterval(qrTimer);
    qrTimer = null;
    const isUrl = /^https?:\/\//i.test(r.data);
    modal(
      `<p class="dlg-title">QR Code Found</p><p class="qr-res">${esc(r.data)}</p>${isUrl ? `<p class="dlg-sub"><a class="qr-link" href="${esc(r.data)}" target="_blank" rel="noopener">Open link</a></p>` : ''}`,
      async () => {
        const ok = await dl.copy(r.data);
        toast(ok ? 'Copied to clipboard' : 'Couldn’t copy');
        if ($('.cam') && mode === 'QR code') startCameraLoops();
      },
      'Copy',
      () => {
        if ($('.cam') && mode === 'QR code') startCameraLoops();
      },
    );
  }
  return r;
}

function choose(then) {
  if (!docs.length) return toast('Scan a document first');
  modal(
    `<p class="dlg-title">Choose a document</p><select id="val">${sortedDocs(docs)
      .map((d) => `<option value="${d.id}">${esc(d.name)}</option>`)
      .join('')}</select>`,
    () => {
      cur = find($('#val').value);
      if (!cur) return;
      pi = 0;
      then();
    },
    'Next',
  );
}

const A = {
  ...pageTools,
  home,
  filesView,
  toolsView,
  settings,
  shoot,
  toggleView: () => {
    viewMode = viewMode === 'list' ? 'grid' : 'list';
    here();
  },
  toggleSort: () => {
    sortMode = sortMode === 'newest' ? 'name' : 'newest';
    toast(sortMode === 'newest' ? 'Sorted by newest' : 'Sorted by name');
    here();
  },
  toggleAuto: () => {
    autoDetect = !autoDetect;
    settings();
  },
  camAuto: () => {
    autoDetect = !autoDetect;
    const btn = $('.auto-pill');
    if (btn) {
      btn.classList.toggle('on', autoDetect);
      btn.querySelector('span').textContent = `Auto ${autoDetect ? 'ON' : 'OFF'}`;
    }
    if (!autoDetect) {
      liveQuad = null;
      liveDetected = false;
      clearOverlay();
    }
    const hint = $('#hint');
    if (hint) {
      hint.textContent = modeHint(mode);
      hint.classList.remove('detected');
    }
  },
  camClose: () => {
    if (returnToDoc && cur && cur.pages.length) docView();
    else home();
  },
  scan: () => {
    cur = null;
    camera('Single', false);
  },
  id: () => {
    cur = null;
    camera('ID card', false);
  },
  qr: () => {
    cur = null;
    camera('QR code', false);
  },
  imp: () => {
    cur = null;
    mode = 'Single';
    pick(false, true, take);
  },
  snap: () => camera('Batch', true),
  more: () => {
    mode = 'Single';
    pick(false, true, take);
  },
  gallery: () => pick(false, true, take),
  mode: (m) => {
    if (m === mode) return;
    mode = m;
    taken = 0;
    liveQuad = null;
    liveDetected = false;
    document.querySelectorAll('.modes button').forEach((b) => b.classList.toggle('on', b.dataset.v === m));
    const hint = $('#hint');
    if (hint) {
      hint.textContent = modeHint(m);
      hint.classList.remove('detected');
    }
    startCameraLoops();
  },
  done: () => cur && cur.pages.length && docView(),
  flash: () => {
    const track = stream?.getVideoTracks?.()[0];
    if (!track) return toast('Flash isn’t available');
    const next = !lit;
    track
      .applyConstraints({ advanced: [{ torch: next }] })
      .then(() => {
        lit = next;
        $('.flash-btn')?.classList.toggle('lit', lit);
      })
      .catch(() => toast('Flash isn’t available'));
  },
  open: (id) => {
    cur = find(id);
    docView();
  },
  folder: (f) => {
    folder = f;
    filesView();
  },
  page: (i) => {
    pi = +i;
    pageView();
  },
  back: docView,
  confirmCrop: () => pageView(),
  cancelCrop: () => (cur && cur.pages.length ? docView() : home()),
  crop: cropView,
  autoCrop: () => cropView._redetect && cropView._redetect(),
  retake: () => {
    if (cur && cur.pages[pi]) {
      cur.pages.splice(pi, 1);
      if (cur.pages.length) keep(cur);
      else {
        drop(cur);
        cur = null;
      }
    }
    camera(mode === 'ID card' ? 'ID card' : 'Single', !!cur);
  },
  whole: () => {
    quad = full();
    A.cropped();
  },
  cropped: () => {
    cur.pages[pi].q = quad;
    redo();
  },
  filter: (i) => {
    cur.pages[pi].f = +i;
    redo();
  },
  rot: () => {
    cur.pages[pi].rot = ((cur.pages[pi].rot || 0) + 1) % 4;
    redo();
  },
  rmSig: () => {
    cur.pages[pi].sig = null;
    redo();
  },
  left: () => swap(-1),
  right: () => swap(1),
  rowPdf: (id) => {
    cur = find(id);
    A.pdf();
  },
  menu: (id) => {
    cur = find(id);
    if (!cur) return;
    modal(
      `<p class="dlg-title">${esc(cur.name)}</p><div class="menu">${tap('rename', 'pen-line', 'Rename')}${tap('move', 'folder', 'Folder')}${tap('del', 'trash-2', 'Delete')}</div>`,
      () => {},
      'Done',
    );
  },
  rename: () =>
    ask('Document name', cur.name, (t) => {
      if (t) {
        cur.name = t;
        keep(cur);
        here();
      }
    }),
  move: () =>
    ask('Folder name (leave empty for none)', cur.folder || '', (t) => {
      cur.folder = t;
      keep(cur);
      here();
    }),
  del: () =>
    modal(
      '<p class="dlg-title">Delete this document?</p><p class="dlg-sub">All pages in this document will be permanently removed.</p>',
      () => {
        drop(cur);
        cur = null;
        here == docView ? home() : here();
      },
      'Delete',
    ),
  tMerge: () =>
    choose(() => {
      docView();
      A.merge();
    }),
  tSign: () =>
    choose(() => {
      pageView();
      A.sign();
    }),
  tMark: () =>
    choose(() => {
      pageView();
      A.wm();
    }),
  tPdf: () => choose(A.pdf),
};

document.onclick = (e) => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  if (b.closest('dialog')) dlg.close();
  A[b.dataset.a]?.(b.dataset.v);
};

home();

try {
  const req = indexedDB.open('docsnap', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('d', { keyPath: 'id' });
  req.onsuccess = () => {
    db = req.result;
    store().getAll().onsuccess = (e) => {
      docs = e.target.result || [];
      home();
    };
  };
  req.onerror = () => toast('This browser won’t keep your scans');
} catch (e) {
  toast('This browser won’t keep your scans');
}
