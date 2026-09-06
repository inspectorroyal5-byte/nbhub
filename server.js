// server.js
// NB HUB - main application file.
require('dotenv').config();

const path = require('path');
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const { readDb, writeDb, id, ensureDb } = require('./db');
const { currentUser, requireLogin, requirePaid, requireAdmin } = require('./middleware');
const { uploadBuffer } = require('./cloudinary');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'please_change_this_secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 24 * 30 } // 30 days
}));
app.use(flash());
app.use(currentUser);

// Make settings + flash messages available in every view automatically
app.use(async (req, res, next) => {
  try {
    const db = await readDb();
    res.locals.settings = db.settings;
    res.locals.success = req.flash('success');
    res.locals.error = req.flash('error');
    next();
  } catch (err) { next(err); }
});

// ---------------- File upload configuration ----------------
// Files are kept in memory temporarily, then sent straight to Cloudinary.
const uploadVideo = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 } });
const uploadGraphics = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

// ---------------- Helpers ----------------
function sortByPopular(videos) { return [...videos].sort((a, b) => b.views - a.views); }
function sortByNewest(videos) { return [...videos].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); }

// ================= PUBLIC ROUTES =================
app.get('/', async (req, res, next) => {
  try {
    const db = await readDb();
    const popular = sortByPopular(db.videos).slice(0, 8);
    const newest = sortByNewest(db.videos).slice(0, 8);
    res.render('index', { popular, newest });
  } catch (err) { next(err); }
});

app.get('/search', async (req, res, next) => {
  try {
    const db = await readDb();
    const q = (req.query.q || '').trim().toLowerCase();
    let results = [];
    if (q) {
      results = db.videos.filter(v =>
        v.title.toLowerCase().includes(q) ||
        (v.description || '').toLowerCase().includes(q) ||
        (v.category || '').toLowerCase().includes(q)
      );
    }
    res.render('search', { results, q });
  } catch (err) { next(err); }
});

app.get('/video/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    const video = db.videos.find(v => v.id === req.params.id);
    if (!video) return res.status(404).render('404');

    const canWatch = req.user && req.user.paymentStatus === 'paid';

    if (canWatch) {
      const alreadyViewed = db.views.find(v => v.videoId === video.id && v.userId === req.user.id);
      if (!alreadyViewed) {
        db.views.push({ videoId: video.id, userId: req.user.id, viewedAt: new Date().toISOString() });
        const v = db.videos.find(v => v.id === video.id);
        v.views = (v.views || 0) + 1;
        await writeDb(db);
      }
    }

    const freshDb = await readDb();
    const freshVideo = freshDb.videos.find(v => v.id === req.params.id);
    const comments = freshDb.comments
      .filter(c => c.videoId === video.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const liked = req.user ? (freshVideo.likedBy || []).includes(req.user.id) : false;

    res.render('video', { video: freshVideo, comments, canWatch, liked });
  } catch (err) { next(err); }
});

// ================= AUTH ROUTES =================
app.get('/register', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('register');
});

app.post('/register', async (req, res, next) => {
  try {
    const db = await readDb();
    const name = (req.body.name || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';

    if (!name || !email || password.length < 6) {
      req.flash('error', 'Please fill all fields. Password must be at least 6 characters.');
      return res.redirect('/register');
    }
    if (db.users.find(u => u.email === email)) {
      req.flash('error', 'An account with that email already exists.');
      return res.redirect('/register');
    }

    const newUser = {
      id: id(),
      name,
      email,
      passwordHash: bcrypt.hashSync(password, 10),
      role: 'user',
      status: 'active',
      paymentStatus: 'unpaid',
      createdAt: new Date().toISOString()
    };
    db.users.push(newUser);
    await writeDb(db);

    req.session.userId = newUser.id;
    req.flash('success', `Welcome to ${db.settings.siteName}! Complete your payment to start watching.`);
    res.redirect('/payment');
  } catch (err) { next(err); }
});

app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('login');
});

