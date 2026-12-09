/*
 * GelFig analysis core.
 * Pure functions over a single-channel "signal" image (Float32Array, row-major,
 * values 0..1 where higher = more stain). No DOM access, so the same code runs
 * in the browser and in Node tests.
 */
(function (root) {
  'use strict';

  // ---------- image helpers ----------

  /** RGBA bytes -> luminance 0..1 */
  function toGray(rgba, width, height) {
    const out = new Float32Array(width * height);
    for (let i = 0, p = 0; i < out.length; i++, p += 4) {
      out[i] = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
    }
    return out;
  }

  function median(values) {
    const a = Array.from(values).sort((x, y) => x - y);
    if (!a.length) return 0;
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  /**
   * Decide whether bands are dark on light (Coomassie, silver, colorimetric)
   * or light on dark (fluorescence, chemiluminescence exported as-is).
   * The background dominates any gel image, so the median tells us which side it is on.
   */
  function detectPolarity(gray) {
    // The background is the bulk of the pixels; bands are the minority that stand out from it.
    // If the far tail below the background is longer than the tail above it, bands are dark.
    // (Comparing the median with 50% grey fails on mid-grey scans, which are common.)
    const step = Math.max(1, Math.floor(gray.length / 40000));
    const sample = [];
    for (let i = 0; i < gray.length; i += step) sample.push(gray[i]);
    sample.sort((a, b) => a - b);
    const q = f => sample[Math.min(sample.length - 1, Math.floor(f * sample.length))];
    const med = q(0.5);
    return med - q(0.005) >= q(0.995) - med ? 'dark-bands' : 'light-bands';
  }

  /** gray -> signal where higher means more protein */
  function toSignal(gray, polarity) {
    const out = new Float32Array(gray.length);
    if (polarity === 'dark-bands') for (let i = 0; i < gray.length; i++) out[i] = 1 - gray[i];
    else out.set(gray);
    return out;
  }

  // ---------- 1D signal processing ----------

  function gaussianKernel(sigma) {
    const r = Math.max(1, Math.ceil(sigma * 3));
    const k = new Float32Array(2 * r + 1);
    let s = 0;
    for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + r]; }
    for (let i = 0; i < k.length; i++) k[i] /= s;
    return k;
  }

  function smooth(arr, sigma) {
    if (!sigma || sigma < 0.3) return Float32Array.from(arr);
    const k = gaussianKernel(sigma), r = (k.length - 1) / 2, n = arr.length;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) {
        let idx = i + j;
        if (idx < 0) idx = 0; else if (idx >= n) idx = n - 1; // clamp edges
        s += arr[idx] * k[j + r];
      }
      out[i] = s;
    }
    return out;
  }

  function minFilter(arr, size) {
    const n = arr.length, h = Math.floor(size / 2), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let m = Infinity;
      for (let j = Math.max(0, i - h); j <= Math.min(n - 1, i + h); j++) if (arr[j] < m) m = arr[j];
      out[i] = m;
    }
    return out;
  }

  function maxFilter(arr, size) {
    const n = arr.length, h = Math.floor(size / 2), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let m = -Infinity;
      for (let j = Math.max(0, i - h); j <= Math.min(n - 1, i + h); j++) if (arr[j] > m) m = arr[j];
      out[i] = m;
    }
    return out;
  }

  /**
   * Background estimate by morphological opening (min then max filter), then smoothed.
   * This is the 1D equivalent of a rolling-ball background: anything narrower than
   * `size` (a band) is removed, slow trends (uneven destain, smear) are kept.
   */
  function estimateBaseline(profile, size) {
    const opened = maxFilter(minFilter(profile, size), size);
    const b = smooth(opened, size / 4);
    for (let i = 0; i < b.length; i++) if (b[i] > profile[i]) b[i] = profile[i];
    return b;
  }

  /**
   * Local maxima with topographic prominence (same definition as scipy.signal).
   * Returns [{index, value, prominence}] sorted by index.
   */
  function findPeaks(arr, opts) {
    const minDistance = (opts && opts.minDistance) || 1;
    const minProminence = (opts && opts.minProminence) || 0;
    const n = arr.length, peaks = [];
    for (let i = 1; i < n - 1; i++) {
      if (arr[i] > arr[i - 1] && arr[i] >= arr[i + 1]) {
        // skip the rest of a flat top so it is counted once
        let j = i;
        while (j + 1 < n && arr[j + 1] === arr[i]) j++;
        const idx = Math.round((i + j) / 2);
        if (j + 1 < n && arr[j + 1] > arr[i]) { i = j; continue; }
        let leftMin = arr[i], k = i;
        while (k > 0 && arr[k - 1] <= arr[i]) { k--; if (arr[k] < leftMin) leftMin = arr[k]; }
        let rightMin = arr[i]; k = j;
        while (k < n - 1 && arr[k + 1] <= arr[i]) { k++; if (arr[k] < rightMin) rightMin = arr[k]; }
        const prominence = arr[i] - Math.max(leftMin, rightMin);
        if (prominence >= minProminence) peaks.push({ index: idx, value: arr[i], prominence });
        i = j;
      }
    }
    // enforce minimum distance, keeping the more prominent peak
    const byProm = peaks.slice().sort((a, b) => b.prominence - a.prominence);
    const kept = [];
    for (const p of byProm) {
      if (kept.every(q => Math.abs(q.index - p.index) >= minDistance)) kept.push(p);
    }
    return kept.sort((a, b) => a.index - b.index);
  }

  // ---------- lanes ----------

  function columnProfile(signal, width, height) {
    // ignore the top and bottom 5% (wells, dye front) when finding lanes
    const y0 = Math.floor(height * 0.05), y1 = Math.ceil(height * 0.95);
    const prof = new Float32Array(width);
    for (let y = y0; y < y1; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) prof[x] += signal[row + x];
    }
    for (let x = 0; x < width; x++) prof[x] /= (y1 - y0);
    return prof;
  }

  function estimatePitch(prof, count) {
    const n = prof.length;
    let mean = 0;
    for (const v of prof) mean += v;
    mean /= n;
    const d = Float32Array.from(prof, v => v - mean);
    let ac0 = 0;
    for (const v of d) ac0 += v * v;
    if (ac0 === 0) return count ? n / count : n / 2;
    const maxLag = Math.floor(n * 0.8);
    const ac = new Float32Array(maxLag + 1);
    for (let lag = 0; lag <= maxLag; lag++) {
      let s = 0;
      for (let i = 0; i + lag < n; i++) s += d[i] * d[i + lag];
      ac[lag] = s / ac0;
    }
    let lag = 1;
    while (lag < maxLag && ac[lag + 1] <= ac[lag]) lag++; // walk down to the first dip
    let best = -1, bestLag = 0;
    for (let l = lag; l <= maxLag; l++) if (ac[l] > best) { best = ac[l]; bestLag = l; }
    // multiples of the pitch score about as well as the pitch itself: take the first
    // local maximum that is close to the best one
    for (let l = lag + 1; l < maxLag; l++) {
      if (ac[l] >= ac[l - 1] && ac[l] >= ac[l + 1] && ac[l] >= 0.75 * best) { bestLag = l; break; }
    }
    if (best > 0.05 && bestLag > 0) return bestLag;
    return count ? n / (count + 0.5) : n / 2;
  }

  /**
   * Find lane centres from the column profile.
   * opts.count: if given, keep exactly the `count` most prominent lanes.
   * Returns { lanes: [{x, width}], profile }
   */
  function detectLanes(signal, width, height, opts) {
    opts = opts || {};
    const raw = columnProfile(signal, width, height);
    // window must be wider than a lane so whole lanes are removed, leaving only background
    const base = estimateBaseline(smooth(raw, 2), Math.max(9, Math.round(width / 2.5)));
    const corr = new Float32Array(width);
    for (let i = 0; i < width; i++) corr[i] = raw[i] - base[i];

    const pick = (prof, minDistance) => {
      let peaks = findPeaks(prof, { minDistance, minProminence: opts.count ? 0.05 : 0.35 });
      if (opts.count && peaks.length > opts.count) {
        peaks = peaks.slice().sort((a, b) => b.prominence - a.prominence).slice(0, opts.count)
          .sort((a, b) => a.index - b.index);
      }
      return peaks;
    };

    // Lanes differ a lot in how much they stain (a ladder can be 4x a faint sample),
    // which confuses spacing estimates. Compress the profile so any lane clearly above
    // background counts about the same: lanes become a square wave of ~1, gaps ~0.
    const lite = smooth(corr, Math.max(1.5, width / 150));
    let maxv = 0;
    for (const v of lite) if (v > maxv) maxv = v;
    const above = Array.from(lite).filter(v => v > maxv * 0.1);
    const level = Math.max(maxv * 0.05, 0.5 * median(above));
    const sat = Float32Array.from(lite, v => Math.min(1, Math.max(0, v / level)));

    // Pass 1: lane pitch from the autocorrelation of the compressed profile.
    const pitch = estimatePitch(sat, opts.count);
    // Pass 2: normalise each neighbourhood (window ~1.2 lane pitches) to 0..1, so the
    // gap between two lanes always dips to ~0 and every lane plateau rises to ~1,
    // whatever its absolute staining and however uneven the background is.
    const win = Math.max(5, Math.round(pitch * 1.2));
    const lo = minFilter(lite, win), hi = maxFilter(lite, win);
    const norm = new Float32Array(width);
    for (let i = 0; i < width; i++) {
      const range = hi[i] - lo[i];
      norm[i] = range < level * 0.3 ? 0 : (lite[i] - lo[i]) / range;
    }
    const prof = smooth(norm, Math.max(1.0, pitch * 0.06));
    const peaks = pick(prof, Math.max(4, Math.round(pitch * 0.6)));

    // Refine on the un-normalised profile: centre = midpoint of the half-maximum
    // crossings between this lane's own plateau and the deepest neighbouring gap.
    const lanes = peaks.map((p, k) => {
      const a = k > 0 ? Math.round((peaks[k - 1].index + p.index) / 2) : 0;
      const b = k < peaks.length - 1 ? Math.round((peaks[k + 1].index + p.index) / 2) : width - 1;
      const c = Math.round(p.index);
      let top = -Infinity, gapL = Infinity, gapR = Infinity;
      for (let x = Math.max(a, c - Math.round(pitch * 0.2)); x <= Math.min(b, c + Math.round(pitch * 0.2)); x++) if (lite[x] > top) top = lite[x];
      for (let x = a; x <= c; x++) if (lite[x] < gapL) gapL = lite[x];
      for (let x = c; x <= b; x++) if (lite[x] < gapR) gapR = lite[x];
      const halfL = gapL + (top - gapL) / 2, halfR = gapR + (top - gapR) / 2;
      let l = c, r = c;
      while (l > a && lite[l - 1] >= halfL) l--;
      while (r < b && lite[r + 1] >= halfR) r++;
      return { x: (l + r) / 2, width: Math.max(3, r - l) };
    });
    // use a shared width (median) so a faint lane does not get a thin window
    if (lanes.length) {
      const w = Math.round(median(lanes.map(l => l.width)) * 0.9);
      for (const l of lanes) l.width = w;
    }
    return { lanes, profile: lite };
  }

  /** Mean signal across the central `fraction` of a lane, for every row. */
  function laneProfile(signal, width, height, lane, fraction) {
    const f = fraction == null ? 0.7 : fraction;
    const half = Math.max(1, Math.round((lane.width * f) / 2));
    const x0 = Math.max(0, Math.round(lane.x) - half), x1 = Math.min(width - 1, Math.round(lane.x) + half);
    const out = new Float32Array(height);
    const n = x1 - x0 + 1;
    for (let y = 0; y < height; y++) {
      let s = 0;
      const row = y * width;
      for (let x = x0; x <= x1; x++) s += signal[row + x];
      out[y] = s / n;
    }
    return out;
  }

  // ---------- bands ----------

  /**
   * Detect bands in a lane profile.
   * sensitivity 0..1: higher finds fainter bands (default 0.5).
   * Returns { bands: [{y, top, bottom, peak, volume, prominence}], baseline, corrected }
   * volume = background-subtracted integrated intensity (profile units x pixels x lane width).
   */
  function detectBands(profile, laneWidth, opts) {
    opts = opts || {};
    const sensitivity = opts.sensitivity == null ? 0.5 : opts.sensitivity;
    const n = profile.length;
    // Smooth before the min-filter: on raw data the min-filter sits on the noise floor
    // and biases every band volume upward by a constant, which ruins ratios of faint bands.
    const baseline = estimateBaseline(smooth(profile, Math.max(1.5, n / 250)), Math.max(15, Math.round(n / 7)));
    const corrected = new Float32Array(n);
    for (let i = 0; i < n; i++) corrected[i] = profile[i] - baseline[i];
    const sm = smooth(corrected, Math.max(0.8, n / 600));
    for (let i = 0; i < n; i++) if (sm[i] < 0) sm[i] = 0;
    let maxv = 0;
    for (const v of sm) if (v > maxv) maxv = v;
    if (maxv <= 0) return { bands: [], baseline, corrected };
    // Two floors, the higher one wins:
    //  relative: sensitivity 0 -> 30% of the lane's strongest band, 1 -> 1.5%
    //  absolute: a multiple of the row-to-row noise (robust MAD estimate), so a faint
    //            lane does not turn its own noise into "bands"
    const s3 = smooth(corrected, 3);
    const resid = new Float32Array(n);
    for (let i = 0; i < n; i++) resid[i] = Math.abs(corrected[i] - s3[i]);
    const noise = 1.4826 * median(resid);
    const minProm = Math.max(maxv * (0.30 * Math.pow(0.05, sensitivity)), noise * (5 - 3 * sensitivity));
    const edge = Math.round(n * 0.015); // ignore the very first/last rows (well edge, cropping artefacts)
    const peaks = findPeaks(sm, { minDistance: Math.max(3, Math.round(n / 120)), minProminence: minProm })
      .filter(p => p.index > edge && p.index < n - 1 - edge);
    const bands = [];
    for (let k = 0; k < peaks.length; k++) {
      const p = peaks[k];
      const floor = sm[p.index] * 0.08;
      const leftLimit = k > 0 ? peaks[k - 1].index : 0;
      const rightLimit = k < peaks.length - 1 ? peaks[k + 1].index : n - 1;
      let top = p.index;
      while (top > leftLimit + 1 && sm[top - 1] > floor && sm[top - 1] <= sm[top]) top--;
      let bottom = p.index;
      while (bottom < rightLimit - 1 && sm[bottom + 1] > floor && sm[bottom + 1] <= sm[bottom]) bottom++;
      let vol = 0;
      for (let y = top; y <= bottom; y++) vol += corrected[y];
      // sub-pixel centre by intensity-weighted centroid over the upper half of the peak
      let wsum = 0, ysum = 0;
      for (let y = top; y <= bottom; y++) {
        const w = Math.max(0, sm[y] - sm[p.index] * 0.5);
        wsum += w; ysum += w * y;
      }
      bands.push({
        y: wsum > 0 ? ysum / wsum : p.index,
        top, bottom,
        peak: sm[p.index],
        prominence: p.prominence,
        volume: vol * laneWidth,
      });
    }
    return { bands, baseline, corrected };
  }

  // ---------- molecular weight calibration ----------

  const LADDERS = {
    'bio-rad-precision-plus': {
      name: 'Bio-Rad Precision Plus Protein (Dual Color / All Blue / Kaleidoscope)',
      sizes: [250, 150, 100, 75, 50, 37, 25, 20, 15, 10],
    },
    'pageruler-prestained': {
      name: 'Thermo PageRuler Prestained, 10–180 kDa (26616)',
      sizes: [180, 130, 100, 70, 55, 40, 35, 25, 15, 10],
    },
    'pageruler-plus-prestained': {
      name: 'Thermo PageRuler Plus Prestained, 10–250 kDa (26619)',
      sizes: [250, 130, 100, 70, 55, 35, 25, 15, 10],
    },
    'pageruler-unstained': {
      name: 'Thermo PageRuler Unstained, 10–200 kDa (26614)',
      sizes: [200, 150, 120, 100, 85, 70, 60, 50, 40, 30, 25, 20, 15, 10],
    },
  };

  function linearFit(xs, ys) {
    const n = xs.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
    const denom = n * sxx - sx * sx;
    const slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
    const intercept = (sy - slope * sx) / n;
    const my = sy / n;
    let ssTot = 0, ssRes = 0;
    for (let i = 0; i < n; i++) {
      const f = slope * xs[i] + intercept;
      ssRes += (ys[i] - f) ** 2; ssTot += (ys[i] - my) ** 2;
    }
    return { slope, intercept, r2: ssTot === 0 ? 1 : 1 - ssRes / ssTot };
  }

  /**
   * Match ladder bands to the known sizes and build a calibration.
   * If there are more detected bands than sizes, the most prominent ones are used.
   * If there are fewer (a band ran off the gel, or is too faint), every contiguous
   * alignment of the size list is tried and the one with the best log-linear fit wins.
   */
  function calibrate(ladderBands, sizes) {
    const warnings = [];
    let bands = ladderBands.slice();
    const S = sizes.slice().sort((a, b) => b - a);
    if (bands.length < 2) return { ok: false, warnings: ['Found fewer than 2 ladder bands. Raise sensitivity or check the ladder lane.'] };
    if (bands.length > S.length) {
      warnings.push(`Found ${bands.length} bands in the ladder lane but the ladder has ${S.length}. Used the ${S.length} strongest. Remove the extra bands in the band table to choose them yourself.`);
      bands = bands.slice().sort((a, b) => b.prominence - a.prominence).slice(0, S.length);
    }
    bands.sort((a, b) => a.y - b.y);
    let best = null;
    for (let off = 0; off + bands.length <= S.length; off++) {
      const sub = S.slice(off, off + bands.length);
      const fit = linearFit(bands.map(b => b.y), sub.map(s => Math.log10(s)));
      if (fit.slope < 0 && (!best || fit.r2 > best.fit.r2)) best = { off, sub, fit };
    }
    if (!best) return { ok: false, warnings: warnings.concat(['Ladder bands do not decrease in size down the gel. Check the ladder lane.']) };
    if (bands.length < S.length) {
      warnings.push(`Matched ${bands.length} of ${S.length} ladder bands (${best.sub[0]}–${best.sub[best.sub.length - 1]} kDa). Check the markers on the gel.`);
    }
    if (best.fit.r2 < 0.95) warnings.push(`Ladder fit is poor (R² = ${best.fit.r2.toFixed(3)}). Check the ladder lane and preset.`);
    const points = bands.map((b, i) => ({ y: b.y, kDa: best.sub[i] }));
    return { ok: true, points, fit: best.fit, warnings };
  }

  /**
   * Estimate MW at row y. method: 'point-to-point' (piecewise log-linear between
   * neighbouring ladder bands) or 'log-linear' (single regression line).
   * Outside the ladder range both fall back to the regression and flag extrapolation.
   */
  function estimateMW(y, cal, method) {
    if (!cal || !cal.ok) return null;
    const pts = cal.points;
    const reg = Math.pow(10, cal.fit.slope * y + cal.fit.intercept);
    if (y < pts[0].y || y > pts[pts.length - 1].y) return { kDa: reg, extrapolated: true };
    if (method === 'log-linear') return { kDa: reg, extrapolated: false };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (y >= a.y && y <= b.y) {
        const t = (y - a.y) / (b.y - a.y || 1);
        const lg = Math.log10(a.kDa) + t * (Math.log10(b.kDa) - Math.log10(a.kDa));
        return { kDa: Math.pow(10, lg), extrapolated: false };
      }
    }
    return { kDa: reg, extrapolated: false };
  }

  /** Row at which a given MW would run (inverse of estimateMW), used for figure arrows. */
  function rowForMW(kDa, cal) {
    if (!cal || !cal.ok) return null;
    const lg = Math.log10(kDa), pts = cal.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = Math.log10(pts[i].kDa), b = Math.log10(pts[i + 1].kDa);
      if (lg <= a && lg >= b) return pts[i].y + ((a - lg) / (a - b || 1)) * (pts[i + 1].y - pts[i].y);
    }
    return (lg - cal.fit.intercept) / cal.fit.slope;
  }

  // ---------- full pipeline ----------

  /**
   * True when a band sits on one of the rows the user removed. A band matches a
   * removed row when the row falls inside the band, or within 3 px of its centre,
   * so a removal survives small shifts from a sensitivity or lane-width change.
   */
  function isRemoved(band, removedRows) {
    if (!removedRows || !removedRows.length) return false;
    for (const r of removedRows) {
      if (Math.abs(r - band.y) <= 3 || (r >= band.top && r <= band.bottom)) return true;
    }
    return false;
  }

  /**
   * Analyse every lane. Returns per-lane bands with MW and % of lane.
   * opts: { lanes, ladderIndex, ladderSizes, sensitivity, method }
   * A lane may carry `removed: [row, ...]`: bands on those rows are taken out of
   * the lane (returned in `removed` instead of `bands`), so they count towards
   * neither the ladder fit nor % of lane.
   */
  function analyse(signal, width, height, opts) {
    const lanes = opts.lanes.map((lane, i) => {
      const profile = laneProfile(signal, width, height, lane);
      const det = detectBands(profile, lane.width, { sensitivity: opts.sensitivity });
      const bands = [], removed = [];
      for (const b of det.bands) (isRemoved(b, lane.removed) ? removed : bands).push(b);
      return { index: i, lane, profile, baseline: det.baseline, bands, removed };
    });
    let cal = null;
    if (opts.ladderIndex != null && opts.ladderIndex >= 0 && lanes[opts.ladderIndex] && opts.ladderSizes) {
      cal = calibrate(lanes[opts.ladderIndex].bands, opts.ladderSizes);
    }
    for (const L of lanes) {
      const total = L.bands.reduce((s, b) => s + b.volume, 0) || 1;
      for (const b of L.bands.concat(L.removed)) {
        b.percent = L.bands.includes(b) ? (100 * b.volume) / total : null;
        b.rf = b.y / height;
        const mw = estimateMW(b.y, cal, opts.method);
        b.kDa = mw ? mw.kDa : null;
        b.extrapolated = mw ? mw.extrapolated : false;
      }
    }
    return { lanes, calibration: cal };
  }

  /**
   * For a target size, pick the band in each lane closest to it (within tolerance,
   * in log space) and report volumes relative to the first lane that has one.
   */
  function compareAtSize(result, targetKDa, tolerance, skipIndex) {
    const tol = tolerance == null ? 0.12 : tolerance; // ±12% by default
    const rows = result.lanes.map(L => {
      if (L.index === skipIndex) return { lane: L.index, band: null, volume: null };
      let best = null;
      for (const b of L.bands) {
        if (b.kDa == null) continue;
        const d = Math.abs(Math.log(b.kDa / targetKDa));
        if (d <= Math.log(1 + tol) && (!best || d < best.d)) best = { b, d };
      }
      return { lane: L.index, band: best ? best.b : null, volume: best ? best.b.volume : null };
    });
    const ref = rows.find(r => r.volume != null);
    for (const r of rows) r.relative = r.volume != null && ref ? r.volume / ref.volume : null;
    return rows;
  }

  const api = {
    toGray, detectPolarity, toSignal, smooth, estimateBaseline, findPeaks,
    columnProfile, estimatePitch, detectLanes, laneProfile, detectBands, LADDERS, linearFit,
    calibrate, estimateMW, rowForMW, analyse, compareAtSize, median, isRemoved,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GelAnalysis = api;
})(typeof self !== 'undefined' ? self : this);
