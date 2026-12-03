/**
 * "Need a hand?" website helper (Let's Go Somewhere, 2026-12-03).
 *
 * Answers questions about how the website works from this file's help text only: no AI service, no
 * cost, no customer data. Every link is a real customer page of this app (checked by a test), and
 * nothing here describes or links to owner-only pages. When no topic matches, it says so honestly
 * and offers the main pages.
 */

const ROUTES = {
  discover: { href: '/', label: 'Go to Discover' },
  trips: { href: '/advisor/trips', label: 'Open My Trips' },
  tasks: { href: '/my-tasks', label: 'Open My Tasks' },
  companion: { href: '/companion', label: 'Open Travel Companion' },
  privacy: { href: '/privacy', label: 'Privacy and your data' },
  signup: { href: '/advisor/signup', label: 'Create a free account' },
  signin: { href: '/advisor/signin', label: 'Sign in' },
  cruise: { href: '/?tab=cruise', label: 'Cruise page' },
  camping: { href: '/?tab=camping', label: 'Camping page' },
  getaways: { href: '/?tab=getaways', label: 'Getaways page' },
  deals: { href: '/?tab=discover', label: 'Deal board' },
  profile: { href: '/advisor/account', label: 'Your account' },
  help: { href: '/help', label: 'All help topics' },
};

const { PLANS, ANONYMOUS_PLAN: ANON } = require('../data/subscriptionPlans');

const FREE = PLANS.free;

/* Each topic: words that point to it (a phrase counts more than a single word), a short answer,
   and the pages it links to. Keep answers short, friendly and true for this website. */
