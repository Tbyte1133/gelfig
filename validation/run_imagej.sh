#!/usr/bin/env bash
# Run the ImageJ macro on every gel, using the same lanes GelFig used (results/<gel>_lanes.json).
# Usage: IJ_JAR=/path/to/ij.jar ./run_imagej.sh
set -euo pipefail
cd "$(dirname "$0")"
: "${IJ_JAR:?set IJ_JAR to the path of the ImageJ ij.jar}"
# ImageJ macros expect a display; on a server without one, use a virtual display (Xvfb)
RUN=(java -jar "$IJ_JAR")
if [ -z "${DISPLAY:-}" ] && command -v xvfb-run >/dev/null; then RUN=(xvfb-run -a java -jar "$IJ_JAR"); fi
for gel in $(node -p "Object.keys(require('./gels.json')).join(' ')"); do
  "${RUN[@]}" -batch imagej_gel.ijm "$(node imagej_args.js "$gel")" 2>&1 | grep -v '^Picked up' || true
done
