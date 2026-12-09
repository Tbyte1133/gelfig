// Compare GelFig with ImageJ on the same gels and lanes, and with the ground truth where known.
// Reads results/<gel>_gelfig.csv, results/<gel>_imagej.csv (and example_truth.json),
// writes results/matched_bands.csv, results/summary.json and REPORT.md.
const fs = require('fs');
const path = require('path');
const here = p => path.join(__dirname, p);
const gels = JSON.parse(fs.readFileSync(here('gels.json'), 'utf8'));

function readCSV(file) {
  const lines = fs.readFileSync(here(file), 'utf8').split('\n').filter(Boolean);
  const meta = lines.filter(l => l.startsWith('#')).map(l => l.slice(2)).join(' ');
  const rows = lines.filter(l => !l.startsWith('#'));
  const head = rows[0].split(',');
  return { meta, rows: rows.slice(1).map(l => Object.fromEntries(l.split(',').map((v, i) => [head[i], v === '' ? null : isNaN(+v) ? v : +v]))) };
}

const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1));
function pearson(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}
function linfit(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  const b = sxy / sxx, a = my - b * mx;
  let ssr = 0, sst = 0;
  for (let i = 0; i < x.length; i++) { ssr += (y[i] - (a + b * x[i])) ** 2; sst += (y[i] - my) ** 2; }
  return { a, b, r2: 1 - ssr / sst };
}
const pct = v => `${(v * 100).toFixed(1)}%`;
const f2 = v => (v == null || !isFinite(v) ? '–' : v.toFixed(2));

/** Pair bands lane by lane: nearest position within `tol` px, each band used once. */
function pair(a, b, tol = 6) {
  const out = [];
  const lanes = new Set([...a.map(r => r.lane), ...b.map(r => r.lane)]);
  for (const L of lanes) {
    const A = a.filter(r => r.lane === L), B = b.filter(r => r.lane === L);
    const cand = [];
    for (const x of A) for (const y of B) { const d = Math.abs(x.y_px - y.y_px); if (d <= tol) cand.push([d, x, y]); }
    cand.sort((p, q) => p[0] - q[0]);
    const ua = new Set(), ub = new Set();
    for (const [d, x, y] of cand) { if (ua.has(x) || ub.has(y)) continue; ua.add(x); ub.add(y); out.push({ lane: L, a: x, b: y, dy: y.y_px - x.y_px }); }
  }
  return out;
}

const summary = {};
const matchedRows = ['gel,lane,gelfig_y_px,imagej_y_px,gelfig_kDa,imagej_kDa,imagej_kDa_same_markers,gelfig_volume,imagej_area'];
let md = [];

