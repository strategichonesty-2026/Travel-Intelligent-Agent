/**
 * Plain-English rule for the AI helper (copy project, phase 5).
 * The AI prompt lives in a frozen file (aiClient.js), so this wraps it from outside:
 * it hands the writing rule in with the facts and cleans up the answer.
 * It changes how the answer is worded. It never changes the facts, prices or rankings.
 */
const aiClient = require('./aiClient');
const { WRITING_RULE, plainChat } = require('../views/plainWords');

const original = aiClient.answerFromFacts;
let wrapped = false;

function install() {
  if (wrapped) return;
  wrapped = true;
  aiClient.answerFromFacts = async (question, facts) => {
    const res = await original(question, { writing_rules: WRITING_RULE, ...(facts || {}) });
    return res && res.ok && typeof res.text === 'string' ? { ...res, text: plainChat(res.text) } : res;
  };
}

module.exports = { install };
