// Run with: node tests/analysis.test.js
// Checks the analysis against synthetic gels where every band's true size and amount is known.
const assert = require('assert');
const A = require('../src/analysis.js');
const S = require('../src/synth.js');

let failures = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

function pipelineFromRGBA(gel) {
  const gray = A.toGray(gel.rgba, gel.width, gel.height);
  const polarity = A.detectPolarity(gray);
  return { polarity, signal: A.toSignal(gray, polarity) };
}

console.log('GelFig analysis tests');

test('findPeaks reports prominence like scipy', () => {
  const p = A.findPeaks(Float32Array.from([0, 1, 0.5, 3, 0, 2, 0]), {});
  assert.deepStrictEqual(p.map(x => x.index), [1, 3, 5]);
  assert.ok(Math.abs(p[0].prominence - 0.5) < 1e-6); // right base is the 0.5 dip before the taller peak
  assert.ok(Math.abs(p[1].prominence - 3) < 1e-6);
  assert.ok(Math.abs(p[2].prominence - 2) < 1e-6);
});

test('linearFit recovers a known line', () => {
  const f = A.linearFit([0, 1, 2, 3], [1, 3, 5, 7]);
  assert.ok(Math.abs(f.slope - 2) < 1e-9 && Math.abs(f.intercept - 1) < 1e-9 && f.r2 > 0.999999);
});

test('polarity: Coomassie-style image is dark bands on light', () => {
  const gel = S.exampleGel();
  assert.strictEqual(pipelineFromRGBA(gel).polarity, 'dark-bands');
});

test('lanes: finds all 7 lanes of the example gel within 3 px', () => {
  const gel = S.exampleGel();
  const { signal } = pipelineFromRGBA(gel);
  const { lanes } = A.detectLanes(signal, gel.width, gel.height);
  assert.strictEqual(lanes.length, 7, `found ${lanes.length}`);
  lanes.forEach((l, i) => assert.ok(Math.abs(l.x - gel.truth[i].x) <= 3, `lane ${i}: ${l.x} vs ${gel.truth[i].x}`));
});

test('ladder: all 10 Precision Plus bands matched, R² > 0.97', () => {
  const gel = S.exampleGel();
  const { signal } = pipelineFromRGBA(gel);
  const { lanes } = A.detectLanes(signal, gel.width, gel.height);
  const res = A.analyse(signal, gel.width, gel.height, {
    lanes, ladderIndex: 0, ladderSizes: A.LADDERS['bio-rad-precision-plus'].sizes, sensitivity: 0.5,
  });
  assert.ok(res.calibration.ok, res.calibration.warnings.join('; '));
  assert.strictEqual(res.calibration.points.length, 10);
  assert.ok(res.calibration.fit.r2 > 0.97, 'r2 ' + res.calibration.fit.r2);
});

test('MW: every sample band estimated within ±8% of its true size', () => {
  const gel = S.exampleGel();
  const { signal } = pipelineFromRGBA(gel);
  const { lanes } = A.detectLanes(signal, gel.width, gel.height);
  const res = A.analyse(signal, gel.width, gel.height, {
    lanes, ladderIndex: 0, ladderSizes: A.LADDERS['bio-rad-precision-plus'].sizes, sensitivity: 0.6,
  });
  const errors = [];
  for (let i = 1; i < gel.truth.length; i++) {
    for (const t of gel.truth[i].bands) {
      const found = res.lanes[i].bands.reduce((best, b) =>
        (!best || Math.abs(b.y - t.y) < Math.abs(best.y - t.y)) ? b : best, null);
      assert.ok(found && Math.abs(found.y - t.y) < 6, `lane ${i}: no band near ${t.kDa} kDa`);
      const err = Math.abs(found.kDa - t.kDa) / t.kDa;
      errors.push(err);
      assert.ok(err < 0.08, `lane ${i} ${t.kDa} kDa estimated ${found.kDa.toFixed(1)} (${(err * 100).toFixed(1)}%)`);
    }
  }
  const mean = errors.reduce((a, b) => a + b, 0) / errors.length;
  console.log(`       mean absolute MW error ${(mean * 100).toFixed(1)}% over ${errors.length} bands`);
});

test('quantification: 2-fold dilution series is recovered on the linear signal (±12%)', () => {
  const gel = S.exampleGel();
  const { lanes } = A.detectLanes(gel.signal, gel.width, gel.height);
  const res = A.analyse(gel.signal, gel.width, gel.height, {
    lanes, ladderIndex: 0, ladderSizes: A.LADDERS['bio-rad-precision-plus'].sizes, sensitivity: 0.6,
  });
  const rows = A.compareAtSize(res, 70, 0.12, 0);
  const rel = rows.slice(1, 5).map(r => r.relative);
  const expected = [1, 0.5, 0.25, 0.125];
  rel.forEach((r, i) => assert.ok(r != null && Math.abs(r - expected[i]) / expected[i] < 0.12,
    `lane ${i + 1}: ${r && r.toFixed(3)} vs ${expected[i]}`));
});

