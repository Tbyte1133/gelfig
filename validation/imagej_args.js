// Prints the argument string for imagej_gel.ijm for one gel (used by run_imagej.sh).
const path = require('path');
const name = process.argv[2];
const g = require('./gels.json')[name];
const l = require(`./results/${name}_lanes.json`);
console.log([
  'image=' + path.resolve(__dirname, g.image),
  'lanes=' + l.lanes.map(x => x.x).join(','),
  'width=' + (g.width || l.lanes[0].width),
  'ladder=' + g.ladder,
  'sizes=' + g.sizes.join(','),
  'out=' + path.resolve(__dirname, `results/${name}_imagej.csv`),
  'tol=0.06',
  'invert=' + (l.polarity === 'dark-bands' ? 1 : 0),
].join(';'));