const TOPICS = [
  { id: 'saved-trips', title: 'Find my saved trips', keys: ['saved trip', 'my trip', 'my trips', 'saved vacation', 'find my trip', 'previous trip', 'old trip', 'resume', 'continue planning', 'reopen', 'saved'], answer: 'Your trips are in My Trips. Open a trip to pick up where you left off: your answers and the conversation are kept.', links: ['trips'] },
  { id: 'tasks', title: 'My Tasks and checklists', keys: ['task', 'tasks', 'checklist', 'to do list', 'todo', 'tick', 'reminder', 'prepare'], answer: 'My Tasks has a checklist for each trip, like getting a final price or checking passports. Tick a task when it is done, or add your own.', links: ['tasks'] },
  { id: 'companion', title: 'Travel Companion', keys: ['companion', 'itinerary', 'day by day', 'documents', 'packing', 'pack', 'travel documents', 'important notes', 'destination information'], answer: 'Travel Companion keeps your itinerary, travel documents, notes, destination information, packing ideas and useful links for a trip in one place.', links: ['companion'] },
  { id: 'start', title: 'Plan a new trip', keys: ['start', 'new trip', 'plan a trip', 'plan trip', 'where to go', 'where should', 'begin', 'search', 'find a trip', 'vacation idea', 'somewhere warm'], answer: 'Go to Discover and tell me about your trip in your own words: who is going, from where, roughly when and your budget. You do not need to pick a destination first. I ask one question at a time if something is missing.', links: ['discover'] },
  { id: 'estimated', title: 'What "estimated" means', keys: ['estimated', 'estimate', 'our estimate', 'approximate', 'planning figure'], answer: 'An estimated price is our own approximate figure, not a quote and not a confirmed live price. The final price may be different. The provider gives you the real price when you book.', links: [] },
  { id: 'advertised', title: 'What "advertised" means', keys: ['advertised', 'advertised price', 'listed price', 'brochure'], answer: 'An advertised price is the price a company published, for example on its website. It is not a live booking price: it may have changed, and taxes or fees may be extra. We show when it was last checked.', links: [] },
  { id: 'live', title: 'What "live price" means', keys: ['live price', 'verified', 'verified live', 'confirmed price', 'real price', 'exact price', 'final price'], answer: 'A live price came straight from a provider\'s booking system when we checked. Even then, the price is only confirmed when you book with the provider. Most prices on this site are estimates or advertised prices, and each one is labelled.', links: [] },
  { id: 'not-confirmed', title: 'What "price not confirmed" or "price needed" means', keys: ['price not confirmed', 'not confirmed', 'unverified', 'price needed', 'unavailable', 'no price', 'missing price', 'still needs a price'], answer: '"Price not confirmed" means we could not check that price. "Price needed" or "unavailable" means we have no price for that part yet, so the total is not complete. We never fill a missing price with a guess and call it real.', links: [] },
  { id: 'total', title: 'How the total cost works', keys: ['total', 'total cost', 'full cost', 'so far', 'how much', 'cost breakdown', 'included', 'not included', 'excluded', 'gratuities', 'taxes', 'fees'], answer: 'Each option shows the total for everyone in your group. "View price details" lists every part, how it was counted and its price label. "What is not included" shows what is missing or extra. "So far" means some parts still need a price.', links: [] },
  { id: 'budget', title: 'Change my budget or dates', keys: ['budget', 'change budget', 'change dates', 'dates', 'date', 'travelers', 'change my trip', 'update trip', 'edit trip', 'different week'], answer: 'Open your trip and use "Change dates or budget" (the My Trip tab), or simply tell me in the trip chat, for example "What if our budget is $2,000?". Your other answers are kept.', links: ['trips'] },
  { id: 'cheaper', title: 'Ways to save money', keys: ['cheaper', 'save money', 'too expensive', 'over budget', 'lower cost', 'cheapest', 'reduce'], answer: 'In your trip, ask "Find a cheaper option" or "Find something closer to my budget". Shorter trips, inside cabins, other weeks or nearby warm places often cost less. I always show which options are above your budget.', links: ['trips'] },
  { id: 'compare', title: 'Compare options and trips', keys: ['compare', 'comparison', 'side by side', 'difference', 'which is better'], answer: 'Inside a trip, the "Compare Trips" tab shows the options side by side. To compare two saved trips, go to My Trips and use "Compare saved trips".', links: ['trips'] },
  { id: 'shortlist', title: 'Save, shortlist or reject an option', keys: ['shortlist', 'reject', 'not interested', 'choose', 'pick this', 'favorite', 'favourite', 'like this one'], answer: 'Open your trip and go to the My Trip tab. There you can shortlist options, reject one (with a reason) and choose the one you like best. You can change your mind later.', links: ['trips'] },
  { id: 'save', title: 'Save or share a trip', keys: ['save trip', 'save my trip', 'save this', 'share', 'send to', 'link'], answer: 'Press "Save trip" at the top of a trip. Saving needs a free account. "Share" makes a read-only link you can send to someone.', links: ['signup', 'trips'] },
  { id: 'book', title: 'How to book or pay', keys: ['book', 'booking', 'pay', 'payment', 'payments', 'take payments', 'reserve', 'buy', 'credit card', 'checkout'], answer: 'We never take bookings or payments. When you are ready, use the provider link on the option to book directly with the company. Our job is to help you decide, not to sell you a trip.', links: ['tasks'] },
  { id: 'score', title: 'Match score and ratings', keys: ['score', 'match', 'rating', 'ratings', 'stars', 'reviews', 'out of 100', 'best rated'], answer: '"How well this matches your preferences" is our own measure of fit with what you asked for. It is not a customer rating. We only show customer ratings when we have a source, a rating count and a date.', links: [] },
  { id: 'commission', title: 'Commissions and partner links', keys: ['commission', 'affiliate', 'partner', 'paid', 'sponsored', 'make money', 'advertising'], answer: 'Some links (Aviasales through Travelpayouts, and Viator) are partner links: if you book through them we may earn a small commission at no extra cost to you. Commissions never change which trips we recommend or how they are ranked.', links: [] },
  { id: 'plans', title: 'Is it free to use?', keys: ['free', 'is it free', 'free to use', 'cost to use', 'costs to use', 'does it cost', 'pay to use', 'charge for', 'subscription', 'how many trips', 'limit', 'plans per month', 'upgrade'], answer: `Using the site is free. Without an account you can plan ${ANON.tripPlansPerMonth} trips a month. A free account can plan ${FREE.tripPlansPerMonth} trips a month and save up to ${FREE.savedTrips}. Paid plans are not on sale, and we take no payments.`, links: ['signup', 'profile'] },
  { id: 'privacy', title: 'Privacy, download or delete my data', keys: ['privacy', 'my data', 'delete', 'download', 'personal information', 'cookies', 'tracking'], answer: 'The Privacy page explains what we store and for how long. From there you can download your data or delete trips or your account.', links: ['privacy'] },
  { id: 'account', title: 'Account and sign in', keys: ['account', 'sign in', 'signin', 'log in', 'login', 'sign up', 'signup', 'register', 'password'], answer: 'A free account keeps your trips on any device and lets you save and share them. Without an account, trips are kept in this browser only.', links: ['signin', 'signup'] },
  { id: 'categories', title: 'Cruises, camping and getaways', keys: ['cruise', 'cruises', 'camping', 'campground', 'getaway', 'cabin', 'destinations', 'mexico', 'florida', 'colorado', 'deal'], answer: 'You can ask about any of these in Discover. There are also pages for each kind of trip under "More ways to explore" in the menu, like Cruise, Camping and Getaways.', links: ['discover', 'cruise', 'camping', 'getaways'] },
  { id: 'documents', title: 'Passports and travel documents', keys: ['passport', 'visa', 'id', 'birth certificate', 'documents needed', 'travel advisory', 'safety', 'safe'], answer: 'Each trip shows the documents it needs and the official travel advisory, with links to the official sites. You will find them in Travel Companion and as tasks in My Tasks. Always confirm with the provider.', links: ['companion', 'tasks'] },
  { id: 'weather', title: 'Weather', keys: ['weather', 'temperature', 'rain', 'warm enough', 'climate'], answer: 'Trips show typical weather for your dates when the weather service answers. If it is not shown, the weather service was not available at that moment.', links: ['companion'] },
  { id: 'next', title: 'I don\'t know what to do next', keys: ['what to do next', 'do next', 'what next', 'next step', 'what do i do', "don't know", 'dont know', 'confused', 'lost', 'help me', 'stuck', 'how does this work', 'how this works', 'do here', 'this page', 'where am i'], answer: 'No problem. If you have a trip, open it in My Trips and look at "Your next step". If not, start in Discover and describe the trip you are imagining. My Tasks then shows what to do before you book.', links: ['trips', 'discover'] },
  { id: 'human', title: 'Talk to a person', keys: ['person', 'human', 'agent', 'phone', 'call', 'email', 'contact', 'support', 'complain', 'feedback'], answer: 'There is no live support line yet. You can send feedback from the bottom of any trip ("Was this helpful? Send feedback"). I can help with how the website works.', links: ['trips'] },
];

