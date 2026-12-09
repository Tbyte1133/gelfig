/*
 * GelFig figure builder: produces a standalone SVG string.
 * Arial throughout, because most journals ask for it in figures.
 */
(function (root) {
  'use strict';

  const INK = '#1a1a1a';
  const BAR = '#2B3A9E';
  const MARK = '#D2456A';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmt(v) {
    if (v == null || !isFinite(v)) return '';
    return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(0) : v.toFixed(1);
  }

  function niceMax(v) {
    if (!(v > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  /**
   * spec: {
   *   image: { href, width, height },          // working image (already crop/contrast adjusted)
   *   gelWidth: number,                        // displayed gel width in px (default 460)
   *   lanes: [{ x, label, isLadder }],         // x in image px
   *   markers: [{ kDa, y }],                   // ladder sizes to label, y in image px
   *   labelAngle: 0 | 45 | 90,
   *   title: string,
   *   target: { label, y } | null,             // arrow on the right
   *   bars: { values: [{ lane, value }], yLabel } | null,
   *   fontSize: number (default 11)
   * }
   */
  function buildSVG(spec) {
    const fs = spec.fontSize || 11;
    const gw = spec.gelWidth || 460;
    const s = gw / spec.image.width;
    const gh = spec.image.height * s;
    const angle = spec.labelAngle || 0;

    // measure label space roughly (Arial average glyph ~0.55em)
    const longest = Math.max(1, ...spec.lanes.map(l => String(l.label || '').length));
    const labelSpan = longest * fs * 0.56;
    const topLabels = angle === 0 ? fs * 1.6 : angle === 45 ? labelSpan * 0.72 + fs : labelSpan + fs * 0.8;
    const titleH = spec.title ? fs * 2.2 : 0;
    const left = spec.markers.length ? fs * 4.6 : fs;
    const right = spec.target ? Math.max(fs * 3, String(spec.target.label).length * fs * 0.56 + fs * 2.4) : fs;
    const gelX = left, gelY = titleH + topLabels + 4;

    const bars = spec.bars && spec.bars.values.some(v => v.value != null) ? spec.bars : null;
    const barH = bars ? 120 : 0, barGap = bars ? fs * 1.8 : 0;
    const W = Math.ceil(gelX + gw + right);
    const H = Math.ceil(gelY + gh + barGap + barH + (bars ? fs * 1.2 : fs * 0.6));

    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif" font-size="${fs}" fill="${INK}">`);
    out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
    if (spec.title) out.push(`<text x="${gelX}" y="${fs * 1.3}" font-weight="bold" font-size="${fs * 1.15}">${esc(spec.title)}</text>`);

    // lane labels
    for (const l of spec.lanes) {
      const x = gelX + l.x * s;
      const y = gelY - 6;
      if (angle === 0) out.push(`<text x="${x.toFixed(1)}" y="${y}" text-anchor="middle">${esc(l.label)}</text>`);
      else out.push(`<text transform="translate(${x.toFixed(1)} ${y}) rotate(${-angle})" text-anchor="start">${esc(l.label)}</text>`);
    }

    // gel image
    out.push(`<image x="${gelX}" y="${gelY}" width="${gw.toFixed(2)}" height="${gh.toFixed(2)}" preserveAspectRatio="none" xlink:href="${spec.image.href}" href="${spec.image.href}"/>`);
    out.push(`<rect x="${gelX}" y="${gelY}" width="${gw.toFixed(2)}" height="${gh.toFixed(2)}" fill="none" stroke="${INK}" stroke-width="0.75"/>`);

    // MW markers
    if (spec.markers.length) {
      out.push(`<text x="${gelX - 8}" y="${gelY - 6}" text-anchor="end">kDa</text>`);
      let lastY = -Infinity;
      for (const m of spec.markers.slice().sort((a, b) => a.y - b.y)) {
        const y = gelY + m.y * s;
        if (y - lastY < fs * 0.95) continue; // skip labels that would collide
        lastY = y;
        out.push(`<line x1="${gelX - 5}" y1="${y.toFixed(1)}" x2="${gelX}" y2="${y.toFixed(1)}" stroke="${INK}" stroke-width="0.75"/>`);
        out.push(`<text x="${gelX - 8}" y="${(y + fs * 0.35).toFixed(1)}" text-anchor="end">${esc(m.kDa)}</text>`);
      }
    }

    // target arrow
    if (spec.target) {
      const y = gelY + spec.target.y * s;
      const x0 = gelX + gw + 4;
      out.push(`<path d="M${x0} ${y.toFixed(1)} l8 -4.5 v9 z" fill="${MARK}"/>`);
      out.push(`<text x="${x0 + 12}" y="${(y + fs * 0.35).toFixed(1)}">${esc(spec.target.label)}</text>`);
    }

    // densitometry bars, each centred under its own lane
    if (bars) {
      const top = gelY + gh + barGap;
      const bottom = top + barH;
      const max = niceMax(Math.max(...bars.values.map(v => v.value || 0)));
      const pitch = spec.lanes.length > 1 ? Math.abs(spec.lanes[1].x - spec.lanes[0].x) * s : gw / 3;
      const bw = Math.min(pitch * 0.55, 40);
      // axis
      out.push(`<line x1="${gelX}" y1="${top}" x2="${gelX}" y2="${bottom}" stroke="${INK}" stroke-width="0.75"/>`);
      out.push(`<line x1="${gelX}" y1="${bottom}" x2="${gelX + gw}" y2="${bottom}" stroke="${INK}" stroke-width="0.75"/>`);
      for (const t of [0, 0.5, 1]) {
        const y = bottom - t * barH;
        out.push(`<line x1="${gelX - 4}" y1="${y}" x2="${gelX}" y2="${y}" stroke="${INK}" stroke-width="0.75"/>`);
        out.push(`<text x="${gelX - 7}" y="${(y + fs * 0.35).toFixed(1)}" text-anchor="end">${fmt(max * t)}</text>`);
      }
      out.push(`<text transform="translate(${(gelX - fs * 3.2).toFixed(1)} ${(top + barH / 2).toFixed(1)}) rotate(-90)" text-anchor="middle">${esc(bars.yLabel || 'Relative intensity')}</text>`);
      for (const v of bars.values) {
        const lane = spec.lanes[v.lane];
        if (!lane) continue;
        const cx = gelX + lane.x * s;
        if (v.value == null) {
          out.push(`<text x="${cx.toFixed(1)}" y="${bottom - 4}" text-anchor="middle" fill="#888">n.d.</text>`);
          continue;
        }
        const h = (v.value / max) * barH;
        out.push(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${(bottom - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${BAR}"/>`);
        out.push(`<text x="${cx.toFixed(1)}" y="${(bottom - h - 4).toFixed(1)}" text-anchor="middle" font-size="${fs * 0.9}">${v.value.toFixed(2)}</text>`);
      }
    }

    out.push('</svg>');
    return { svg: out.join('\n'), width: W, height: H };
  }

  const api = { buildSVG, niceMax };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GelFigure = api;
})(typeof self !== 'undefined' ? self : this);
