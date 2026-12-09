/* GelFig app: wires the analysis core to the page. */
(function () {
  'use strict';
  const A = window.GelAnalysis, F = window.GelFigure, SY = window.GelSynth;
  const $ = id => document.getElementById(id);
  const SVGNS = 'http://www.w3.org/2000/svg';
  const MAX_SIDE = 2400;

  const st = {
    source: null, rotate: 0, crop: null, cropMode: false, cropDraft: null,
    work: null, W: 0, H: 0, signal: null, polarity: 'dark-bands',
    lanes: [], labels: [], selected: 0,
    ladderIndex: 0, preset: 'bio-rad-precision-plus', custom: '',
    sensitivity: 0.5, method: 'point-to-point', result: null,
    targetName: '', targetKDa: null, showBars: true, barRef: 1,
    title: '', labelAngle: 45, grayscale: true, black: 0, white: 255, gamma: 1,
    view: 'analysis', allLanes: false, k: 1, figCache: null,
  };

  // ---------- helpers ----------
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function el(tag, attrs, text) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function laneName(i) { return st.labels[i] || `Lane ${i + 1}`; }

  // ---------- removing misread bands ----------
  // A removal is stored as the band's row on the lane itself, so it follows the
  // lane when lanes are moved, added or deleted, and survives a change of band
  // sensitivity or ladder. Removed bands count towards neither % of lane nor the
  // ladder fit.
  function removeBand(laneIndex, b) {
    const lane = st.lanes[laneIndex];
    lane.removed = (lane.removed || []).concat(b.y);
    analyse(); renderAll();
    toast(`Removed a band from lane ${laneIndex + 1}. Restore it from the band table.`);
  }
  function restoreBand(laneIndex, b) {
    const lane = st.lanes[laneIndex];
    lane.removed = (lane.removed || []).filter(r => !A.isRemoved(b, [r]));
    analyse(); renderAll();
    toast(`Restored the band in lane ${laneIndex + 1}.`);
  }
  function restoreAll() {
    const n = st.lanes.reduce((s, l) => s + (l.removed ? l.removed.length : 0), 0);
    if (!n) return toast('No bands have been removed.');
    for (const l of st.lanes) l.removed = [];
    analyse(); renderAll();
    toast(`Restored ${n} removed band${n === 1 ? '' : 's'}.`);
  }
  function removedCount() {
    return st.result ? st.result.lanes.reduce((s, L) => s + L.removed.length, 0) : 0;
  }
  function ladderSizes() {
    if (st.preset === 'custom') {
      const v = st.custom.split(/[,\s;]+/).map(Number).filter(x => x > 0);
      return v.length >= 2 ? v : null;
    }
    return A.LADDERS[st.preset].sizes;
  }

  // ---------- image pipeline ----------
  function canvasFrom(img, w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return c;
  }

  function edgeColour(c) {
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const vals = [];
    const step = Math.max(1, Math.floor(c.width / 50));
    for (let x = 0; x < c.width; x += step) {
      for (const y of [0, c.height - 1]) {
        const p = (y * c.width + x) * 4;
        vals.push([d[p], d[p + 1], d[p + 2]]);
      }
    }
    const med = i => A.median(vals.map(v => v[i]));
    return `rgb(${med(0)},${med(1)},${med(2)})`;
  }

  function rotatedSource() {
    const s = st.source;
    if (!st.rotate) return s;
    const c = document.createElement('canvas');
    c.width = s.width; c.height = s.height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = edgeColour(s);
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((st.rotate * Math.PI) / 180);
    ctx.drawImage(s, -s.width / 2, -s.height / 2);
    return c;
  }

  function buildWork() {
    const rs = rotatedSource();
    st.rotated = rs;
    let c = rs;
    if (st.crop) {
      const { x, y, w, h } = st.crop;
      c = document.createElement('canvas');
      c.width = Math.max(8, Math.round(w)); c.height = Math.max(8, Math.round(h));
      c.getContext('2d').drawImage(rs, x, y, w, h, 0, 0, c.width, c.height);
    }
    st.work = c;
    st.W = c.width; st.H = c.height;
    const data = c.getContext('2d').getImageData(0, 0, st.W, st.H).data;
    const gray = A.toGray(data, st.W, st.H);
    const mode = $('polarity').value;
    st.polarity = mode === 'auto' ? A.detectPolarity(gray) : mode;
    st.signal = A.toSignal(gray, st.polarity);
    st.figCache = null;
  }

  function detect() {
    if (!st.signal) return;
    const count = parseInt($('lane-count').value, 10);
    const res = A.detectLanes(st.signal, st.W, st.H, count > 0 ? { count } : {});
    // a lane found again in about the same place keeps the bands removed from it
    for (const l of res.lanes) {
      const old = st.lanes.find(o => o.removed && o.removed.length && Math.abs(o.x - l.x) < l.width / 2);
      if (old) l.removed = old.removed.slice();
    }
    st.lanes = res.lanes;
    if (!st.lanes.length) toast('No lanes found. Set the lane count, or double-click the gel to add lanes.');
    syncLaneLabels();
    const w = st.lanes.length ? st.lanes[0].width : 40;
    $('lane-width').max = Math.max(20, Math.round(st.W / 2));
    $('lane-width').value = w;
    $('lane-width-out').textContent = `${w} px`;
    st.selected = Math.min(st.selected, Math.max(0, st.lanes.length - 1));
    st.ladderIndex = Math.min(st.ladderIndex, Math.max(0, st.lanes.length - 1));
    if (st.barRef === st.ladderIndex || st.barRef >= st.lanes.length) st.barRef = st.ladderIndex === 0 ? 1 : 0;
  }

  // Fill in labels for new lanes but never drop existing ones: a crop that hides
  // lanes should not erase their names when the crop is reset.
  function syncLaneLabels() {
    for (let i = 0; i < st.lanes.length; i++) {
      if (st.labels[i] == null || st.labels[i] === '') st.labels[i] = i === st.ladderIndex ? 'M' : String(i > st.ladderIndex ? i : i + 1);
    }
  }

  function analyse() {
    if (!st.signal || !st.lanes.length) { st.result = null; return; }
    st.result = A.analyse(st.signal, st.W, st.H, {
      lanes: st.lanes, ladderIndex: st.ladderIndex, ladderSizes: ladderSizes(),
      sensitivity: st.sensitivity, method: st.method,
    });
  }

  function comparison() {
    const r = st.result;
    if (!r || !r.calibration || !r.calibration.ok || !(st.targetKDa > 0)) return null;
    const rows = A.compareAtSize(r, st.targetKDa, 0.12, st.ladderIndex);
    const ref = rows[st.barRef] && rows[st.barRef].volume != null ? rows[st.barRef] : rows.find(x => x.volume != null);
    for (const x of rows) x.relative = x.volume != null && ref ? x.volume / ref.volume : null;
    return { rows, refLane: ref ? ref.lane : null };
  }

  function setSource(canvas, preset) {
    st.source = canvas;
    st.rotate = 0; st.crop = null; st.cropMode = false;
    $('rotate').value = 0; $('rotate-out').textContent = '0.0°';
    $('crop').setAttribute('aria-pressed', 'false');
    st.labels = preset && preset.labels ? preset.labels.slice() : [];
    st.ladderIndex = 0; st.selected = 0;
    if (preset && preset.ladderPreset) { st.preset = preset.ladderPreset; $('ladder-preset').value = st.preset; }
    if (preset && preset.targetKDa) {
      st.targetKDa = preset.targetKDa; $('target-kda').value = preset.targetKDa;
      st.targetName = preset.targetName || ''; $('target-name').value = st.targetName;
    }
    st.barRef = preset && preset.barRef != null ? preset.barRef : 1;
    $('lane-count').value = '';
    $('empty').hidden = true;
    buildWork();
    detect();
    analyse();
    renderAll();
  }

  function loadBlob(blob) {
    if (!blob || !/^image\//.test(blob.type)) { toast('That file is not an image. Use PNG, JPEG or WebP.'); return; }
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const c = canvasFrom(img, Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale));
      URL.revokeObjectURL(url);
      setSource(c, null);
      if (scale < 1) toast(`Large image scaled to ${c.width} × ${c.height} px for analysis.`);
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast('This browser cannot read that image. Save it as PNG and try again.'); };
    img.src = url;
  }

  function loadExample() {
    const g = SY.exampleGel();
    const c = document.createElement('canvas');
    c.width = g.width; c.height = g.height;
    c.getContext('2d').putImageData(new ImageData(g.rgba, g.width, g.height), 0, 0);
    setSource(c, g);
  }

  // ---------- rendering ----------
  function renderAll() {
    renderControls();
    renderStage();
    renderTrace();
    renderTable();
    renderStatus();
    if (st.view === 'figure') renderFigure();
  }

  function renderControls() {
    const ll = $('ladder-lane'), br = $('bar-ref');
    ll.innerHTML = ''; br.innerHTML = '';
    st.lanes.forEach((_, i) => {
      ll.add(new Option(`${i + 1}: ${laneName(i)}`, i, false, i === st.ladderIndex));
      if (i !== st.ladderIndex) br.add(new Option(`${i + 1}: ${laneName(i)}`, i, false, i === st.barRef));
    });
    const list = $('lane-labels');
    list.innerHTML = '';
    st.lanes.forEach((_, i) => {
      const li = document.createElement('li');
      if (i === st.selected) li.className = 'sel';
      const n = document.createElement('span');
      n.textContent = i + 1;
      const inp = document.createElement('input');
      inp.value = st.labels[i] || '';
      inp.setAttribute('aria-label', `Label for lane ${i + 1}`);
      inp.addEventListener('input', () => { st.labels[i] = inp.value; renderStage(); renderTrace(); renderTable(); refreshLabelOptions(); });
      inp.addEventListener('focus', () => { st.selected = i; renderStage(); renderTrace(); renderTable(); markSelectedLabel(); });
      li.append(n, inp);
      list.appendChild(li);
    });
  }
  function refreshLabelOptions() {
    [...$('ladder-lane').options].forEach(o => { o.text = `${+o.value + 1}: ${laneName(+o.value)}`; });
    [...$('bar-ref').options].forEach(o => { o.text = `${+o.value + 1}: ${laneName(+o.value)}`; });
  }
  function markSelectedLabel() {
    [...$('lane-labels').children].forEach((li, i) => li.classList.toggle('sel', i === st.selected));
  }

  function stageScale(w, h) {
    const box = $('stage');
    const availW = box.clientWidth - 24;
    const availH = Math.max(320, window.innerHeight * 0.62);
    return Math.min(availW / w, availH / h, 2);
  }

  function renderStage() {
    const cv = $('gel');
    if (!st.work) { cv.width = 0; cv.height = 0; return; }
    const dpr = window.devicePixelRatio || 1;
    const showFull = st.cropMode;
    const img = showFull ? st.rotated : st.work;
    const k = stageScale(img.width, img.height);
    st.k = k;
    cv.width = Math.round(img.width * k * dpr);
    cv.height = Math.round(img.height * k * dpr);
    cv.style.width = `${Math.round(img.width * k)}px`;
    cv.style.height = `${Math.round(img.height * k)}px`;
    cv.classList.toggle('crop', st.cropMode);
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, img.width * k, img.height * k);

    if (showFull) {
      const r = st.cropDraft || st.crop;
      if (r) {
        ctx.fillStyle = 'rgba(28,36,51,0.45)';
        ctx.fillRect(0, 0, img.width * k, img.height * k);
        ctx.drawImage(img, r.x, r.y, r.w, r.h, r.x * k, r.y * k, r.w * k, r.h * k);
        ctx.strokeStyle = '#D2456A'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.strokeRect(r.x * k, r.y * k, r.w * k, r.h * k);
        ctx.setLineDash([]);
      }
      return;
    }

    const res = st.result;
    const cmp = comparison();
    st.lanes.forEach((lane, i) => {
      const x0 = (lane.x - lane.width / 2) * k, w = lane.width * k, h = st.H * k;
      const sel = i === st.selected, ladder = i === st.ladderIndex;
      ctx.lineWidth = sel ? 2 : 1;
      ctx.strokeStyle = sel ? '#D2456A' : 'rgba(43,58,158,0.55)';
      ctx.setLineDash(ladder ? [5, 4] : []);
      if (sel) { ctx.fillStyle = 'rgba(210,69,106,0.06)'; ctx.fillRect(x0, 0, w, h); }
      ctx.strokeRect(x0 + 0.5, 0.5, w - 1, h - 1);
      ctx.setLineDash([]);
      // lane number
      ctx.font = '600 12px "Atkinson Hyperlegible Next", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = sel ? '#D2456A' : '#2B3A9E';
      ctx.fillText(String(i + 1), lane.x * k, 14);
      // band ticks at the lane edges, so the bands themselves stay visible
      if (res && res.lanes[i]) {
        const hit = cmp && cmp.rows[i] && cmp.rows[i].band;
        for (const b of res.lanes[i].bands) {
          const y = b.y * k;
          ctx.strokeStyle = b === hit ? '#D2456A' : (sel ? '#D2456A' : '#2B3A9E');
          ctx.lineWidth = b === hit ? 3 : 1.5;
          ctx.beginPath();
          ctx.moveTo(x0, y); ctx.lineTo(x0 + Math.min(7, w / 4), y);
          ctx.moveTo(x0 + w, y); ctx.lineTo(x0 + w - Math.min(7, w / 4), y);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(74,85,104,0.55)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        for (const b of res.lanes[i].removed) {
          const y = b.y * k;
          ctx.beginPath();
          ctx.moveTo(x0, y); ctx.lineTo(x0 + Math.min(7, w / 4), y);
          ctx.moveTo(x0 + w, y); ctx.lineTo(x0 + w - Math.min(7, w / 4), y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
    });
    // ladder sizes beside the ladder lane
    if (res && res.calibration && res.calibration.ok) {
      const L = st.lanes[st.ladderIndex];
      ctx.font = '600 11px "Atkinson Hyperlegible Next", system-ui, sans-serif';
      const leftSide = L.x * k > 50;
      ctx.textAlign = leftSide ? 'right' : 'left';
      for (const p of res.calibration.points) {
        const x = leftSide ? (L.x - L.width / 2) * k - 4 : (L.x + L.width / 2) * k + 4;
        const y = p.y * k + 4;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.strokeText(String(p.kDa), x, y);
        ctx.fillStyle = '#1E2A78';
        ctx.fillText(String(p.kDa), x, y);
      }
    }
  }

  function renderTrace() {
    const fig = $('trace');
    fig.innerHTML = '';
    const r = st.result;
    if (!r || !r.lanes[st.selected] || st.cropMode) return;
    const L = r.lanes[st.selected];
    const k = st.k, Wt = 260, padTop = 12;
    const Ht = st.H * k + padTop * 2;
    const svg = el('svg', { viewBox: `0 0 ${Wt} ${Ht}`, height: Ht, role: 'img' });
    const prof = L.profile, base = L.baseline;
    let max = 0;
    for (let i = 0; i < prof.length; i++) max = Math.max(max, prof[i] - base[i]);
    max = max || 1;
    const x0 = 14, x1 = 168;
    const X = v => x0 + (Math.max(0, v) / max) * (x1 - x0);
    const Y = row => padTop + row * k;

    // shaded band areas
    for (const b of L.bands) {
      let d = `M${X(0)} ${Y(b.top)}`;
      for (let y = b.top; y <= b.bottom; y++) d += ` L${X(prof[y] - base[y]).toFixed(1)} ${Y(y).toFixed(1)}`;
      d += ` L${X(0)} ${Y(b.bottom)} Z`;
      svg.appendChild(el('path', { d, fill: '#E3E7F6' }));
    }
    svg.appendChild(el('line', { x1: X(0), y1: Y(0), x2: X(0), y2: Y(st.H - 1), stroke: '#D3DAE3' }));
    let d = '';
    const step = Math.max(1, Math.floor(prof.length / 900));
    for (let y = 0; y < prof.length; y += step) d += `${d ? ' L' : 'M'}${X(prof[y] - base[y]).toFixed(1)} ${Y(y).toFixed(1)}`;
    svg.appendChild(el('path', { d, fill: 'none', stroke: '#2B3A9E', 'stroke-width': 1.4, 'stroke-linejoin': 'round' }));

    const cmp = comparison();
    const hit = cmp && cmp.rows[st.selected] && cmp.rows[st.selected].band;
    const all = L.bands.map(b => ({ b, gone: false })).concat(L.removed.map(b => ({ b, gone: true })))
      .sort((p, q) => p.b.y - q.b.y);
    let lastY = -Infinity;
    for (const { b, gone } of all) {
      const y = Y(b.y);
      const isHit = b === hit;
      svg.appendChild(el('line', { x1: X(b.peak) + 3, y1: y, x2: 176, y2: y, stroke: isHit ? '#D2456A' : '#B5BFCC', 'stroke-dasharray': '2 3', opacity: gone ? 0.5 : 1 }));
      if (y - lastY < 13) continue;
      lastY = y;
      const label = b.kDa != null ? `${b.kDa >= 10 ? b.kDa.toFixed(0) : b.kDa.toFixed(1)} kDa${b.extrapolated ? '*' : ''}` : `${(b.rf).toFixed(2)} Rf`;
      const t = el('text', {
        x: 180, y: y + 4, 'font-size': 12, class: gone ? 'band-label gone' : 'band-label',
        fill: gone ? '#8A94A6' : isHit ? '#D2456A' : '#1C2433', 'font-weight': isHit ? 700 : 400,
        'text-decoration': gone ? 'line-through' : 'none',
      }, label);
      t.appendChild(el('title', {}, gone ? 'Removed. Click to restore this band.' : 'Click to remove this band if it is misread.'));
      const lane = st.selected;
      t.addEventListener('click', () => (gone ? restoreBand(lane, b) : removeBand(lane, b)));
      svg.appendChild(t);
    }
    svg.appendChild(el('text', { x: x0, y: Ht - 4, 'font-size': 11, fill: '#4A5568' }, `Lane ${st.selected + 1}: ${laneName(st.selected)}`));
    fig.appendChild(svg);
  }

  function fmtVol(v) {
    return v >= 1000 ? v.toFixed(0) : v >= 100 ? v.toFixed(1) : v.toFixed(2);
  }

  function renderTable() {
    const tb = document.querySelector('#bands tbody');
    tb.innerHTML = '';
    const r = st.result;
    $('table-title').textContent = st.allLanes ? 'Bands in all lanes' : `Bands in lane ${st.selected + 1}${st.labels[st.selected] ? ': ' + st.labels[st.selected] : ''}`;
    const nRemoved = removedCount();
    $('restore-all').hidden = !nRemoved;
    $('restore-all').textContent = `Restore ${nRemoved} removed`;
    if (!r) {
      tb.innerHTML = '<tr class="empty-row"><td colspan="7">Open a gel image to see its bands here.</td></tr>';
      return;
    }
    const cmp = comparison();
    const lanes = st.allLanes ? r.lanes : [r.lanes[st.selected]].filter(Boolean);
    let rows = 0;
    for (const L of lanes) {
      const all = L.bands.map(b => ({ b, gone: false })).concat(L.removed.map(b => ({ b, gone: true })))
        .sort((p, q) => p.b.y - q.b.y);
      let n = 0;
      for (const { b, gone } of all) {
        rows++;
        if (!gone) n++;
        const tr = document.createElement('tr');
        if (gone) tr.className = 'removed';
        else if (cmp && cmp.rows[L.index] && cmp.rows[L.index].band === b) tr.className = 'hit';
        const size = b.kDa == null ? '–' : (b.kDa >= 10 ? b.kDa.toFixed(1) : b.kDa.toFixed(2));
        tr.innerHTML = `<td>${L.index + 1}: ${escapeHtml(laneName(L.index))}</td><td>${gone ? 'removed' : n}</td>` +
          `<td class="num">${size}${b.extrapolated && !gone ? '<span class="ex" title="Outside the ladder range: extrapolated">outside ladder</span>' : ''}</td>` +
          `<td class="num">${b.rf.toFixed(3)}</td><td class="num">${fmtVol(b.volume)}</td><td class="num">${gone ? '–' : b.percent.toFixed(1)}</td><td class="act"></td>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = gone ? 'band-btn restore' : 'band-btn';
        btn.textContent = gone ? 'Restore' : 'Remove';
        btn.setAttribute('aria-label', `${gone ? 'Restore' : 'Remove'} the band at ${size} kDa in lane ${L.index + 1}`);
        btn.addEventListener('click', e => { e.stopPropagation(); gone ? restoreBand(L.index, b) : removeBand(L.index, b); });
        tr.lastChild.appendChild(btn);
        tr.addEventListener('click', () => { st.selected = L.index; renderStage(); renderTrace(); if (!st.allLanes) renderTable(); markSelectedLabel(); });
        tb.appendChild(tr);
      }
    }
    if (!rows) tb.innerHTML = '<tr class="empty-row"><td colspan="7">No bands found here. Raise the band sensitivity or check the lane position.</td></tr>';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderStatus() {
    const box = $('cal-status');
    const r = st.result;
    box.className = 'status';
    if (!r) { box.innerHTML = ''; return; }
    const c = r.calibration;
    if (!ladderSizes()) { box.className = 'status warn'; box.textContent = 'Enter at least two marker sizes.'; return; }
    if (!c || !c.ok) {
      box.className = 'status warn';
      box.innerHTML = escapeHtml((c && c.warnings[0]) || 'Choose the ladder lane.');
      return;
    }
    box.className = c.warnings.length ? 'status warn' : 'status ok';
    let html = `${c.points.length} markers matched. Fit R² = ${c.fit.r2.toFixed(4)}.`;
    if (c.warnings.length) html += '<ul>' + c.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('') + '</ul>';
    box.innerHTML = html;
  }

  // ---------- figure ----------
  function adjustedImageURL() {
    const key = [st.grayscale, st.black, st.white, st.gamma, st.W, st.H, st.rotate, JSON.stringify(st.crop)].join('|');
    if (st.figCache && st.figCache.key === key) return st.figCache.url;
    const c = document.createElement('canvas');
    c.width = st.W; c.height = st.H;
    const ctx = c.getContext('2d');
    ctx.drawImage(st.work, 0, 0);
    const im = ctx.getImageData(0, 0, st.W, st.H), d = im.data;
    const lo = st.black, hi = Math.max(st.black + 1, st.white), g = 1 / st.gamma;
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(Math.min(1, Math.max(0, (v - lo) / (hi - lo))), g);
    for (let p = 0; p < d.length; p += 4) {
      if (st.grayscale) {
        const y = lut[Math.round(0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2])];
        d[p] = d[p + 1] = d[p + 2] = y;
      } else {
        d[p] = lut[d[p]]; d[p + 1] = lut[d[p + 1]]; d[p + 2] = lut[d[p + 2]];
      }
    }
    ctx.putImageData(im, 0, 0);
    const url = c.toDataURL('image/png');
    st.figCache = { key, url };
    return url;
  }

  function figureSpec() {
    const r = st.result;
    if (!r || !st.lanes.length) return null;
    const cal = r.calibration && r.calibration.ok ? r.calibration : null;
    const cmp = comparison();
    let target = null, bars = null;
    if (cmp) {
      const y = A.rowForMW(st.targetKDa, cal);
      const name = st.targetName.trim();
      target = { label: name ? `${name} (${st.targetKDa} kDa)` : `${st.targetKDa} kDa`, y };
      if (st.showBars) {
        bars = {
          values: cmp.rows.filter(x => x.lane !== st.ladderIndex).map(x => ({ lane: x.lane, value: x.relative })),
          yLabel: cmp.refLane != null ? `Relative to ${laneName(cmp.refLane)}` : 'Relative intensity',
        };
      }
    }
    return {
      image: { href: adjustedImageURL(), width: st.W, height: st.H },
      gelWidth: Math.min(560, Math.max(300, st.lanes.length * 62)),
      lanes: st.lanes.map((l, i) => ({ x: l.x, label: laneName(i), isLadder: i === st.ladderIndex })),
      markers: cal ? cal.points.map(p => ({ kDa: p.kDa, y: p.y })) : [],
      labelAngle: st.labelAngle,
      title: st.title.trim(),
      target, bars,
    };
  }

  function renderFigure() {
    const box = $('figure-preview');
    const spec = figureSpec();
    if (!spec) { box.innerHTML = '<p class="empty-fig">Open a gel image to build a figure.</p>'; return; }
    box.innerHTML = F.buildSVG(spec).svg;
  }

  function exportSVG() {
    const spec = figureSpec();
    if (!spec) return toast('Open a gel image first.');
    download(new Blob([F.buildSVG(spec).svg], { type: 'image/svg+xml' }), 'gelfig-figure.svg');
    toast('Downloaded gelfig-figure.svg');
  }

  function exportPNG() {
    const spec = figureSpec();
    if (!spec) return toast('Open a gel image first.');
    const { svg, width, height } = F.buildSVG(spec);
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    img.onload = () => {
      const scale = 4; // ~300 dpi at the figure's natural size
      const c = document.createElement('canvas');
      c.width = width * scale; c.height = height * scale;
      const ctx = c.getContext('2d');
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      c.toBlob(b => { download(b, 'gelfig-figure.png'); toast('Downloaded gelfig-figure.png'); }, 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast('PNG export failed in this browser. Use the SVG instead.'); };
    img.src = url;
  }

  function exportCSV() {
    const r = st.result;
    if (!r) return toast('Open a gel image first.');
    const cmp = comparison();
    const q = s => `"${String(s).replace(/"/g, '""')}"`;
    const lines = [['lane', 'label', 'band', 'y_px', 'rf', 'size_kDa', 'outside_ladder', 'volume', 'percent_of_lane', 'target_match', 'relative_to_reference', 'status'].join(',')];
    for (const L of r.lanes) {
      L.bands.forEach((b, j) => {
        const hit = cmp && cmp.rows[L.index] && cmp.rows[L.index].band === b;
        lines.push([L.index + 1, q(laneName(L.index)), j + 1, b.y.toFixed(2), b.rf.toFixed(4),
          b.kDa == null ? '' : b.kDa.toFixed(2), b.extrapolated ? 'yes' : '', b.volume.toFixed(3), b.percent.toFixed(2),
          hit ? 'yes' : '', hit && cmp.rows[L.index].relative != null ? cmp.rows[L.index].relative.toFixed(4) : '', 'kept'].join(','));
      });
      // removed bands stay in the export as a record of what was taken out
      for (const b of L.removed) {
        lines.push([L.index + 1, q(laneName(L.index)), '', b.y.toFixed(2), b.rf.toFixed(4),
          b.kDa == null ? '' : b.kDa.toFixed(2), b.extrapolated ? 'yes' : '', b.volume.toFixed(3), '', '', '', 'removed by user'].join(','));
      }
    }
    download(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }), 'gelfig-bands.csv');
    toast('Downloaded gelfig-bands.csv');
  }

  // ---------- interaction ----------
  let raf = 0;
  function schedule(fn) { cancelAnimationFrame(raf); raf = requestAnimationFrame(fn); }
  const reanalyse = () => schedule(() => { analyse(); renderAll(); });

  function eventPoint(e) {
    const rect = $('gel').getBoundingClientRect();
    return { x: (e.clientX - rect.left) / st.k, y: (e.clientY - rect.top) / st.k };
  }
  function laneAt(x) {
    let best = -1, bd = Infinity;
    st.lanes.forEach((l, i) => { const d = Math.abs(l.x - x); if (d <= l.width / 2 + 3 && d < bd) { bd = d; best = i; } });
    return best;
  }

  let drag = null;
  $('gel').addEventListener('pointerdown', e => {
    if (!st.work) return;
    const p = eventPoint(e);
    $('gel').setPointerCapture(e.pointerId);
    if (st.cropMode) { drag = { crop: true, x0: p.x, y0: p.y }; return; }
    const i = laneAt(p.x);
    if (i >= 0) {
      st.selected = i;
      drag = { lane: i, dx: st.lanes[i].x - p.x, moved: false };
      renderStage(); renderTrace(); renderTable(); markSelectedLabel();
    }
  });
  $('gel').addEventListener('pointermove', e => {
    if (!st.work) return;
    const p = eventPoint(e);
    if (!drag) { $('gel').classList.toggle('grab', !st.cropMode && laneAt(p.x) >= 0); return; }
    if (drag.crop) {
      const W = st.rotated.width, H = st.rotated.height;
      const x = Math.max(0, Math.min(drag.x0, p.x)), y = Math.max(0, Math.min(drag.y0, p.y));
      st.cropDraft = { x, y, w: Math.min(W, Math.max(drag.x0, p.x)) - x, h: Math.min(H, Math.max(drag.y0, p.y)) - y };
      schedule(renderStage);
      return;
    }
    const l = st.lanes[drag.lane];
    l.x = Math.max(l.width / 2, Math.min(st.W - l.width / 2, p.x + drag.dx));
    drag.moved = true;
    schedule(() => { analyse(); renderStage(); renderTrace(); renderTable(); renderStatus(); });
  });
  $('gel').addEventListener('pointerup', () => {
    if (drag && drag.crop) {
      const r = st.cropDraft;
      st.cropDraft = null;
      if (r && r.w > 20 && r.h > 20) {
        st.crop = r;
        st.cropMode = false;
        for (const l of st.lanes) l.removed = []; // rows move with the crop, so removals no longer line up
        $('crop').setAttribute('aria-pressed', 'false');
        buildWork(); detect(); analyse(); renderAll();
        toast('Cropped. Lanes found again.');
      } else renderStage();
    } else if (drag && drag.moved) {
      st.lanes.sort((a, b) => a.x - b.x);
      reanalyse();
    }
    drag = null;
  });
  $('gel').addEventListener('dblclick', e => {
    if (!st.work || st.cropMode) return;
    const p = eventPoint(e);
    if (laneAt(p.x) >= 0) return;
    const w = st.lanes.length ? st.lanes[0].width : Math.round(st.W / 10);
    st.lanes.push({ x: p.x, width: w });
    st.lanes.sort((a, b) => a.x - b.x);
    const idx = st.lanes.findIndex(l => l.x === p.x);
    st.labels.splice(idx, 0, String(idx + 1));
    if (idx <= st.ladderIndex) st.ladderIndex++;
    st.selected = idx;
    reanalyse();
  });
  $('gel').addEventListener('keydown', e => {
    if (!st.lanes.length) return;
    const l = st.lanes[st.selected];
    if (e.key === 'Delete' || e.key === 'Backspace') {
      st.lanes.splice(st.selected, 1);
      st.labels.splice(st.selected, 1);
      if (st.selected < st.ladderIndex) st.ladderIndex--;
      if (st.ladderIndex >= st.lanes.length) st.ladderIndex = 0;
      st.selected = Math.max(0, st.selected - 1);
      e.preventDefault();
      reanalyse();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      l.x += (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1);
      e.preventDefault();
      reanalyse();
    } else if (e.key === 'Tab' && !e.shiftKey && st.selected < st.lanes.length - 1) {
      st.selected++; e.preventDefault(); renderStage(); renderTrace(); renderTable(); markSelectedLabel();
    }
  });

  // file inputs
  $('file').addEventListener('change', e => { if (e.target.files[0]) loadBlob(e.target.files[0]); e.target.value = ''; });
  $('example').addEventListener('click', loadExample);
  const stage = $('stage');
  stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('drop'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('drop'));
  stage.addEventListener('drop', e => {
    e.preventDefault(); stage.classList.remove('drop');
    if (e.dataTransfer.files[0]) loadBlob(e.dataTransfer.files[0]);
  });
  window.addEventListener('paste', e => {
    const item = [...(e.clipboardData || {}).items || []].find(i => i.type.startsWith('image/'));
    if (item) loadBlob(item.getAsFile());
  });

  // step 1
  $('polarity').addEventListener('change', () => { if (!st.source) return; buildWork(); detect(); analyse(); renderAll(); });
  $('rotate').addEventListener('input', e => {
    st.rotate = +e.target.value;
    $('rotate-out').textContent = `${st.rotate.toFixed(1)}°`;
    if (!st.source) return;
    schedule(() => { buildWork(); analyse(); renderAll(); });
  });
  $('rotate').addEventListener('change', () => { if (st.source) { detect(); analyse(); renderAll(); } });
  $('crop').addEventListener('click', () => {
    if (!st.source) return toast('Open a gel image first.');
    st.cropMode = !st.cropMode;
    $('crop').setAttribute('aria-pressed', String(st.cropMode));
    if (st.cropMode) toast('Drag a box around the lanes you want to keep.');
    renderStage(); renderTrace();
  });
  $('crop-reset').addEventListener('click', () => {
    if (!st.source) return;
    st.crop = null; st.cropMode = false;
    $('crop').setAttribute('aria-pressed', 'false');
    for (const l of st.lanes) l.removed = [];
    buildWork(); detect(); analyse(); renderAll();
  });

  // step 2
  $('detect').addEventListener('click', () => { if (!st.source) return toast('Open a gel image first.'); detect(); analyse(); renderAll(); });
  $('lane-width').addEventListener('input', e => {
    const w = +e.target.value;
    $('lane-width-out').textContent = `${w} px`;
    st.lanes.forEach(l => { l.width = w; });
    reanalyse();
  });

  // step 3
  for (const [key, L] of Object.entries(A.LADDERS)) $('ladder-preset').add(new Option(L.name, key));
  $('ladder-preset').add(new Option('Custom sizes', 'custom'));
  $('ladder-preset').addEventListener('change', e => { st.preset = e.target.value; $('custom-wrap').hidden = st.preset !== 'custom'; reanalyse(); });
  $('ladder-custom').addEventListener('input', e => { st.custom = e.target.value; reanalyse(); });
  $('ladder-lane').addEventListener('change', e => {
    st.ladderIndex = +e.target.value;
    if (st.barRef === st.ladderIndex) st.barRef = st.ladderIndex === 0 ? 1 : 0;
    reanalyse();
  });
  $('sensitivity').addEventListener('input', e => { st.sensitivity = +e.target.value / 100; $('sens-out').textContent = e.target.value; reanalyse(); });
  $('method').addEventListener('change', e => { st.method = e.target.value; reanalyse(); });

  // step 4
  $('target-name').addEventListener('input', e => { st.targetName = e.target.value; renderAll(); });
  $('target-kda').addEventListener('input', e => { st.targetKDa = parseFloat(e.target.value) || null; renderAll(); });
  $('show-bars').addEventListener('change', e => { st.showBars = e.target.checked; renderAll(); });
  $('bar-ref').addEventListener('change', e => { st.barRef = +e.target.value; renderAll(); });
  $('title').addEventListener('input', e => { st.title = e.target.value; renderAll(); });
  $('label-angle').addEventListener('change', e => { st.labelAngle = +e.target.value; renderAll(); });
  $('grayscale').addEventListener('change', e => { st.grayscale = e.target.checked; renderAll(); });
  for (const id of ['black', 'white', 'gamma']) {
    $(id).addEventListener('input', e => {
      st[id] = +e.target.value;
      $(`${id}-out`).textContent = id === 'gamma' ? st.gamma.toFixed(2) : e.target.value;
      if (st.view === 'figure') schedule(renderFigure);
    });
  }
  $('export-svg').addEventListener('click', exportSVG);
  $('export-png').addEventListener('click', exportPNG);
  $('export-csv').addEventListener('click', exportCSV);
  $('all-lanes').addEventListener('change', e => { st.allLanes = e.target.checked; renderTable(); });
  $('restore-all').addEventListener('click', restoreAll);

  // view switch
  document.querySelectorAll('.view-switch button').forEach(b => b.addEventListener('click', () => {
    st.view = b.dataset.view;
    document.querySelectorAll('.view-switch button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    $('view-analysis').hidden = st.view !== 'analysis';
    $('view-figure').hidden = st.view !== 'figure';
    if (st.view === 'figure') renderFigure(); else { renderStage(); renderTrace(); }
  }));

  window.addEventListener('resize', () => schedule(() => { renderStage(); renderTrace(); }));
  renderTable();

  // ?example in the URL opens the example straight away (handy for a demo link)
  if (/[?&]example\b/.test(location.search)) loadExample();
  window.GelFigApp = { st, loadExample };
})();
