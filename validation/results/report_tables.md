## Example gel (synthetic, known answers)

GelFig's synthetic example gel (Coomassie-style rendering). Every band's true size and load is known. Marker: Bio-Rad Precision Plus in lane 1.

| | GelFig | ImageJ 1.54u |
|---|---|---|
| Bands found | 35 | 35 |
| Ladder fit (log-linear R²) | 0.99806 | 0.99808 |
| Bands found by both | 35 | |
| Band position difference | mean 0.4 px, max 2 px | |
| Size difference, same marker bands | mean 0.3% | |
| Volume agreement (Pearson r, log volumes, sample lanes) | 0.933 | |

Scored against the true band sizes:

| | Sample bands found | Size error, mean | Size error, worst |
|---|---|---|---|
| GelFig (between neighbouring markers, default) | 25 of 25 | 0.9% | 1.7% |
| GelFig (single log-linear fit) | 25 of 25 | 2.4% | 4.7% |
| ImageJ (single log-linear fit) | 25 of 25 | 2.5% | 4.6% |

Relative amount of the 70 kDa band, normalised to lane 2 (1×):

| Lane | True load ratio | GelFig | ImageJ |
|---|---|---|---|
| 2 (1x) | 1.000 | 1.000 | 1.000 |
| 3 (1/2x) | 0.500 | 0.549 | 0.579 |
| 4 (1/4x) | 0.250 | 0.290 | 0.323 |
| 5 (1/8x) | 0.125 | 0.153 | 0.255 |
| 6 (37 C) | 0.219 | 0.249 | 0.344 |
| 7 (41 C) | 0.906 | 0.951 | 0.952 |

Both tools read the rendered image, and the rendering saturates like real Coomassie stain does, so neither recovers the true ratios exactly at high loads. What matters here is that GelFig and ImageJ agree with each other.

## Fibrinogen gel (real scan)

Coomassie-stained SDS-PAGE: lanes 1-5 and 8-10 particle samples, lane 6 PageRuler Plus Prestained, lane 7 fibrinogen standard. Marker: Thermo PageRuler Plus Prestained in lane 6.

| | GelFig | ImageJ 1.54u |
|---|---|---|
| Bands found | 42 | 36 |
| Ladder fit (log-linear R²) | 0.98995 | 0.99288 |
| Bands found by both | 31 | |
| Band position difference | mean 1.1 px, max 6 px | |
| Size difference, same marker bands | mean 1.2% | |
| Volume agreement (Pearson r, log volumes, sample lanes) | 0.617 | |

Main band in each lane (y ≈ 545 px), relative to the fibrinogen standard (lane 7). GelFig's default size interpolates between neighbouring markers; "single fit" is one log-linear line, the same method as ImageJ. "Same markers" means ImageJ's band positions fitted to the marker bands GelFig chose; "own markers" uses the 9 marker bands the ImageJ workflow chose itself:

| Lane | GelFig relative | ImageJ relative | GelFig size, default (kDa) | GelFig size, single fit | ImageJ size, same markers | ImageJ size, own markers |
|---|---|---|---|---|---|---|
| 1 (P1) | 0.26 | 0.29 | 57.28 | 58.89 | 59.12 | 50.59 |
| 2 (P2) | 0.33 | 0.37 | 56.25 | 57.07 | 57.57 | 49.47 |
| 3 (P3) | 0.03 | 0.05 | 56.48 | 57.48 | 57.95 | 49.75 |
| 4 (P4) | 0.18 | 0.22 | 56.12 | 56.85 | 57.19 | 49.20 |
| 5 (P5) | 0.22 | 0.26 | 56.18 | 56.95 | 57.57 | 49.47 |
| 7 (Fib std) | 1.00 | 1.00 | 55.84 | 56.36 | 56.43 | 48.65 |
| 8 (P8) | 0.29 | 0.30 | 58.35 | 60.79 | 61.12 | 52.02 |
| 9 (P9) | 0.08 | 0.11 | 60.57 | 64.84 | 65.31 | 55.01 |
| 10 (P10) | 0.21 | 0.21 | 62.33 | 68.11 | 68.42 | 57.20 |

Relative amounts of the main band (lanes other than the standard): Pearson r = 0.990; ImageJ/GelFig ratio 1.21 ± 0.19 (mean ± SD, 1.00 = identical).
