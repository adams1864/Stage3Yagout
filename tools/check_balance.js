const fs = require('fs');
const path = require('path');
const s = fs.readFileSync(process.argv[2], 'utf8');
const stack = [];
const pairs = { '(': ')', '{': '}', '[': ']' };
for (let i = 0; i < s.length; i++) {
  const ch = s[i];
  const line = s.slice(0, i).split('\n').length;
  if (ch === '(' || ch === '{' || ch === '[') stack.push({ch, i, line});
  else if (ch === ')' || ch === '}' || ch === ']') {
    if (stack.length === 0) {
      console.log('Unmatched closing', ch, 'at index', i, 'line', line);
      process.exit(0);
    }
    const last = stack.pop();
    if (pairs[last.ch] !== ch) {
      console.log('Mismatched pair at index', i, 'line', line, 'expected', pairs[last.ch], 'but got', ch);
      console.log('last open at index', last.i, 'line', last.line, 'char', last.ch);
      process.exit(0);
    }
  }
}
if (stack.length) {
  const last = stack.pop();
  console.log('Unclosed', last.ch, 'at index', last.i, 'line', last.line);
} else {
  console.log('All balanced');
}
