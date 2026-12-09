# GelFig vs ImageJ: validation

This folder compares GelFig with ImageJ, the standard free tool for gel densitometry, on the same two gels with the same lanes. Everything needed to re-run it is here: the gels, the ImageJ macro, the scripts and the results.

## What was compared

| | |
|---|---|
| Gels | 1. GelFig's synthetic example gel, where every band's true size and load is known. 2. A real Coomassie-stained SDS-PAGE gel (`gels/gel_fibrinogen.png`): lanes 1–5 and 8–10 particle samples, lane 6 Thermo PageRuler Plus Prestained, lane 7 fibrinogen standard. |
| GelFig | The analysis code in `src/analysis.js` (the same code the web app runs), default settings: band sensitivity 0.5, sizes interpolated between neighbouring markers. |
| ImageJ | ImageJ 1.54u (public domain, NIH), compiled from the official source at github.com/imagej/ImageJ. Run through `imagej_gel.ijm`, which follows the usual manual Gel Analyzer steps: lane profile, peaks, straight baseline between the valleys, peak area, and a log-linear marker fit with ImageJ's own curve fitter. |
| Lanes | Identical in both tools. On the example gel they are GelFig's automatic lanes. On the real gel they were placed by hand (see *Problems this found*). |

## Results

### Example gel (synthetic, known answers)

| | GelFig | ImageJ 1.54u |
|---|---|---|
| Bands found | 35 | 35 |
| Ladder fit (log-linear R²) | 0.998 | 0.998 |
| Band position difference between tools | mean 0.4 px, max 2 px | |
| Size difference, same marker bands and method | mean 0.3% | |

Scored against the true sizes of the 25 sample bands:

| Method | Bands found | Size error, mean | Size error, worst |
|---|---|---|---|
| GelFig, between neighbouring markers (default) | 25 of 25 | 0.9% | 1.7% |
| GelFig, single log-linear fit | 25 of 25 | 2.4% | 4.7% |
| ImageJ, single log-linear fit | 25 of 25 | 2.5% | 4.6% |

Relative amount of the 70 kDa band, normalised to the 1× lane:

| Lane | True | GelFig | ImageJ |
|---|---|---|---|
| ½× | 0.500 | 0.549 | 0.579 |
| ¼× | 0.250 | 0.290 | 0.323 |
| ⅛× | 0.125 | 0.153 | 0.255 |
| 37 °C | 0.219 | 0.249 | 0.344 |
| 41 °C | 0.906 | 0.951 | 0.952 |

The synthetic stain saturates like real Coomassie, so neither tool hits the true ratios exactly. GelFig is closer on faint bands. ImageJ's straight baseline sits low under faint bands that ride on lane haze, so it counts some of the haze as band.

![Example gel with lanes, GelFig bands (blue, left edge) and ImageJ bands (pink, right edge)](results/example_overlay.png)

### Real gel (fibrinogen)

| | GelFig | ImageJ 1.54u |
|---|---|---|
| Bands found | 42 | 36 |
| Ladder fit (log-linear R²) | 0.990 | 0.993 |
| Bands found by both | 31 | |
| Band position difference between tools | mean 1.1 px, max 6 px | |
| Size difference, same marker bands and method | mean 1.2% | |

Main band in each lane, relative to the fibrinogen standard (lane 7):

| Lane | GelFig relative | ImageJ relative | GelFig size, default (kDa) | GelFig size, single fit | ImageJ size, same markers | ImageJ size, own markers |
|---|---|---|---|---|---|---|
| P1 | 0.26 | 0.29 | 57.3 | 58.9 | 59.1 | 50.6 |
| P2 | 0.33 | 0.37 | 56.3 | 57.1 | 57.6 | 49.5 |
| P3 | 0.03 | 0.05 | 56.5 | 57.5 | 58.0 | 49.8 |
| P4 | 0.18 | 0.22 | 56.1 | 56.9 | 57.2 | 49.2 |
| P5 | 0.22 | 0.26 | 56.2 | 57.0 | 57.6 | 49.5 |
| Fib std | 1.00 | 1.00 | 55.8 | 56.4 | 56.4 | 48.7 |
| P8 | 0.29 | 0.30 | 58.4 | 60.8 | 61.1 | 52.0 |
| P9 | 0.08 | 0.11 | 60.6 | 64.8 | 65.3 | 55.0 |
| P10 | 0.21 | 0.21 | 62.3 | 68.1 | 68.4 | 57.2 |

