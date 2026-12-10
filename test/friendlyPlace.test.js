const test = require('node:test');
const assert = require('node:assert/strict');
const intake = require('../src/routes/intake');
const { unknownPlace } = require('../src/routes/advisor');

const state = (unknown, extra = {}) => ({ ...intake.startState({ preferences: {} }, `I want to go to ${unknown}`, { unknownPlace: unknown }), ...extra });

test('[WORDING] California is offered as Southern California with a plain yes / no, and keeps what was typed', () => {
  const step = intake.nextStep(state('California'));
  assert.equal(step.kind, 'ask');
  assert.match(step.text, /Did you mean Southern California\?/);
  assert.deepEqual(step.chips.map((c) => c.label), ['Yes, Southern California', 'No, I meant California']);
});

test('[WORDING] a typo close to a covered place gets a "did you mean" question', () => {
  assert.match(intake.nextStep(state('Flordia')).text, /Did you mean Florida\?/);
  assert.match(intake.nextStep(state('Colarado')).text, /Did you mean Colorado\?/);
});

test('[WORDING] a place we cannot price is welcomed warmly and offers three helpful choices', () => {
  const step = intake.nextStep(state('Oregon'));
  assert.match(step.text, /Oregon sounds lovely!/);
  assert.match(step.text, /never guess prices/);
  assert.deepEqual(step.chips.map((c) => c.value), ['links', 'note', 'closest']);
});

test('[WORDING] saying "No" to the suggestion moves on to the friendly choices', () => {
  const step = intake.nextStep(state('California', { declined: true }));
  assert.match(step.text, /California sounds lovely!/);
});

test('[WORDING] a cabin within a drive of home is not an unknown far-away place', () => {
  const profile = { preferences: { stayTypes: ['cabin'] } };
  assert.equal(unknownPlace(profile, 'We want a quiet cabin by the water within 90 minutes of Fort Worth, Texas.'), null);
});
