# GelFig

Size, quantify and figure a protein gel or blot in your browser. GelFig finds the lanes and bands, sizes each band against your molecular weight marker, measures band volume, and exports a labelled figure (SVG/PNG) with a CSV of every band. Nothing is uploaded.

**[Open GelFig with the example gel →](https://tbyte1133.github.io/gelfig/?example)**

![GelFig analysis view: detected lanes and bands, with the selected lane's densitometry trace beside the gel](docs/analysis.png)

## About

I built GelFig because every gel I ran needed the same three jobs (size the bands, compare them between lanes, make a clean figure), and they usually meant three programs and a lot of copying numbers by hand. GelFig does all three from one measurement, so the figure and the numbers always agree.

## Before you start

- **Image:** PNG, JPEG or WebP of the gel or blot, straight from the imager. Convert TIFFs to PNG first (browsers can't open TIFF). Use the unedited image: GelFig measures the pixels it is given.
- **Marker:** know which molecular weight marker you loaded and in which lane. Presets cover Bio-Rad Precision Plus and Thermo PageRuler (prestained, Plus prestained, unstained). For anything else, type the sizes in.
- **For quantification:** include a dilution series of one sample on the same gel, so you can check the signal is in the linear range [3, 4].
- **Browser:** any current Chrome, Edge, Firefox or Safari.

## Procedure 1: Size the bands on a gel

1. Click **Open image** (or drop or paste the image onto the page).
2. Under **Bands are**, leave **Detect automatically**, unless the bands come out inverted. In that case choose *Dark on light* (Coomassie, silver) or *Light on dark* (fluorescence, chemiluminescence).
3. If the lanes are tilted, drag **Straighten** until they run vertically. Click **Crop** and drag a box around the lanes to remove wells, edges and labels.
4. Under **Lanes**, click **Find lanes**. Check that every lane has a box on it.
   - Wrong count: type the number of lanes in **Count**, then click **Find lanes** again.
   - Box in the wrong place: drag it. Double-click to add a lane. Select a lane and press **Delete** to remove it.
   - Use **Lane width** so the boxes cover the bands but not the gaps between lanes.
5. Name the lanes in the list under **Lanes**. These names go on the figure.
6. Under **Ladder**, choose the **Ladder lane** and the **Marker**. The status box should report every marker matched and a fit R² close to 1. If it doesn't, see *Troubleshooting*.
7. Adjust **Band sensitivity** until the trace beside the gel marks every real band and no noise.
8. Read the sizes in the band table. Click a lane to see its bands, or tick **All lanes**. Sizes marked *outside ladder* are extrapolated, so treat them as estimates.

## Procedure 2: Compare one protein across lanes

1. Complete Procedure 1.
2. Under **Measure and export**, enter the protein's name and expected size in kDa. GelFig picks the band within ±12% of that size in each lane and marks it in red.
3. Under **Bars relative to**, choose the reference lane, such as your control.
4. Check the dilution series first. Each halving of load should roughly halve the volume. If the top of the series flattens out, those bands are saturated: re-image with a shorter exposure rather than quantify them [3, 6].
5. Normalise to a loading control or total protein before you compare conditions [3, 4]. GelFig gives you raw background-subtracted volumes. Normalise in the CSV.
6. Click **Download CSV**. It lists every band with lane, size, Rf, volume, percentage of lane, and the value relative to the reference lane for the matched protein.

## Procedure 3: Make the figure

1. Click the **Figure** tab.
2. Under **Figure appearance**, add a title and choose the lane label angle and grayscale or colour.
3. Use **Black point**, **White point** and **Gamma** only to make the bands readable. These settings change the whole image evenly and never change the measurements, which follows journal image-integrity rules [7].
4. Click **Download SVG** for a figure you can edit (Illustrator, Inkscape, Figma or PowerPoint), or **Download PNG** for a 300 dpi image.
5. Keep the original image file and the CSV with your figure, because journals may ask for the raw data [3].

![Exported figure: gel with kDa markers, lane labels, an arrow at HSP70, and relative-intensity bars under each lane](docs/figure.png)

## Checks before you trust the numbers

| Check | Where | What you want |
|---|---|---|
| Every marker matched | Ladder status box | "10 markers matched" (or your marker's count) |
| Ladder fit | Ladder status box | R² ≥ 0.98. Below 0.95, a warning appears |
| Bands inside the ladder | Band table | No *outside ladder* flags on bands you report |
| Linear range | Dilution series lanes | Volume roughly halves with each two-fold dilution |
| No saturation | Trace beside the gel | No flat-topped peaks |

## Troubleshooting

| Problem | Fix |
|---|---|
| Lanes are found in the gaps | Set **Bands are** by hand. The automatic setting guessed the background wrong |
| Fewer markers matched than loaded | Raise **Band sensitivity**, or crop out the dye front. GelFig still aligns the markers it finds by best fit |
| Two close bands counted as one | Crop tighter and raise sensitivity. Bands closer than about 1% of the gel height can't be separated |
| Prestained marker sizes look off | Prestained markers run at *apparent* sizes that shift with gel chemistry. Use your lot's chart for your buffer system, and type the sizes in |
| TIFF won't open | Save it as PNG from your imager software or ImageJ [8] |

## Method notes

- **Sizing.** In SDS-PAGE, relative mobility falls roughly linearly with log molecular weight over a gel's working range [1, 2]. GelFig matches marker bands to sizes, then interpolates log(MW) between neighbouring markers (or fits one regression line, if you choose). If some markers are missing, every alignment of the marker list is tried and the best log-linear fit is kept.
- **Background.** Background is removed with a rolling-ball-style subtraction (a morphological opening) [5]. The profile is smoothed first, so the noise floor does not add a constant to every band.
- **Bands.** Bands are peaks ranked by prominence, using the same definition as `scipy.signal.find_peaks` [9]. The threshold is the higher of a fraction of the lane's strongest band and a multiple of the lane's own noise.
- **Volume.** Volume is the background-subtracted intensity summed across the band and the lane width.
- **Validation.** On 60 synthetic gels with known answers (3 to 12 lanes, realistic noise, smile and smear), GelFig found every lane and matched every ladder. It detected 99.6% of sample bands with no spurious bands, at a mean sizing error of 0.9% (95th percentile 1.8%). Run `npm test` to repeat this. Synthetic gels check the code is correct. They do not prove accuracy on your gels, so compare against your imager's software on a few real gels before relying on it.

## References

1. Laemmli UK (1970). Cleavage of structural proteins during the assembly of the head of bacteriophage T4. *Nature* 227:680–685. doi:10.1038/227680a0
2. Weber K, Osborn M (1969). The reliability of molecular weight determinations by dodecyl sulfate-polyacrylamide gel electrophoresis. *J Biol Chem* 244:4406–4412.
3. Taylor SC, Berkelman T, Yadav G, Hammond M (2013). A defined methodology for reliable quantification of Western blot data. *Mol Biotechnol* 55:217–226. doi:10.1007/s12033-013-9672-6
4. Taylor SC, Posch A (2014). The design of a quantitative western blot experiment. *BioMed Res Int* 2014:361590. doi:10.1155/2014/361590
5. Sternberg SR (1983). Biomedical image processing. *Computer* 16(1):22–34. doi:10.1109/MC.1983.1654163
6. Gassmann M, Grenacher B, Rohde B, Vogel J (2009). Quantifying Western blots: pitfalls of densitometry. *Electrophoresis* 30:1845–1855. doi:10.1002/elps.200800720
7. Rossner M, Yamada KM (2004). What's in a picture? The temptation of image manipulation. *J Cell Biol* 166:11–15. doi:10.1083/jcb.200406019
8. Schneider CA, Rasband WS, Eliceiri KW (2012). NIH Image to ImageJ: 25 years of image analysis. *Nat Methods* 9:671–675. doi:10.1038/nmeth.2089
9. Virtanen P, et al. (2020). SciPy 1.0: fundamental algorithms for scientific computing in Python. *Nat Methods* 17:261–272. doi:10.1038/s41592-019-0686-2

## For developers

There is no build step. Serve the folder (`npx serve .`) or open `index.html`. Tests need Node 18+ and no packages:

```
npm test
```

```
src/analysis.js    lanes, bands, background, ladder fit, quantification (no DOM)
src/synth.js       synthetic gels: the example and the test ground truth
src/figure.js      SVG figure builder
src/app.js         interface
tests/             analysis and robustness tests
```

I designed and built GelFig with Claude as a pair programmer. The synthetic ground-truth tests are how I keep the code honest.

## Also by me

[MethodFig](https://github.com/tbyte1133/methodfig): methods text to an editable step-by-step schematic. [SkinMap](https://github.com/tbyte1133/skinmap): skin temperature on a 3D body from CSV or Excel data.

MIT licence.
