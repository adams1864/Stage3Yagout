const fs = require('fs');
const s = fs.readFileSync(require('path').resolve(process.argv[2]), 'utf8');
function count(re) { const m = s.match(re); return m ? m.length : 0; }
console.log('len', s.length);
console.log('backticks', count(/`/g));
console.log('(', count(/\(/g), ')', count(/\)/g));
console.log('{', count(/\{/g), '}', count(/\}/g));
console.log("singleQuotes", count(/'/g), "doubleQuotes", count(/\"/g));
console.log('/*', count(/\/\*/g), '*/', count(/\*\//g));
console.log('lines', s.split('\n').length);
// print around suspicious region
const lines = s.split('\n');
for (let i=230;i<270;i++) console.log(i+1, lines[i]);
