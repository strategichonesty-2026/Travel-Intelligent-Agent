const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'public', 'advisor', 'advisor.css'), 'utf8');
const print = css.slice(css.indexOf('@media print'));

test('[PRINT] the first panel is not pushed to a new page, and printed links do not widen the cost tables', () => {
  assert.match(print, /:not\(\.panel\) \+ \.panel \{ break-before: auto; \}/);
  assert.match(print, /\.bt-link::after \{ display: none; \}/);
  assert.match(print, /\.trip-card table \{ table-layout: fixed; width: 100%; \}/);
});
