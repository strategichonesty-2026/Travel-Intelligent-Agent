/**
 * Subscription plans — configuration only (spec section 13). Prices live here and nowhere else;
 * pages read them from this file. Payments are NOT implemented: there is no payment provider and
 * no card handling. "Travel Plus" can be assigned by an admin for now; a payment provider
 * (e.g. Stripe) needs the Product Owner's approval before it is added.
 *
 * Proposed price ranges from the spec: Travel Plus $9.99–14.99/month, Travel Pro $24.99–34.99.
 * Only one paid plan is active initially, as requested.
 */
const PLANS = {
  free: { id: 'free', name: 'Free Explorer', priceMonthlyUsd: 0, tripPlansPerMonth: 5, savedTrips: 5, aiFollowUps: true, active: true },
  plus: { id: 'plus', name: 'Travel Plus', priceMonthlyUsd: Number(process.env.PLAN_PLUS_PRICE_USD || 12.99), tripPlansPerMonth: 60, savedTrips: 100, aiFollowUps: true, active: true },
  pro: { id: 'pro', name: 'Travel Pro', priceMonthlyUsd: Number(process.env.PLAN_PRO_PRICE_USD || 29.99), tripPlansPerMonth: 300, savedTrips: 1000, aiFollowUps: true, active: false },
};
// Visitors without an account (personal use / trying it out).
const ANONYMOUS_PLAN = { id: 'anonymous', name: 'Guest', priceMonthlyUsd: 0, tripPlansPerMonth: Number(process.env.GUEST_PLANS_PER_MONTH || 3), savedTrips: 0, aiFollowUps: false, active: true };

/**
 * Monthly trip-plan and saved-trip limits are PAUSED while the owner tests the site (Gopu,
 * 2026-12-03). Provider weekly limits and the AI monthly cap still apply, so costs stay capped.
 * Before launch, turn the limits back on by setting TRIP_LIMITS=on (or changing the default here).
 */
function limitsPaused() {
  return String(process.env.TRIP_LIMITS || 'paused').toLowerCase() !== 'on';
}

function planFor(user) {
  if (!user) return ANONYMOUS_PLAN;
  return PLANS[user.plan] || PLANS.free;
}

module.exports = { PLANS, ANONYMOUS_PLAN, planFor, limitsPaused };
