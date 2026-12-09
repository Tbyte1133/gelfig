# GelFig

**Gel image in, sized and quantified figure out.** GelFig finds the lanes and bands on a protein gel, sizes every band against the molecular weight ladder, measures band intensity, and exports a labelled figure ready for a paper. It runs entirely in the browser: no install, no upload, no account.

**[Try it with the example gel →](https://tbyte1133.github.io/gelfig/?example)**

![GelFig analysis view: detected lanes and bands, with the selected lane's densitometry trace drawn beside the gel on the same vertical axis](docs/analysis.png)

## Why I built it

After running SDS and native PAGE, the same three things come up every time: what size is that band, how much of it is there compared with the control, and how do I turn the scan into a clean figure. Those three jobs usually live in three tools (the imager's software, ImageJ, and Illustrator or PowerPoint), with numbers copied between them by hand. GelFig does all three in one place, so the figure and the numbers come from the same measurement.

## What it does

1. **Open a gel image** (PNG, JPEG, WebP; drop, paste or browse). It detects whether bands are dark on light (Coomassie, silver) or light on dark (fluorescence) by itself. Straighten and crop if needed.
2. **Lanes are found automatically.** Drag a lane to adjust it, double-click to add one, or press Delete to remove one.
3. **Pick the ladder lane and marker.** Presets for Bio-Rad Precision Plus and Thermo PageRuler (prestained, Plus prestained, unstained), or type your own sizes. Every band gets a size in kDa. Bands outside the ladder range are flagged as extrapolated.
4. **Name your protein and its size.** GelFig finds the matching band in each lane and plots its intensity relative to a reference lane, as bars that sit directly under the lanes they measure.
5. **Export.** SVG (editable in Illustrator, Inkscape, Figma or PowerPoint), 300 dpi PNG, and a CSV of every band.

![Exported figure: gel with kDa markers, lane labels, an arrow at HSP70, and relative-intensity bars under each lane](docs/figure.png)

## How it works

All analysis is in [`src/analysis.js`](src/analysis.js): plain functions with no DOM access, so the same code runs in the browser and in the tests.

- **Lanes.** The column profile is averaged down the gel and its background removed. Lanes stain very differently (a ladder can be four times as dark as a faint sample), so the profile is compressed until any lane clearly above background counts the same. The lane spacing then comes from its autocorrelation. Each lane centre is the midpoint of the half-maximum crossings either side of its plateau.
- **Background.** Background is removed with a morphological opening (a minimum filter followed by a maximum filter), which is the 1D version of a rolling-ball subtraction. The profile is smoothed first. Without that, the minimum filter sits on the noise floor and adds a constant to every band, which inflates faint bands most and distorts dilution ratios.
- **Bands.** Bands are peaks found by topographic prominence (the same definition as `scipy.signal.find_peaks`). The threshold is whichever is higher: a fraction of the lane's strongest band, or a multiple of the lane's own noise (a robust MAD estimate). The second floor stops a faint lane from turning its noise into bands. Each band's position is an intensity-weighted centroid, and its volume is the background-subtracted integral.
- **Sizing.** Ladder bands are matched to the marker sizes. If some markers are missing (run off the gel, too faint), every contiguous alignment is tried and the one with the best log-linear fit wins. Sizes are interpolated in log(MW) between neighbouring markers (or from a single regression line, if you prefer), and R² is reported.
- **Image integrity.** Contrast and gamma settings apply to the whole image and only to the figure. Measurements always use the original pixels, in line with journal image-integrity guidelines.

## Validation

Because every band in a synthetic gel has a known size and amount, [`src/synth.js`](src/synth.js) generates gels with a realistic look (uneven destain, lane haze, smiling bands, pixel noise) and the tests check the analysis against that ground truth.

```
npm test
```

| Check | Result |
|---|---|
| 60 random gels (3–12 lanes, 400–1,100 px wide) | all lanes found, all ladders matched |
| Sample bands detected | 99.6% (853 of 856 resolvable bands) |
| Spurious bands | 0 of 920 |
| Size error | 0.9% mean, 1.8% 95th percentile |
| Two-fold dilution series, linear signal | each step within 12% of the expected ratio |

Synthetic gels are a correctness check, not proof of accuracy on real ones. **Next step:** compare against Image Lab and ImageJ densitometry on a set of real Coomassie gels and western blots, and publish that comparison here.

## Limits worth knowing

- Densitometry is only meaningful in the linear range of your stain and imager. Saturated bands read low, so run a dilution series of your samples (as the example gel does).
- Prestained markers run at *apparent* sizes that shift with gel chemistry and buffer. Use your marker lot's chart for the system you ran.
- TIFFs need converting to PNG first, because browsers cannot open them. 16-bit scans are reduced to 8-bit.

## Run it locally

There is no build step. Open `index.html` in a browser, or serve the folder:

```
npx serve .
```

Tests need Node 18 or newer and nothing else (`npm test`).

## Files

```
index.html          page
styles.css          styles
src/analysis.js     lanes, bands, background, ladder fit, quantification (no DOM)
src/synth.js        synthetic gel generator (example gel + test ground truth)
src/figure.js       SVG figure builder
src/app.js          UI wiring
tests/              analysis and robustness tests (Node, no dependencies)
```

## How this was built

I designed and built GelFig with Claude as a pair programmer. I set the scientific requirements (what a lab actually needs from a gel figure, sensible ladder handling, image-integrity rules), and the synthetic ground-truth tests are how I kept the AI-written code honest.

## Also by me

[MethodFig](https://github.com/tbyte1133/methodfig): methods text to an editable step-by-step schematic.

MIT licence.
