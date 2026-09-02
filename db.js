// db.js
// NB HUB uses a simple JSON file as its database instead of a separate database
// server. This avoids extra installation steps for you. It is perfectly fine for
// a small-to-medium website. Everything is stored in data/db.json.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_PATH = path.join(__dirname, 'data', 'db.json');

const DEFAULT_DATA = {
  users: [],
  videos: [],
  comments: [],
  payments: [],
  views: [], // { videoId, userId, viewedAt }  -> one entry per user per video
  settings: {
    siteName: 'NB HUB',
    tagline: 'Your hub for original video content',
    price: 5000,
    currency: 'RWF',
    paymentInstructions: 'Send the amount below via Mobile Money, then enter the transaction ID you received in the confirmation SMS.',
    momoNumber: '0780000000',
    momoName: 'NB HUB',
    logo: '',      // path under /uploads/graphics, empty = use default built-in logo
    banner: ''      // path under /uploads/graphics, empty = use default hero
  }
};

function ensureDb() {
  if (!fs.existsSync(DB_PATH)) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DATA, null, 2));
  }
}

function readDb() {
  ensureDb();
  const raw = fs.readFileSync(DB_PATH, 'utf8');
  try {
    const data = JSON.parse(raw);
    // Fill in any missing top-level keys (helps if you upgrade the app later)
    for (const key of Object.keys(DEFAULT_DATA)) {
      if (!(key in data)) data[key] = DEFAULT_DATA[key];
    }
    for (const key of Object.keys(DEFAULT_DATA.settings)) {
      if (!(key in data.settings)) data.settings[key] = DEFAULT_DATA.settings[key];
    }
    return data;
  } catch (e) {
    console.error('Could not read data/db.json, resetting to defaults.', e);
    fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DATA, null, 2));
    return JSON.parse(JSON.stringify(DEFAULT_DATA));
  }
}

function writeDb(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function id() {
  return crypto.randomUUID();
}

module.exports = { readDb, writeDb, id, ensureDb };
