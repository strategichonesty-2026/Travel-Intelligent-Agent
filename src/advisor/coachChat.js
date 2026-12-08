/**
 * Trip chat with a coach's answer to "Which one do you recommend?" (owner review 2026-12-08,
 * plain-English report card, fix 1).
 *
 * Wraps the frozen conversation engine (src/advisor/conversation.js) without changing it. A short
 * "which do you recommend" question gets the same pick as the "My pick" box at the top of the trip
 * report, in plain words, with no AI call. Every other message goes to the engine unchanged.
 * Messages with any digits go to the engine too, so its privacy handling always applies to them.
 */

const conversation = require('./conversation');

const RECOMMEND = /\b(which|what)\b.*\b(recommend|suggest|pick|choose|go with|book)\b|\byour (pick|choice|recommendation)\b|\bwhich (one )?is (the )?best\b|\bwhat(?: is|'s) (?:the )?best\b|\bshould (we|i) (go with|pick|choose|book)\b/;

function isRecommendQuestion(message) {
  const t = String(message || '').toLowerCase().trim();
  return t.length > 0 && t.length <= 120 && !/\d/.test(t) && RECOMMEND.test(t);
}

/** The pick shown at the top of the report, said in two or three short sentences. */
function recommendReply(report) {
  const { buildFirstScreen } = require('./firstScreen');
  const clarity = require('../views/reportClarity');
  const { reportPick } = require('../views/myPick');
  const pick = reportPick(buildFirstScreen(clarity.diverseReport(report)));
  if (!pick) return 'I have no option to pick yet. Tell me a bit more about the trip, and I will look again.';
  const soFar = pick.title === 'My pick so far';
  const lead = soFar ? `Nothing I priced fits your budget yet. My pick so far is ${pick.name}.` : `My pick is ${pick.name}.`;
  const ask = soFar ? 'Want me to look for something cheaper?' : 'Want me to look for something cheaper, or compare it with another option?';
  return `${lead} ${pick.why} ${pick.cost} ${ask}`.replace(/\s+/g, ' ').trim();
}

/** Same shape as conversation.handleMessage: { trip (updated copy), reply, change }. */
async function handleMessage(trip, text, opts = {}) {
  const message = String(text || '').slice(0, 500).trim();
  if (!isRecommendQuestion(message) || !(trip.report?.options || []).length) return conversation.handleMessage(trip, text, opts);
  const updated = JSON.parse(JSON.stringify(trip));
  updated.history = updated.history || [];
  const reply = recommendReply(trip.report);
  const change = { at: new Date().toISOString(), message, kind: 'recommend', changes: [], before: null, after: null, reply };
  updated.history.push(change);
  if (updated.history.length > 100) updated.history.splice(0, updated.history.length - 100);
  return { trip: updated, reply, change };
}

module.exports = { handleMessage, isRecommendQuestion, recommendReply };
