const express = require('express');
const profileService = require('../services/profileService');
const { requireAdmin, requireSameOrigin } = require('../middleware/adminAuth');

const router = express.Router();

router.get('/', (req, res) => {
  res.json(profileService.getProfile());
});

router.put('/', requireSameOrigin, requireAdmin, (req, res) => {
  try {
    const updated = profileService.updateProfile(req.body || {});
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/reset', requireSameOrigin, requireAdmin, (req, res) => {
  res.json(profileService.resetProfile());
});

module.exports = router;
