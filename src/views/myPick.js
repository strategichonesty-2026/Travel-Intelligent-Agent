/**
 * "My pick" (owner review 2026-12-08, plain-English report card, fix 1).
 *
 * A short coach answer at the top of a trip answer: one clear pick, then three short lines
 * (why, cost, next step). View-only: the pick is always the option the page already shows first,
 * and every number comes from the same figures the page shows below. It never changes the
 * engine's prices, ranking or budget figures.
 */

/** { title?, name, why, cost, next } -> HTML. Returns '' when there is no pick. */
function myPickHtml(pick, esc) {
  if (!pick || !pick.name) return '';
  const line = (label, text) => (text ? `<p class="my-pick-line"><b>${esc(label)}:</b> ${esc(text)}</p>` : '');
  return `<section class="my-pick" id="my-pick" aria-labelledby="my-pick-h"${pick.id ? ` data-my-pick="${esc(pick.id)}"` : ''}>
    <h2 class="my-pick-h" id="my-pick-h">${esc(pick.title || 'My pick')}: ${esc(pick.name)}</h2>
    ${line('Why', pick.why)}${line('Cost', pick.cost)}${line('Next step', pick.next)}
  </section>`;
}

/**
 * "My pick" for the trip report (owner review 2026-12-08): the first option the short report shows,
 * with why, cost and the next step in three short lines. Uses only the first screen's own figures.
 */
function reportPick(fs) {
  const x = (fs.options || [])[0];
  if (!x) return null;
  const t = x.total || {};
  const reason = (x.reasons || [])[0] || 'The best match for what you asked for.';
  // When nothing fits, the pick says so (the first screen then skips its longer headline).
  const why = x.label === 'Closest to your budget' ? `Nothing we found fits your budget yet. ${reason}` : reason;
  const cost = t.amount == null ? t.text : `${t.text}. ${x.fit?.text || ''}${x.fit?.text ? '.' : ''}`.trim();
  const NEXT = {
    question: 'Answer the one question below.',
    review: 'Check the price for your dates on their site, then book there.',
    closer: 'Ask me for something cheaper, or tell me if you can stretch the budget a little.',
    budget: 'Tell me your total budget, so I can check what fits.',
  };
  return {
    id: x.id,
    title: x.label === 'Closest to your budget' ? 'My pick so far' : 'My pick',
    name: x.name,
    why,
    cost,
    next: NEXT[fs.next?.kind] || NEXT.review,
  };
}

/** "both of you", "all 4 of you", "you". */
function whoText(people) {
  if (!people || people <= 1) return 'you';
  return people === 2 ? 'both of you' : `all ${people} of you`;
}

/** The first sentence of a longer line. */
function firstSentence(text) {
  const s = String(text || '').trim();
  const m = s.match(/^.*?[.!?](?=\s|$)/);
  return m ? m[0] : s;
}

const CSS = `
  .my-pick { background: #fff7e0; border: 2px solid #e8b931; border-radius: 10px; padding: 14px 16px; margin: 14px 0; }
  .my-pick .my-pick-h { font-size: 20px; line-height: 1.25; margin: 0 0 6px; text-transform: none; letter-spacing: 0; }
  .my-pick .my-pick-line { margin: 4px 0; font-size: 16px; line-height: 1.45; }
`;

module.exports = { myPickHtml, reportPick, whoText, firstSentence, CSS };
