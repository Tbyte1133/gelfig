// Run with: node tests/robustness.test.js
// 60 random synthetic gels (3–12 lanes, 400–1100 px wide, random band sizes and loads).
// Reports lane detection, ladder matching and MW accuracy across all of them.
const A = require('../src/analysis.js');
const S = require('../src/synth.js');
const sizes = A.LADDERS['bio-rad-precision-plus'].sizes;
let laneFail = 0, ladderFail = 0, total = 0, spurious = 0, detectedAll = 0;
const errs = [];
for (let seed = 1; seed <= 60; seed++) {
  const r = S.rng(seed * 31);
  const nL = 3 + Math.floor(r() * 10), W = 400 + Math.floor(r() * 700), H = 400 + Math.floor(r() * 400);
  const lanes = [{ ladder: sizes }];
  for (let i = 1; i < nL; i++) {
    const bands = [], k = 1 + Math.floor(r() * 4);
    for (let j = 0; j < k; j++) bands.push({ kDa: 12 + Math.round(r() * 200), amount: 0.3 + r() * 1.4 });
    lanes.push({ bands });
  }
  const g = S.makeGel({ width: W, height: H, seed, lanes });
  const sig = A.toSignal(A.toGray(g.rgba, W, H), 'dark-bands');
  const det = A.detectLanes(sig, W, H);
  total++;
  if (det.lanes.length !== nL || det.lanes.some((l, i) => Math.abs(l.x - g.truth[i].x) > 4)) { laneFail++; continue; }
  const res = A.analyse(sig, W, H, { lanes: det.lanes, ladderIndex: 0, ladderSizes: sizes, sensitivity: 0.5 });
  if (!res.calibration.ok || res.calibration.points.length !== 10) { ladderFail++; continue; }
  for (let i = 1; i < nL; i++) for (const b of res.lanes[i].bands) {
    detectedAll++;
    if (!g.truth[i].bands.some(t => Math.abs(t.y - b.y) < 8)) spurious++;
  }
  for (let i = 1; i < nL; i++) for (const t of g.truth[i].bands) {
    // skip bands that overlap another band in the same lane (not resolvable) or run off the ladder range
    const crowded = g.truth[i].bands.some(o => o !== t && Math.abs(o.y - t.y) < 10);
    if (crowded || t.kDa > 250 || t.kDa < 10) continue;
    const b = res.lanes[i].bands.find(b => Math.abs(b.y - t.y) < 6);
    errs.push(b ? Math.abs(b.kDa - t.kDa) / t.kDa : Infinity);
  }
}
const found = errs.filter(Number.isFinite);
const mean = found.reduce((a, b) => a + b, 0) / found.length;
const p95 = found.slice().sort((a, b) => a - b)[Math.floor(found.length * 0.95)];
console.log(`gels: ${total}, lane detection failures: ${laneFail}, ladder failures: ${ladderFail}`);
console.log(`resolvable sample bands: ${errs.length}, detected: ${found.length} (${(100 * found.length / errs.length).toFixed(1)}%)`);
console.log(`spurious bands (no true band within 8 px): ${spurious} of ${detectedAll} detected`);
console.log(`MW error: mean ${(mean * 100).toFixed(1)}%, 95th percentile ${(p95 * 100).toFixed(1)}%`);
const ok = laneFail === 0 && ladderFail <= 1 && found.length / errs.length > 0.95 && mean < 0.04 && spurious / detectedAll < 0.02;
console.log(ok ? 'robustness: pass' : 'robustness: FAIL');
process.exit(ok ? 0 : 1);
