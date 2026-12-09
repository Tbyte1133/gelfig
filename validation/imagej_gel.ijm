// ImageJ macro: the standard ImageJ gel-densitometry workflow, written out step by step so it
// runs the same way every time.
//
//   1. Convert to 8-bit and invert, so stained bands are high values (Coomassie: dark on light).
//   2. For each lane, take the row-average profile of a rectangle down the lane
//      (same as Analyze > Gels > Plot Lanes, or Plot Profile with the alt key).
//   3. Find band peaks with ImageJ's Array.findMaxima (prominence tolerance).
//   4. For each peak, draw a straight baseline between the lowest points either side (towards
//      the neighbouring bands) and integrate
//      the area above it (what you do by hand with the straight-line tool and the wand).
//   5. Size bands from the ladder lane with ImageJ's curve fitter: a straight-line fit of
//      log10(MW) against Rf (Fit.doFit "Straight Line").
//
// Run headless:
//   java -Djava.awt.headless=true -jar ij.jar -batch imagej_gel.ijm "image=gel.png;lanes=110,195;width=66;ladder=6;sizes=250,130;out=out.csv;tol=0.06"

args = getArgument();
image = value(args, "image"); out = value(args, "out");
laneX = split(value(args, "lanes"), ","); width = parseFloat(value(args, "width"));
ladder = parseInt(value(args, "ladder")) - 1;
sizes = split(value(args, "sizes"), ",");
tolFrac = parseFloat(value(args, "tol"));
invArg = value(args, "invert");
invertIt = (invArg != "0");

setBatchMode(true);
open(image);
run("8-bit");
if (invertIt) run("Invert");
H = getHeight();

nL = laneX.length;
profiles = newArray(0);
laneStart = newArray(nL);
peakY = newArray(0); peakArea = newArray(0); peakLane = newArray(0);

for (L = 0; L < nL; L++) {
	cx = parseFloat(laneX[L]);
	makeRectangle(round(cx - 0.35 * width), 0, round(0.7 * width), H);
	setKeyDown("alt");                 // row averages: a profile down the lane
	prof = getProfile();
	setKeyDown("none");
	Array.getStatistics(prof, pmin, pmax);
	tol = maxOf(4, tolFrac * (pmax - pmin));
	peaks = Array.findMaxima(prof, tol, 1); // 1 = ignore peaks touching the ends
	Array.sort(peaks);
	edge = round(0.015 * H);
	reach = round(0.08 * H);
	for (k = 0; k < peaks.length; k++) {
		p = peaks[k];
		if (p < edge || p > H - 1 - edge) continue;
		// feet of the peak: the lowest point between this band and its neighbour (or within
		// 8% of the gel height), which is where you would draw the baseline by hand
		lo = maxOf(0, p - reach); if (k > 0) lo = maxOf(lo, peaks[k - 1]);
		hi = minOf(H - 1, p + reach); if (k < peaks.length - 1) hi = minOf(hi, peaks[k + 1]);
		l = p; for (i = lo; i < p; i++) if (prof[i] < prof[l]) l = i;
		r = p; for (i = hi; i > p; i--) if (prof[i] < prof[r]) r = i;
		// straight baseline between the feet, area above it
		area = 0;
		for (i = l; i <= r; i++) {
			base = prof[l] + (prof[r] - prof[l]) * (i - l) / maxOf(1, r - l);
			if (prof[i] > base) area += prof[i] - base;
		}
		peakY = Array.concat(peakY, p);
		peakArea = Array.concat(peakArea, area * 0.7 * width);
		peakLane = Array.concat(peakLane, L);
	}
}

// ---- ladder: match marker bands to sizes, top to bottom, then fit log10(MW) against Rf
ly = newArray(0); la = newArray(0);
for (i = 0; i < peakY.length; i++) if (peakLane[i] == ladder) { ly = Array.concat(ly, peakY[i]); la = Array.concat(la, peakArea[i]); }
// more ladder peaks than marker bands: keep the strongest, as you would by eye
while (ly.length > sizes.length) {
	Array.getStatistics(la, amin);
	for (i = 0; i < la.length; i++) if (la[i] == amin) { ly = Array.deleteIndex(ly, i); la = Array.deleteIndex(la, i); break; }
}
n = minOf(ly.length, sizes.length);
rf = newArray(n); lg = newArray(n);
for (i = 0; i < n; i++) { rf[i] = ly[i] / H; lg[i] = log(parseFloat(sizes[i])) / log(10); }
Fit.doFit("Straight Line", rf, lg);
a = Fit.p(0); b = Fit.p(1); r2 = Fit.rSquared;

// ---- write results
f = File.open(out);
print(f, "# ImageJ " + getVersion() + ", ladder fit log10(kDa) = " + d2s(a, 5) + " + " + d2s(b, 5) + " * Rf, R^2 = " + d2s(r2, 5) + ", markers used = " + n);
print(f, "lane,band,y_px,rf,size_kDa,area");
for (L = 0; L < nL; L++) {
	k = 0;
	for (i = 0; i < peakY.length; i++) if (peakLane[i] == L) {
		k++;
		rr = peakY[i] / H;
		print(f, (L + 1) + "," + k + "," + peakY[i] + "," + d2s(rr, 4) + "," + d2s(pow(10, a + b * rr), 2) + "," + d2s(peakArea[i], 3));
	}
}
File.close(f);
print("ImageJ " + getVersion() + ": " + peakY.length + " bands, ladder R^2 = " + d2s(r2, 4));

function value(str, key) {
	parts = split(str, ";");
	for (i = 0; i < parts.length; i++) if (startsWith(parts[i], key + "=")) return substring(parts[i], lengthOf(key) + 1);
	return "";
}
