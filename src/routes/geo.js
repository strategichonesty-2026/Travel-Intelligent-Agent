'use strict';
/** GET /api/geo/zip/:zip: city, state and nearest airports for a real US ZIP (open data, see src/data/geo). */
const express = require('express');
const geo = require('../geo/usGeo');

const router = express.Router();

router.get('/zip/:zip', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400');
  const zip = String(req.params.zip || '');
  if (!/^\d{5}$/.test(zip)) return res.status(400).json({ ok: false, error: 'A ZIP code is 5 digits.' });
  const info = geo.zipInfo(zip);
  if (!info) return res.status(404).json({ ok: false, error: 'not found' });
  const airports = geo.nearestAirports(info, 3).filter((a, i) => i === 0 || a.miles <= 150);
  return res.json({ ok: true, zip: info.zip, city: info.city, state: info.state, airports });
});

module.exports = router;
