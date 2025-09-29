const fs = require('fs');
const s = fs.readFileSync(process.argv[2], 'utf8');
let i = 0;
const stack = [];
const pairs = { '(': ')', '{': '}', '[': ']' };
let inSingle = false, inDouble = false, inBack = false, inLineComment = false, inBlockComment = false, prev = '';
for (i = 0; i < s.length; i++) {
  const ch = s[i];
  const next = s[i+1];
  if (inLineComment) {
    if (ch === '\n') inLineComment = false;
    prev = ch; continue;
  }
  if (inBlockComment) {
    if (prev === '*' && ch === '/') inBlockComment = false;
    prev = ch; continue;
  }
  if (!inSingle && !inDouble && !inBack) {
    if (ch === '/' && next === '/') { inLineComment = true; i++; prev=''; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i++; prev=''; continue; }
  }
  if (!inDouble && !inBack && ch === "'") { inSingle = !inSingle; prev = ch; continue; }
  if (!inSingle && !inBack && ch === '"') { inDouble = !inDouble; prev = ch; continue; }
  if (!inSingle && !inDouble && ch === '`') { inBack = !inBack; prev = ch; continue; }
  if (inSingle || inDouble || inBack) { prev = ch; continue; }
  if (ch === '(' || ch === '{' || ch === '[') stack.push({ch, i, line: s.slice(0,i).split('\n').length});
  else if (ch === ')' || ch === '}' || ch === ']') {
    if (stack.length === 0) { console.log('Unmatched closing', ch, 'at', i, 'line', s.slice(0,i).split('\n').length); process.exit(1); }
    const last = stack.pop();
    if (pairs[last.ch] !== ch) {
      console.log('MISMATCH at', i, 'got', ch, 'expected', pairs[last.ch], 'last open', last.ch, 'open line', last.line);
      console.log('Context around open:'); console.log(s.slice(Math.max(0,last.i-40), last.i+40));
      console.log('Context around close:'); console.log(s.slice(Math.max(0,i-40), i+40));
      process.exit(1);
    }
  }
  prev = ch;
}
if (stack.length) { const last = stack.pop(); console.log('Unclosed', last.ch, 'at', last.i, 'line', last.line); console.log(s.slice(Math.max(0,last.i-40), last.i+40)); process.exit(1); }
console.log('All balanced');
