/**
 * My Trips cards (Let's Go Somewhere, 2026-12-03): what each saved trip shows at a glance, read
 * from the trip record as stored. Nothing is re-priced and no provider is called.
 */

const tripTasks = require('./tripTasks');

function cardFor(trip) {
  if (!trip) return null;
  const option = tripTasks.focusOption(trip);
  const tasks = option ? tripTasks.tasksFor(trip) : [];
  const c = option?.cost;
  return {
    stage: trip.stage || null,
    profile: trip.profile || null,
    optionCount: (trip.report?.options || []).length,
    focusName: option ? (option.shortName || option.name) : null,
    chosen: Boolean(option && trip.chosenOptionId === option.id),
    total: c && c.total != null ? { amount: c.total, currency: c.currency, incomplete: (c.missing || []).length > 0 } : null,
    tasksDone: tasks.filter((t) => t.done).length,
    tasksTotal: tasks.length,
    conversation: (trip.history || []).length,
    image: option?.images?.images?.find((i) => i.url) || null,
  };
}

module.exports = { cardFor };