Relative amounts of the main band agree closely between the tools: Pearson r = 0.990. ImageJ reads about 1.2× higher on average (ratio 1.21 ± 0.19), because the two methods remove background differently (straight line between valleys vs rolling ball). Given the same marker bands and the same single-fit method, sizes agree within about 1%.

![Fibrinogen gel with lanes, GelFig bands (blue, left edge) and ImageJ bands (pink, right edge)](results/fibrinogen_overlay.png)

## Problems this found

| Problem | Tool | Status |
|---|---|---|
| Band polarity misread on mid-grey scans. The background of this gel is about 110/255, and the old rule (median vs 50% grey) called the bands light on dark. | GelFig | **Fixed.** GelFig now compares the tails of the intensity distribution, with a new test for mid-grey scans. |
| Automatic lane finding found 1 lane instead of 10. Most lanes hold a single thin band and the scan shading is uneven. | GelFig | Open. Place or adjust lanes by hand (drag, double-click, Delete), as was done here. |
| Noise streaks in faint lanes counted as bands: GelFig 6 in P3 and 4 in P9; ImageJ 1 to 3 per lane in P1, P3, P9 and P10. | Both | Open. Lower **Band sensitivity** for faint lanes, and check the trace before reporting them. |
| The marker lane shows 11 bands, but PageRuler Plus Prestained has 9. Which 9 count as markers changes the main band's size from about 49 kDa to about 56 kDa. | Gel | Confirm the marker bands by eye (or from the colour of the prestained bands) before reporting sizes. |
| Bands in lanes 8–10 slope upward to the right, so their sizes drift up by about 10%. | Gel | Straighten the image before sizing. |

## Limits of this comparison

- The ImageJ macro automates what an analyst usually does by hand. Hand-drawn baselines vary between people, so this is one consistent version of the ImageJ method, not every possible one.
- One real gel and one synthetic gel. That is enough to check the two tools agree and to find problems, but it is not a formal method validation.
- Relative amounts are only meaningful in the stain's linear range. Lane 7 is heavily loaded and probably saturated, which affects both tools equally as the reference.

## Re-run it

Needs Node 18+, Java 8+, ImageJ's `ij.jar` and, for the overlay images only, Python with Pillow.

```
node run_gelfig.js                        # GelFig results + the lanes both tools use
IJ_JAR=/path/to/ij.jar ./run_imagej.sh    # ImageJ results (uses a virtual display if there is no screen)
node compare.js                           # tables in results/report_tables.md, data in results/*.csv
python plot_overlay.py                    # overlay images
```

## Files

```
gels/                      the two gel images
gels.json                  gel details: marker, sizes, ladder lane, lane positions, labels
imagej_gel.ijm             ImageJ macro (standard gel densitometry workflow)
run_gelfig.js, run_imagej.sh, imagej_args.js, compare.js, plot_overlay.py
png.js, pngwrite.js        PNG reading and writing for Node (no packages)
results/*_gelfig.csv       every band GelFig found: lane, position, Rf, size, volume
results/*_imagej.csv       every band ImageJ found: lane, position, Rf, size, area
results/matched_bands.csv  bands found by both, side by side
results/example_truth.json true sizes and loads for the synthetic gel
results/summary.json       all summary numbers
```

ImageJ is in the public domain (developed at the US National Institutes of Health). Schneider CA, Rasband WS, Eliceiri KW (2012). NIH Image to ImageJ: 25 years of image analysis. *Nat Methods* 9:671–675.