for (const [name, cfg] of Object.entries(gels)) {
  const G = readCSV(`results/${name}_gelfig.csv`), J = readCSV(`results/${name}_imagej.csv`);
  const lanesInfo = JSON.parse(fs.readFileSync(here(`results/${name}_lanes.json`), 'utf8'));
  const H = lanesInfo.height;
  const s = { gelfig_meta: G.meta, imagej_meta: J.meta };

  // ---- same marker assignment: refit ImageJ's peak positions to the marker bands GelFig chose
  const ladderG = G.rows.filter(r => r.lane === cfg.ladder && r.size_kDa != null && cfg.sizes.some(z => Math.abs(z - r.size_kDa) < 0.01));
  const ladderJ = J.rows.filter(r => r.lane === cfg.ladder);
  const same = [];
  for (const g of ladderG) {
    const j = ladderJ.reduce((best, r) => (!best || Math.abs(r.y_px - g.y_px) < Math.abs(best.y_px - g.y_px) ? r : best), null);
    if (j && Math.abs(j.y_px - g.y_px) <= 6) same.push({ rf: j.y_px / H, lg: Math.log10(g.size_kDa) });
  }
  const sameFit = same.length >= 2 ? linfit(same.map(p => p.rf), same.map(p => p.lg)) : null;
  for (const r of J.rows) r.kDa_same = sameFit ? 10 ** (sameFit.a + sameFit.b * (r.y_px / H)) : null;
  s.same_marker_fit_r2 = sameFit && sameFit.r2;

  const pairs = pair(G.rows, J.rows);
  for (const p of pairs) matchedRows.push([name, p.lane, p.a.y_px, p.b.y_px, f2(p.a.size_kDa), f2(p.b.size_kDa), f2(p.b.kDa_same), p.a.volume, p.b.area].join(','));
  s.bands_gelfig = G.rows.length;
  s.bands_imagej = J.rows.length;
  s.bands_matched = pairs.length;
  s.position_diff_px = { mean: mean(pairs.map(p => Math.abs(p.dy))), max: Math.max(...pairs.map(p => Math.abs(p.dy))) };
  const nonLadder = pairs.filter(p => p.lane !== cfg.ladder && p.a.size_kDa && p.b.kDa_same);
  s.size_diff_same_markers = { mean_abs_pct: mean(nonLadder.map(p => Math.abs(p.b.kDa_same - p.a.size_kDa_loglinear) / p.a.size_kDa_loglinear)) };
  // volumes: compare within-gel relative values (each tool normalised to its own reference band)
  const vol = pairs.filter(p => p.lane !== cfg.ladder);
  const gv = vol.map(p => p.a.volume), jv = vol.map(p => p.b.area);
  s.volume_pearson_r = pearson(gv.map(Math.log10), jv.map(Math.log10));
  summary[name] = s;

  md.push(`## ${name === 'example' ? 'Example gel (synthetic, known answers)' : 'Fibrinogen gel (real scan)'}`);
  md.push('');
  md.push(cfg.description + ` Marker: ${cfg.marker} in lane ${cfg.ladder}.`);
  md.push('');
  md.push('| | GelFig | ImageJ 1.54u |');
  md.push('|---|---|---|');
  md.push(`| Bands found | ${s.bands_gelfig} | ${s.bands_imagej} |`);
  md.push(`| Ladder fit (log-linear R²) | ${(G.meta.match(/R\^2 = ([\d.]+)/) || [])[1]} | ${(J.meta.match(/R\^2 = ([\d.]+)/) || [])[1]} |`);
  md.push(`| Bands found by both | ${s.bands_matched} | |`);
  md.push(`| Band position difference | mean ${s.position_diff_px.mean.toFixed(1)} px, max ${s.position_diff_px.max.toFixed(0)} px | |`);
  md.push(`| Size difference, same marker bands | mean ${pct(s.size_diff_same_markers.mean_abs_pct)} | |`);
  md.push(`| Volume agreement (Pearson r, log volumes, sample lanes) | ${s.volume_pearson_r.toFixed(3)} | |`);
  md.push('');

  if (name === 'example') {
    const truth = JSON.parse(fs.readFileSync(here('results/example_truth.json'), 'utf8'));
    const tb = truth.flatMap(l => l.bands.map(b => ({ lane: l.lane, y_px: b.y_px, kDa: b.kDa, load: b.load })));
    const score = (rows, sizeKey) => {
      const pp = pair(tb.filter(t => t.lane !== cfg.ladder), rows.filter(r => r.lane !== cfg.ladder));
      const errs = pp.filter(p => p.b[sizeKey]).map(p => Math.abs(p.b[sizeKey] - p.a.kDa) / p.a.kDa);
      return { found: pp.length, of: tb.filter(t => t.lane !== cfg.ladder).length, mean: mean(errs), max: Math.max(...errs) };
    };
    const gP = score(G.rows, 'size_kDa'), gL = score(G.rows, 'size_kDa_loglinear'), jL = score(J.rows, 'size_kDa');
    s.truth = { gelfig_point_to_point: gP, gelfig_loglinear: gL, imagej_loglinear: jL };
    md.push('Scored against the true band sizes:');
    md.push('');
    md.push('| | Sample bands found | Size error, mean | Size error, worst |');
    md.push('|---|---|---|---|');
    md.push(`| GelFig (between neighbouring markers, default) | ${gP.found} of ${gP.of} | ${pct(gP.mean)} | ${pct(gP.max)} |`);
    md.push(`| GelFig (single log-linear fit) | ${gL.found} of ${gL.of} | ${pct(gL.mean)} | ${pct(gL.max)} |`);
    md.push(`| ImageJ (single log-linear fit) | ${jL.found} of ${jL.of} | ${pct(jL.mean)} | ${pct(jL.max)} |`);
    md.push('');
    // dilution series of the 70 kDa band, lanes 2-5, relative to lane 2
    const at = (rows, lane, key) => { const t = tb.find(b => b.lane === lane && b.kDa === cfg.target_kDa); const r = rows.filter(x => x.lane === lane).reduce((best, x) => (!best || Math.abs(x.y_px - t.y_px) < Math.abs(best.y_px - t.y_px) ? x : best), null); return r && Math.abs(r.y_px - t.y_px) <= 6 ? r[key] : NaN; };
    md.push(`Relative amount of the ${cfg.target_kDa} kDa band, normalised to lane ${cfg.reference_lane} (1×):`);
    md.push('');
    md.push('| Lane | True load ratio | GelFig | ImageJ |');
    md.push('|---|---|---|---|');
    const tRef = tb.find(b => b.lane === cfg.reference_lane && b.kDa === cfg.target_kDa).load;
    s.dilution = [];
    for (let L = 2; L <= 7; L++) {
      const t = tb.find(b => b.lane === L && b.kDa === cfg.target_kDa);
      const g = at(G.rows, L, 'volume') / at(G.rows, cfg.reference_lane, 'volume');
      const j = at(J.rows, L, 'area') / at(J.rows, cfg.reference_lane, 'area');
      s.dilution.push({ lane: L, truth: t.load / tRef, gelfig: g, imagej: j });
      md.push(`| ${L} (${cfg.labels[L - 1]}) | ${(t.load / tRef).toFixed(3)} | ${g.toFixed(3)} | ${j.toFixed(3)} |`);
    }
    md.push('');
    md.push('Both tools read the rendered image, and the rendering saturates like real Coomassie stain does, so neither recovers the true ratios exactly at high loads. What matters here is that GelFig and ImageJ agree with each other.');
    md.push('');
  } else {
    // main band in each lane (the strongest band in the sample-band row) relative to the fibrinogen standard
    const main = (rows, key) => {
      const out = {};
      for (let L = 1; L <= cfg.lanes.length; L++) {
        if (L === cfg.ladder) continue;
        const c = rows.filter(r => r.lane === L && r.y_px > 500 && r.y_px < 590);
        if (c.length) out[L] = c.reduce((b, r) => (r[key] > b[key] ? r : b));
      }
      return out;
    };
    const mg = main(G.rows, 'volume'), mj = main(J.rows, 'area');
    const refG = mg[cfg.reference_lane].volume, refJ = mj[cfg.reference_lane].area;
    md.push(`Main band in each lane (y ≈ 545 px), relative to the fibrinogen standard (lane ${cfg.reference_lane}). GelFig's default size interpolates between neighbouring markers; "single fit" is one log-linear line, the same method as ImageJ. "Same markers" means ImageJ's band positions fitted to the marker bands GelFig chose; "own markers" uses the 9 marker bands the ImageJ workflow chose itself:`);
    md.push('');
    md.push('| Lane | GelFig relative | ImageJ relative | GelFig size, default (kDa) | GelFig size, single fit | ImageJ size, same markers | ImageJ size, own markers |');
    md.push('|---|---|---|---|---|---|---|');
    s.main_band = [];
    const rg = [], rj = [];
    for (let L = 1; L <= cfg.lanes.length; L++) {
      if (L === cfg.ladder) continue;
      const g = mg[L], j = mj[L];
      const vg = g ? g.volume / refG : NaN, vj = j ? j.area / refJ : NaN;
      if (isFinite(vg) && isFinite(vj) && L !== cfg.reference_lane) { rg.push(vg); rj.push(vj); }
      s.main_band.push({ lane: L, gelfig_rel: vg, imagej_rel: vj, gelfig_kDa: g && g.size_kDa, gelfig_kDa_loglinear: g && g.size_kDa_loglinear, imagej_kDa_same: j && j.kDa_same, imagej_kDa_own: j && j.size_kDa });
      md.push(`| ${L} (${cfg.labels[L - 1]}) | ${f2(vg)} | ${f2(vj)} | ${f2(g && g.size_kDa)} | ${f2(g && g.size_kDa_loglinear)} | ${f2(j && j.kDa_same)} | ${f2(j && j.size_kDa)} |`);
    }
    const ratio = rg.map((v, i) => rj[i] / v);
    s.main_band_relative = { pearson_r: pearson(rg, rj), imagej_over_gelfig_mean: mean(ratio), imagej_over_gelfig_sd: sd(ratio) };
    md.push('');
    const r = s.main_band_relative;
    md.push(`Relative amounts of the main band (lanes other than the standard): Pearson r = ${r.pearson_r.toFixed(3)}; ImageJ/GelFig ratio ${r.imagej_over_gelfig_mean.toFixed(2)} ± ${r.imagej_over_gelfig_sd.toFixed(2)} (mean ± SD, 1.00 = identical).`);
    md.push('');
  }
}

fs.writeFileSync(here('results/matched_bands.csv'), matchedRows.join('\n') + '\n');
fs.writeFileSync(here('results/summary.json'), JSON.stringify(summary, null, 1));
fs.writeFileSync(here('results/report_tables.md'), md.join('\n'));
console.log(md.join('\n'));
