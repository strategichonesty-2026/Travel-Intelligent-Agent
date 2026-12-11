/**
 * My Tasks and Travel Companion (Let's Go Somewhere, 2026-12-03). Builds a simple checklist and a
 * "trip in one place" view from what is ALREADY on a trip record: the chosen (or recommended)
 * option, its dates, booking links, documents, advisories and itinerary. It never calls a provider
 * and never changes the engine's results.
 *
 * The only thing stored is which tasks the customer ticked: trip.taskState = { [taskId]: { done, at } }.
 * That is a new, optional field (add-only). Older trips simply have no ticks.
 */

const accounts = require('../advisor/accounts');
const dataRights = require('../advisor/dataRights');
const store = require('../advisor/store');

function safeHttps(u) {
  try {
    const url = new URL(String(u || ''));
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** The option a trip is about: the one the customer chose, else the first shortlisted, else our pick. */
function focusOption(trip) {
  const options = trip?.report?.options || [];
  if (!options.length) return null;
  const byId = (id) => options.find((o) => o.id === id);
  return byId(trip.chosenOptionId) || byId((trip.shortlist || [])[0]) || byId(trip.report.recommendation?.optionId) || options[0];
}

function isChosen(trip, option) {
  return Boolean(option && trip.chosenOptionId && trip.chosenOptionId === option.id);
}

/**
 * The checklist for one trip. Each task: { id, title, when, why, link: { href, label, external } | null, done, auto }.
 * "auto" tasks are ticked by the trip itself (for example "Choose your vacation" once one is chosen).
 */
function tasksFor(trip) {
  const o = focusOption(trip);
  const state = trip.taskState || {};
  const tasks = [];
  const add = (t) => tasks.push({ ...t, done: t.auto ? Boolean(t.autoDone) : Boolean(state[t.id]?.done) });
  const tripHref = `/advisor/trips/${trip.id}`;
  add({ id: 'choose', title: 'Choose your vacation', when: 'Planning', why: 'Pick the option you like best in your trip. You can still change your mind.', link: { href: `${tripHref}?tab=mytrip`, label: 'Open my trip' }, auto: true, autoDone: Boolean(trip.chosenOptionId) });
  if (!o) {
    for (const c of trip.customTasks || []) add({ id: c.id, title: c.title, when: 'Your own task', why: '', link: null, custom: true });
    return tasks;
  }
  const booking = (o.bookingLinks || []).map((l) => ({ ...l, url: safeHttps(l.url) })).find((l) => l.url);
  const missing = (o.cost?.missing || []).length;
  add({ id: 'final-price', title: 'Get a final price from the travel company', when: 'Before booking', why: missing ? `Some costs are still missing from our total (${missing}). Our prices are estimates or advertised prices, not a confirmed quote.` : 'Our prices are estimates or advertised prices, not a confirmed quote. The travel company gives the final price.', link: booking ? { href: booking.url, label: booking.label || 'Travel company website', external: true } : null });
  if (o.flight) add({ id: 'flights', title: 'Compare flight times and prices', when: 'Before booking', why: 'Flight prices change often. Check times that work for you.', link: { href: `${tripHref}?tab=flights`, label: 'See flights' } });
  if (o.documents?.text) add({ id: 'documents', title: 'Check passports and travel documents', when: 'Before booking', why: o.documents.text, link: safeHttps(o.documents.url) ? { href: safeHttps(o.documents.url), label: 'Official rules', external: true } : null });
  const advisory = (o.advisories || []).find((a) => safeHttps(a.url));
  if (advisory) add({ id: 'advisory', title: `Read the travel advisory for ${advisory.country || 'your destination'}`, when: 'Before booking', why: 'The US State Department keeps safety advice for each country.', link: { href: safeHttps(advisory.url), label: 'Travel advisory', external: true } });
  add({ id: 'cancellation', title: 'Review cancellation and payment terms', when: 'Before paying', why: 'Know what you get back if plans change before you pay anything.', link: null });
  add({ id: 'insurance', title: 'Decide about travel insurance', when: 'After booking', why: 'Insurance can cover cancellations and medical costs away from home. It is your choice.', link: null });
  add({ id: 'transport', title: o.type === 'cruise' ? 'Arrange getting to the port' : 'Arrange airport and hotel transport', when: 'After booking', why: o.type === 'cruise' ? 'Plan to arrive the day before sailing if you fly in.' : 'Plan how you get from the airport to where you stay.', link: null });
  for (const c of trip.customTasks || []) add({ id: c.id, title: c.title, when: 'Your own task', why: '', link: null, custom: true });
  add({ id: 'packing', title: 'Prepare your packing list', when: 'Before you go', why: 'Use the weather and trip length to decide what to bring.', link: { href: `/companion?trip=${encodeURIComponent(trip.id)}#packing`, label: 'Packing ideas' } });
  return tasks;
}

/** Trips that have something to plan, newest first, for the current visitor only. */
function tripsWithTasks(ownerKey, { limit = 10 } = {}) {
  return accounts.listTrips(ownerKey, { limit: 50 })
    .map((t) => accounts.getTrip(t.id))
    .filter((t) => t && t.report && (t.report.options || []).length)
    .slice(0, limit)
    .map((trip) => {
      const tasks = tasksFor(trip);
      return { trip, option: focusOption(trip), chosen: isChosen(trip, focusOption(trip)), tasks, done: tasks.filter((x) => x.done).length };
    });
}

/**
 * Ticks or unticks one task. Only the trip's owner may do it (not even an admin account), and only
 * for a task that exists on that trip and is not ticked automatically. Returns true when saved.
 */
function setTask(tripId, taskId, done, { user, guestId }) {
  const trip = accounts.getTrip(tripId);
  if (!trip || !dataRights.isOwner(trip, { user, guestId })) return false;
  const task = tasksFor(trip).find((t) => t.id === taskId);
  if (!task || task.auto) return false;
  return store.update((doc) => {
    const t = doc.trips[tripId];
    if (!t) return false;
    t.taskState = { ...(t.taskState || {}), [taskId]: { done: Boolean(done), at: new Date().toISOString() } };
    return true;
  });
}

const MAX_CUSTOM = 30;

/** Adds the customer's own task to one of their trips. Plain text, trimmed, 2 to 120 characters. */
function addTask(tripId, title, { user, guestId }) {
  const text = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (text.length < 2) return false;
  const trip = accounts.getTrip(tripId);
  if (!trip || !dataRights.isOwner(trip, { user, guestId })) return false;
  return store.update((doc) => {
    const t = doc.trips[tripId];
    if (!t) return false;
    const list = Array.isArray(t.customTasks) ? t.customTasks : [];
    if (list.length >= MAX_CUSTOM) return false;
    t.customTasks = [...list, { id: `c${Date.now().toString(36)}${store.newId(4)}`, title: text, at: new Date().toISOString() }];
    return true;
  });
}

/** Removes one of the customer's own tasks (built-in tasks cannot be removed, only ticked). */
function removeTask(tripId, taskId, { user, guestId }) {
  const trip = accounts.getTrip(tripId);
  if (!trip || !dataRights.isOwner(trip, { user, guestId })) return false;
  if (!(trip.customTasks || []).some((c) => c.id === taskId)) return false;
  return store.update((doc) => {
    const t = doc.trips[tripId];
    if (!t) return false;
    t.customTasks = (t.customTasks || []).filter((c) => c.id !== taskId);
    if (t.taskState) delete t.taskState[taskId];
    return true;
  });
}

/** Packing ideas from the trip's own weather and type (no provider call). */
function packingList(option) {
  if (!option) return [];
  const list = ['Passport or ID and a copy stored on your phone', 'Booking confirmations (printed or saved offline)', 'Medicines in your carry-on', 'Phone charger and a power bank'];
  const warm = /beach|warm|sun|caribbean|mexico|bahamas|florida/i.test(`${option.name} ${(option.regions || []).join(' ')} ${option.climate?.summary || ''}`) || option.type === 'cruise';
  if (warm) list.push('Sunscreen (reef-safe if you will swim)', 'Swimwear and a hat', 'Light clothes and sandals');
  if (option.type === 'cruise') list.push('A light jacket for evenings at sea', 'A small day bag for port stops', 'Motion-sickness tablets, just in case');
  if (option.type === 'all_inclusive_resort' || option.type === 'beach_hotel') list.push('A reusable water bottle', 'Insect repellent');
  return list;
}

module.exports = { focusOption, isChosen, tasksFor, tripsWithTasks, setTask, addTask, removeTask, MAX_CUSTOM, packingList, safeHttps };