app.post('/login', async (req, res, next) => {
  try {
    const db = await readDb();
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';
    const user = db.users.find(u => u.email === email);

    if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
      req.flash('error', 'Incorrect email or password.');
      return res.redirect('/login');
    }
    if (user.status === 'blocked') {
      req.flash('error', 'Your account has been blocked. Contact the site admin.');
      return res.redirect('/login');
    }
    req.session.userId = user.id;
    req.flash('success', 'Logged in successfully.');
    res.redirect(user.role === 'admin' ? '/admin' : '/');
  } catch (err) { next(err); }
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

// ================= LOGGED-IN USER ROUTES =================
app.get('/account', requireLogin, async (req, res, next) => {
  try {
    const db = await readDb();
    const myPayments = db.payments.filter(p => p.userId === req.user.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const watchedCount = db.views.filter(v => v.userId === req.user.id).length;
    res.render('account', { myPayments, watchedCount });
  } catch (err) { next(err); }
});

app.get('/payment', requireLogin, async (req, res, next) => {
  try {
    const db = await readDb();
    if (req.user.paymentStatus === 'paid') {
      req.flash('success', 'You already have full access. Enjoy!');
      return res.redirect('/');
    }
    const pending = db.payments.find(p => p.userId === req.user.id && p.status === 'pending');
    res.render('payment', { pending });
  } catch (err) { next(err); }
});

app.post('/payment', requireLogin, async (req, res, next) => {
  try {
    const db = await readDb();
    const { method, transactionRef, phone } = req.body;
    if (!method || !transactionRef) {
      req.flash('error', 'Please choose a payment method and enter your transaction ID.');
      return res.redirect('/payment');
    }
    db.payments.push({
      id: id(),
      userId: req.user.id,
      amount: db.settings.price,
      currency: db.settings.currency,
      method,
      phone: phone || '',
      transactionRef,
      status: 'pending',
      createdAt: new Date().toISOString(),
      decidedAt: null
    });
    const u = db.users.find(u => u.id === req.user.id);
    u.paymentStatus = 'pending';
    await writeDb(db);

    req.flash('success', 'Payment submitted! The admin will approve it shortly.');
    res.redirect('/payment');
  } catch (err) { next(err); }
});

app.post('/video/:id/like', requirePaid, async (req, res, next) => {
  try {
    const db = await readDb();
    const video = db.videos.find(v => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Not found' });
    video.likedBy = video.likedBy || [];
    const idx = video.likedBy.indexOf(req.user.id);
    if (idx === -1) video.likedBy.push(req.user.id);
    else video.likedBy.splice(idx, 1);
    await writeDb(db);
    res.redirect('/video/' + req.params.id);
  } catch (err) { next(err); }
});

app.post('/video/:id/comment', requirePaid, async (req, res, next) => {
  try {
    const db = await readDb();
    const video = db.videos.find(v => v.id === req.params.id);
    if (!video) return res.status(404).render('404');
    const content = (req.body.content || '').trim();
    if (content) {
      db.comments.push({
        id: id(),
        videoId: video.id,
        userId: req.user.id,
        userName: req.user.name,
        content,
        createdAt: new Date().toISOString()
      });
      await writeDb(db);
    }
    res.redirect('/video/' + req.params.id);
  } catch (err) { next(err); }
});

app.post('/video/:id/share', requirePaid, async (req, res, next) => {
  try {
    const db = await readDb();
    const video = db.videos.find(v => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Not found' });
    video.shares = (video.shares || 0) + 1;
    await writeDb(db);
    res.json({ shares: video.shares, url: `${req.protocol}://${req.get('host')}/video/${video.id}` });
  } catch (err) { next(err); }
});

// ================= ADMIN ROUTES =================
require('./admin')(app, { requireAdmin, uploadVideo, uploadGraphics, readDb, writeDb, id, bcrypt, uploadBuffer });

// ================= 404 =================
app.use((req, res) => res.status(404).render('404'));

// ================= Error handler =================
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send('Something went wrong on the server. Please try again in a moment.');
});

const PORT = process.env.PORT || 3000;

async function seedAdmin() {
  const db = await readDb();
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@nbhub.com').toLowerCase();
  const exists = db.users.find(u => u.email === adminEmail);
  if (!exists) {
    db.users.push({
      id: id(),
      name: process.env.ADMIN_NAME || 'Admin',
      email: adminEmail,
      passwordHash: bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'ChangeMe123!', 10),
      role: 'admin',
      status: 'active',
      paymentStatus: 'paid',
      createdAt: new Date().toISOString()
    });
    await writeDb(db);
    console.log(`Admin account created: ${adminEmail}`);
  }
}

(async () => {
  try {
    await ensureDb();
    await seedAdmin();
    app.listen(PORT, () => {
      console.log(`NB HUB is running: http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start NB HUB:', err);
    process.exit(1);
  }
})();