const OWNER_WORDS = /\b(admin|all customers|other customers|customer list|users signed up|how many users|how many customers|revenue|administrator|planning desk|test center|test centre|backlog|provider monitoring|customer insights|analytics|dashboard|owner|server|api key|secret|database|logs?)\b/i;
const OWNER_ANSWER = 'I can only help with the traveler side of this website, like planning, My Trips, My Tasks and Travel Companion.';

/** Short tips for the page the visitor is on (only customer pages). */
const PAGE_TIPS = [
  { test: (p) => p === '/' || p === '', text: 'You are on Discover. Describe your trip in the box at the top and press "Plan My Trip".' },
  { test: (p) => /^\/advisor\/trips\/[^/]+$/.test(p), text: 'You are looking at a trip. Start with "Your trip" and "Your next step", and open any "View price details" for the full cost.' },
  { test: (p) => p.startsWith('/advisor/trips'), text: 'You are in My Trips. Open a trip to continue planning.' },
  { test: (p) => p.startsWith('/my-tasks'), text: 'You are in My Tasks. Tick a task when it is done, or add your own under the list.' },
  { test: (p) => p.startsWith('/companion'), text: 'You are in Travel Companion. Open a day of the itinerary to see the details.' },
];

const SUGGESTIONS = ['Find my saved trip', 'What does estimated price mean?', 'Where are my tasks?', 'How do I book?', 'I don\'t know what to do next'];

function normalize(text) {
  return ` ${String(text || '').toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9$' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

function scoreTopic(q, topic) {
  let score = 0;
  for (const k of topic.keys) {
    if (q.includes(` ${k} `) || (k.includes(' ') && q.includes(k))) score += k.includes(' ') ? 3 : 1;
  }
  return score;
}

function pageTip(path) {
  const p = String(path || '').split('?')[0];
  return PAGE_TIPS.find((t) => t.test(p))?.text || null;
}

/**
 * Answers one question. Returns { answer, links: [{ href, label }], topicId, matched, pageTip }.
 * Never throws; never returns an owner-only link.
 */
function answer(question, { path = '' } = {}) {
  const raw = String(question || '').slice(0, 300);
  const q = normalize(raw);
  if (q.trim().length === 0) return { answer: 'What would you like to know? You can pick one of the questions below.', links: [], topicId: null, matched: false, pageTip: pageTip(path) };
  if (OWNER_WORDS.test(raw)) return { answer: OWNER_ANSWER, links: [ROUTES.help], topicId: 'owner-refused', matched: true, pageTip: null };
  const ranked = TOPICS.map((t) => ({ t, s: scoreTopic(q, t) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (!ranked.length) {
    return {
      answer: "I'm not sure about that one, and I don't want to guess. I can help with how this website works: Discover is for planning, My Trips keeps your trips, My Tasks has checklists and Travel Companion keeps trip details together.",
      links: [ROUTES.discover, ROUTES.trips, ROUTES.help],
      topicId: null,
      matched: false,
      pageTip: pageTip(path),
    };
  }
  const best = ranked[0].t;
  return { answer: best.answer, links: best.links.map((k) => ROUTES[k]).filter(Boolean), topicId: best.id, matched: true, pageTip: best.id === 'next' ? pageTip(path) : null, also: ranked.slice(1, 3).map((x) => ({ id: x.t.id, title: x.t.title })) };
}

/** Every link the helper can show (used by the tests to prove each one is a real customer page). */
function allLinks() {
  return Object.values(ROUTES);
}

module.exports = { answer, allLinks, TOPICS, ROUTES, SUGGESTIONS, OWNER_ANSWER, pageTip };
