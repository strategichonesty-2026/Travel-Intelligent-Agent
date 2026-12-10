const test = require('node:test');
const assert = require('node:assert/strict');
const clarity = require('../src/views/reportClarity');

const ORIGINAL = (b) => `We haven't found a complete vacation within $${b} yet. But we have a few ideas we can explore.`;
const opt = (id, flightTotal, total) => ({
  id, shortName: id, type: 'beach_hotel',
  cost: { currency: 'USD', total, lines: [
    { key: 'flights', total: flightTotal, mandatory: true },
    { key: 'accommodation', total: 1500, mandatory: true, status: 'ESTIMATED' },
    { key: 'food', total: 500, mandatory: true, status: 'ESTIMATED' },
  ] },
});
const report = (budget, options) => ({ choices: { budget, currency: 'USD' }, profile: {}, options });

test('[WORDING] when every option lacks a flight price and costs so far fit, the line says so plainly', () => {
  const line = clarity.plainBudgetLine(report(4000, [opt('a', null, 2300), opt('b', null, 2900)]), ORIGINAL('4,000'));
  assert.match(line, /none of the options has a flight price yet/);
  assert.match(line, /\$4,000/);
  assert.ok(!/haven't found/.test(line));
});

test('[WORDING] the original line stays when the known costs already pass the budget', () => {
  assert.equal(clarity.plainBudgetLine(report(2000, [opt('a', null, 2300), opt('b', null, 2900)]), ORIGINAL('2,000')), null);
});

test('[WORDING] the original line stays when an option already has its flight price', () => {
  assert.equal(clarity.plainBudgetLine(report(4000, [opt('a', 600, 2900), opt('b', null, 2300)]), ORIGINAL('4,000')), null);
});

test('[WORDING] no budget given: nothing changes', () => {
  assert.equal(clarity.plainBudgetLine({ choices: {}, profile: {}, options: [opt('a', null, 2300)] }, ORIGINAL('4,000')), null);
});
