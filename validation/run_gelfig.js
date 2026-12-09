// Run GelFig's analysis (the same code the web app uses) on each gel in gels.json.
// Writes results/<gel>_gelfig.csv and results/<gel>_lanes.json (the lanes both tools use).
const fs = require('fs');
const path = require('path');
const A = require('../src/analysis.js');
const S = require('../src/synth.js');
const { decodePNG } = require('./png.js');
const here = p => path.join(__dirname, p);
const gels = JSON.parse(fs.readFileSync(here('gels.json'), 'utf8'));
fs.mkdirSync(here('results'), { recursive: true });

// write the example gel and its ground truth so ImageJ can read the same image
function writeExample() {
  const g = S.exampleGel();
  const { encodePNG } = require('./pngwrite.js');
  fs.writeFileSync(here('gels/example_gel.png'), encodePNG(g.width, g.height, g.rgba));
  const truth = g.truth.map((l, i) => ({ lane: i + 1, x: l.x, bands: l.bands.map(b => ({ kDa: b.kDa, load: b.amount, y_px: +b.y.toFixed(2) })) }));
  fs.writeFileSync(here('results/example_truth.json'), JSON.stringify(truth, null, 1));
}

writeExample();
for (const [name, cfg] of Object.entries(gels)) {
  const img = decodePNG(here(cfg.image));
  const gray = A.toGray(img.rgba, img.width, img.height);
  const polarity = A.detectPolarity(gray);
  const signal = A.toSignal(gray, polarity);
  let lanes;
  if (cfg.lanes === 'auto') lanes = A.detectLanes(signal, img.width, img.height).lanes;
  else lanes = cfg.lanes.map(x => ({ x, width: cfg.width }));
  const res = A.analyse(signal, img.width, img.height, { lanes, ladderIndex: cfg.ladder - 1, ladderSizes: cfg.sizes, sensitivity: 0.5, method: 'point-to-point' });
  const lin = A.analyse(signal, img.width, img.height, { lanes, ladderIndex: cfg.ladder - 1, ladderSizes: cfg.sizes, sensitivity: 0.5, method: 'log-linear' });
  const rows = ['lane,band,y_px,rf,size_kDa,size_kDa_loglinear,outside_ladder,volume'];
  res.lanes.forEach((L, i) => L.bands.forEach((b, j) => {
    rows.push([i + 1, j + 1, b.y.toFixed(2), b.rf.toFixed(4), b.kDa == null ? '' : b.kDa.toFixed(2), lin.lanes[i].bands[j].kDa == null ? '' : lin.lanes[i].bands[j].kDa.toFixed(2), b.extrapolated ? 'yes' : '', b.volume.toFixed(3)].join(','));
  }));
  const cal = res.calibration;
  const head = `# GelFig, polarity ${polarity}, ladder ${cal && cal.ok ? `${cal.points.length} markers, log-linear R^2 = ${cal.fit.r2.toFixed(5)}` : 'not calibrated'}${cal && cal.warnings.length ? '; ' + cal.warnings.join(' ') : ''}`;
  fs.writeFileSync(here(`results/${name}_gelfig.csv`), head + '\n' + rows.join('\n') + '\n');
  fs.writeFileSync(here(`results/${name}_lanes.json`), JSON.stringify({ width: img.width, height: img.height, polarity, lanes: lanes.map(l => ({ x: +l.x.toFixed(1), width: l.width })) }, null, 1));
  console.log(`${name}: ${lanes.length} lanes, ${res.lanes.reduce((s, L) => s + L.bands.length, 0)} bands. ${head}`);
}
