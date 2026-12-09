/*
 * Synthetic SDS-PAGE gel generator.
 * Used for the in-app example and as ground truth for the tests: every band's
 * true size and amount is known, so the analysis can be checked against it.
 */
(function (root) {
  'use strict';

  function rng(seed) {
    let s = seed >>> 0 || 1;
    return function () { // mulberry32
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Relative migration for a given size: roughly log-linear with mild curvature,
  // the way a 4–20% gradient gel behaves.
  function migration(kDa) {
    const t = (Math.log10(260) - Math.log10(kDa)) / (Math.log10(260) - Math.log10(8));
    return 0.07 + 0.86 * t + 0.035 * Math.sin(Math.PI * t);
  }

  /**
   * opts: {
   *   width, height, seed,
   *   lanes: [{ ladder?: number[], bands?: [{kDa, amount}] }],
   *   smile: px of downward curvature at the outer lanes (default 2),
   *   noise: std of pixel noise in signal units (default 0.012)
   * }
   * Returns { width, height, rgba: Uint8ClampedArray, signal: Float32Array, truth }
   */
  function makeGel(opts) {
    const W = opts.width || 760, H = opts.height || 560;
    const rand = rng(opts.seed || 7);
    const lanes = opts.lanes;
    const nL = lanes.length;
    const margin = W * 0.06;
    const pitch = (W - 2 * margin) / nL;
    const laneW = pitch * 0.74;
    const runTop = H * 0.06, runLen = H * 0.88;
    const smile = opts.smile == null ? 2 : opts.smile;
    const noise = opts.noise == null ? 0.012 : opts.noise;
    const signal = new Float32Array(W * H);
    const truth = [];

    // background: faint uneven destain, darker towards the bottom-left
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      signal[y * W + x] = 0.035 + 0.03 * (y / H) + 0.015 * (1 - x / W);
    }

    for (let li = 0; li < nL; li++) {
      const cx = margin + pitch * (li + 0.5);
      const centreOffset = (li - (nL - 1) / 2) / ((nL - 1) / 2 || 1);
      const laneShift = smile * centreOffset * centreOffset; // outer lanes run slightly behind
      const spec = lanes[li];
      const bands = spec.ladder
        ? spec.ladder.map(k => ({ kDa: k, amount: (k === 50 || k === 25 || k === 70) ? 1.5 : 0.9 }))
        : (spec.bands || []);
      const laneTruth = [];
      // smear: a faint lane-wide haze in sample lanes
      if (!spec.ladder) {
        for (let y = 0; y < H; y++) {
          // haze fades in below the well and out towards the dye front
          const t = (y - runTop) / runLen;
          const ey = t < 0 || t > 1 ? 0 : Math.sin(Math.PI * Math.min(1, t * 1.6)) ** 2 * (1 - 0.6 * t);
          if (ey <= 0) continue;
          for (let x = Math.floor(cx - laneW / 2); x < cx + laneW / 2; x++) {
            const ex = Math.min(1, (laneW / 2 - Math.abs(x - cx)) / 3);
            signal[y * W + x] += 0.02 * ey * Math.max(0, ex);
          }
        }
      }
      for (const b of bands) {
        const yc = runTop + runLen * migration(b.kDa) + laneShift;
        const sigma = 2.2 + 1.3 * Math.sqrt(b.amount);
        const peak = 0.16 * b.amount / (sigma / 3);
        laneTruth.push({ kDa: b.kDa, amount: b.amount, y: yc });
        const y0 = Math.max(0, Math.floor(yc - sigma * 4)), y1 = Math.min(H - 1, Math.ceil(yc + sigma * 4));
        for (let y = y0; y <= y1; y++) {
          const gy = Math.exp(-((y - yc) ** 2) / (2 * sigma * sigma));
          for (let x = Math.floor(cx - laneW / 2 - 3); x <= cx + laneW / 2 + 3; x++) {
            if (x < 0 || x >= W) continue;
            const dx = Math.abs(x - cx) - laneW / 2;
            const gx = dx <= 0 ? 1 : Math.exp(-(dx * dx) / 4);
            // bands are slightly "smiley" within a lane too
            const bow = 0.8 * ((x - cx) / (laneW / 2)) ** 2;
            const g = Math.exp(-((y - yc - bow) ** 2) / (2 * sigma * sigma));
            signal[y * W + x] += peak * gx * (g * 0.5 + gy * 0.5);
          }
        }
      }
      truth.push({ x: cx, width: laneW, bands: laneTruth });
    }

    for (let i = 0; i < signal.length; i++) {
      // Box-Muller noise
      const u = rand() || 1e-9, v = rand();
      signal[i] += noise * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      signal[i] = Math.min(1, Math.max(0, signal[i]));
    }

    // render as a Coomassie-stained gel: pale acrylamide -> deep blue-violet
    const rgba = new Uint8ClampedArray(W * H * 4);
    const bg = [236, 240, 244], ink = [34, 44, 132];
    for (let i = 0; i < signal.length; i++) {
      const a = 1 - Math.exp(-2.6 * signal[i]);
      rgba[i * 4] = bg[0] + (ink[0] - bg[0]) * a;
      rgba[i * 4 + 1] = bg[1] + (ink[1] - bg[1]) * a;
      rgba[i * 4 + 2] = bg[2] + (ink[2] - bg[2]) * a;
      rgba[i * 4 + 3] = 255;
    }
    return { width: W, height: H, rgba, signal, truth };
  }

  /**
   * The example shown in the app: a ladder, a 2-fold dilution series of one lysate
   * (to show the signal is in the linear range), then control vs heat-stressed cells,
   * where HSP70 (~70 kDa) goes up.
   */
  function exampleGel() {
    const ladder = [250, 150, 100, 75, 50, 37, 25, 20, 15, 10];
    const target = 70;
    const lysate = a => [{ kDa: target, amount: a }, { kDa: 42, amount: a * 0.55 }, { kDa: 28, amount: a * 0.28 }, { kDa: 118, amount: a * 0.22 }];
    const lanes = [{ ladder }];
    for (const a of [1.6, 0.8, 0.4, 0.2]) lanes.push({ bands: lysate(a) });
    lanes.push({ bands: [{ kDa: target, amount: 0.35 }, { kDa: 42, amount: 0.9 }, { kDa: 28, amount: 0.45 }, { kDa: 118, amount: 0.35 }] });
    lanes.push({ bands: [{ kDa: target, amount: 1.45 }, { kDa: 42, amount: 0.9 }, { kDa: 28, amount: 0.45 }, { kDa: 118, amount: 0.35 }, { kDa: 90, amount: 0.5 }] });
    return Object.assign(makeGel({ width: 780, height: 560, seed: 11, lanes }), {
      labels: ['M', '1×', '½×', '¼×', '⅛×', '37 °C', '41 °C'],
      ladderPreset: 'bio-rad-precision-plus',
      targetKDa: target,
      targetName: 'HSP70',
      barRef: 5,
    });
  }

  const api = { makeGel, exampleGel, migration, rng };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GelSynth = api;
})(typeof self !== 'undefined' ? self : this);
