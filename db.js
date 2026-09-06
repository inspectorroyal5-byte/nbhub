// db.js
// NB HUB stores its data in MongoDB Atlas (a free cloud database) instead of a
// local file. This means your data survives even when the hosting server
// restarts or redeploys.

const { MongoClient } = require('mongodb');
const crypto = require('crypto');

let collectionPromise;

const DEFAULT_DATA = {
  _id: 'main',
  users: [],
  videos: [],
  comments: [],
  payments: [],
  views: [], // { videoId, userId, viewedAt } -> one entry per user per video
  settings: {
    siteName: 'NB HUB',
    tagline: 'Your hub for original video content',
    price: 5000,
    currency: 'RWF',
    paymentInstructions: 'Send the amount below via Mobile Money, then enter the transaction ID you received in the confirmation SMS.',
    momoNumber: '0780000000',
    momoName: 'NB HUB',
    logo: '',   // full Cloudinary image URL, empty = use default built-in logo
    banner: ''  // full Cloudinary image URL, empty = no custom banner
  }
};

async function getCollection() {
  if (!collectionPromise) {
    collectionPromise = (async () => {
      const uri = process.env.MONGODB_URI;
      if (!uri) throw new Error('MONGODB_URI environment variable is not set.');
      const client = new MongoClient(uri);
      await client.connect();
      const database = client.db('nbhub');
      return database.collection('state');
    })();
  }
  return collectionPromise;
}

async function ensureDb() {
  const col = await getCollection();
  const existing = await col.findOne({ _id: 'main' });
  if (!existing) {
    await col.insertOne(JSON.parse(JSON.stringify(DEFAULT_DATA)));
  }
}

async function readDb() {
  const col = await getCollection();
  let data = await col.findOne({ _id: 'main' });
  if (!data) {
    data = JSON.parse(JSON.stringify(DEFAULT_DATA));
    await col.insertOne(data);
  }
  for (const key of Object.keys(DEFAULT_DATA)) {
    if (!(key in data)) data[key] = DEFAULT_DATA[key];
  }
  for (const key of Object.keys(DEFAULT_DATA.settings)) {
    if (!(key in data.settings)) data.settings[key] = DEFAULT_DATA.settings[key];
  }
  return data;
}

async function writeDb(data) {
  const col = await getCollection();
  data._id = 'main';
  await col.replaceOne({ _id: 'main' }, data, { upsert: true });
}

function id() {
  return crypto.randomUUID();
}

module.exports = { readDb, writeDb, id, ensureDb };