test('ladder with a missing top band still aligns by best fit', () => {
  const sizes = A.LADDERS['bio-rad-precision-plus'].sizes;
  const gel = S.makeGel({ width: 300, height: 500, seed: 3, lanes: [{ ladder: sizes.slice(1) }, { bands: [{ kDa: 45, amount: 1 }] }] });
  const { lanes } = A.detectLanes(gel.signal, gel.width, gel.height, { count: 2 });
  const res = A.analyse(gel.signal, gel.width, gel.height, { lanes, ladderIndex: 0, ladderSizes: sizes, sensitivity: 0.5 });
  assert.ok(res.calibration.ok);
  assert.strictEqual(res.calibration.points[0].kDa, 150);
  const b = res.lanes[1].bands[0];
  assert.ok(Math.abs(b.kDa - 45) / 45 < 0.08, 'est ' + b.kDa);
});

test('polarity: dark bands on a mid-grey scan (background darker than 50% grey) are still dark bands', () => {
  // real scans are often mid-grey; a median-vs-50% rule calls these "light bands"
  const gel = S.exampleGel();
  const dim = new Uint8ClampedArray(gel.rgba.length);
  for (let i = 0; i < dim.length; i += 4) { for (let c = 0; c < 3; c++) dim[i + c] = gel.rgba[i + c] * 0.45; dim[i + 3] = 255; }
  assert.strictEqual(A.detectPolarity(A.toGray(dim, gel.width, gel.height)), 'dark-bands');
});

test('fluorescence-style image (light bands on dark) is handled', () => {
  const gel = S.exampleGel();
  const inv = new Uint8ClampedArray(gel.rgba.length);
  for (let i = 0; i < inv.length; i += 4) { const v = 255 - gel.rgba[i + 1]; inv[i] = inv[i + 1] = inv[i + 2] = v; inv[i + 3] = 255; }
  const gray = A.toGray(inv, gel.width, gel.height);
  assert.strictEqual(A.detectPolarity(gray), 'light-bands');
  const signal = A.toSignal(gray, 'light-bands');
  const { lanes } = A.detectLanes(signal, gel.width, gel.height);
  assert.strictEqual(lanes.length, 7);
});

test('removing a band takes it out of % of lane and keeps it out at a new sensitivity', () => {
  const gel = S.exampleGel();
  const { lanes } = A.detectLanes(gel.signal, gel.width, gel.height);
  const opts = { lanes, ladderIndex: 0, ladderSizes: A.LADDERS['bio-rad-precision-plus'].sizes, sensitivity: 0.5 };
  const before = A.analyse(gel.signal, gel.width, gel.height, opts);
  const L = before.lanes[1];
  assert.ok(L.bands.length >= 2);
  const gone = L.bands[0];
  lanes[1].removed = [gone.y];
  for (const sens of [0.5, 0.7]) {
    const after = A.analyse(gel.signal, gel.width, gel.height, Object.assign({}, opts, { sensitivity: sens }));
    const M = after.lanes[1];
    assert.strictEqual(M.removed.length, 1, `sensitivity ${sens}`);
    assert.ok(Math.abs(M.removed[0].y - gone.y) < 3);
    assert.ok(!M.bands.some(b => Math.abs(b.y - gone.y) < 3), 'removed band still listed');
    const total = M.bands.reduce((s, b) => s + b.percent, 0);
    assert.ok(Math.abs(total - 100) < 1e-6, 'kept bands should sum to 100%, got ' + total);
    assert.strictEqual(M.removed[0].percent, null);
  }
});

test('removing a ladder band refits the ladder without it', () => {
  const gel = S.exampleGel();
  const { lanes } = A.detectLanes(gel.signal, gel.width, gel.height);
  const sizes = A.LADDERS['bio-rad-precision-plus'].sizes;
  const opts = { lanes, ladderIndex: 0, ladderSizes: sizes, sensitivity: 0.5 };
  const full = A.analyse(gel.signal, gel.width, gel.height, opts);
  assert.strictEqual(full.calibration.points.length, 10);
  lanes[0].removed = [full.lanes[0].bands[0].y]; // drop the 250 kDa marker
  const res = A.analyse(gel.signal, gel.width, gel.height, opts);
  assert.ok(res.calibration.ok);
  assert.strictEqual(res.calibration.points.length, 9);
  assert.strictEqual(res.calibration.points[0].kDa, 150, 'best fit should align the rest from 150 kDa');
});

console.log(failures ? `\n${failures} test(s) failed` : '\nall tests passed');
process.exit(failures ? 1 : 0);
