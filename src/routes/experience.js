/**
 * Routes for the Let's Go Somewhere customer sections and the owner's Planning Desk (2026-12-03).
 *
 *   GET /my-tasks                 My Tasks (customer)
 *   GET /companion                Travel Companion (customer)
 *   GET /planning-desk[/section]  Planning Desk (site owner only: admin password or admin account)
 *
 * Discover is the homepage (/) and My Trips is /advisor/trips; both already exist.
 */

const express = require('express');
const views = require('../views/experienceViews');
const { identify } = require('./advisor');
const { isSiteAdmin, REALM } = require('../testCenter/access');

const router = express.Router();

router.get('/my-tasks', identify, (req, res) => res.send(views.tasksPage({ user: req.user })));
router.get('/companion', identify, (req, res) => res.send(views.companionPage({ user: req.user })));

/** Site owner only. Visitors and normal customer accounts get a plain refusal page (401 or 403). */
function requireOwner(req, res, next) {
  if (isSiteAdmin(req)) return next();
  res.set('Cache-Control', 'no-store');
  if (!process.env.ADMIN_PASSWORD) return res.status(403).send(views.deskDenied({ passwordSet: false }));
  res.set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`);
  return res.status(401).send(views.deskDenied({ passwordSet: true }));
}

const DESK_SECTIONS = ['insights', 'evidence', 'providers', 'backlog'];
router.get('/planning-desk', requireOwner, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.send(views.deskPage('overview'));
});
router.get('/planning-desk/:section', requireOwner, (req, res, next) => {
  if (!DESK_SECTIONS.includes(req.params.section)) return next();
  res.set('Cache-Control', 'no-store');
  return res.send(views.deskPage(req.params.section));
});

module.exports = router;
