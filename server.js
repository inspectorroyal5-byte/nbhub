// server.js
// NB HUB - main application file.
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const { readDb, writeDb, id, ensureDb } = require('./db');
   ['uploads/videos', 'uploads/thumbnails', 'uploads/graphics'].forEach(dir => {
     const full = path.join(__dirname, dir);
     if (!fs.existsSync(full)) fs.mkdirSync(full, { recursive: true });
   });
const { currentUser, requireLogin, requirePaid, requireAdmin } = require('./middleware');

ensureDb();

// ---- Create the first admin account automatically on first run ----
(function seedAdmin() {
  const db = readDb();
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
    writeDb(db);
    console.log(`Admin account created: ${adminEmail}`);
  }
})();

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'please_change_this_secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 24 * 30 } // 30 days
}));
app.use(flash());
app.use(currentUser);

// Make settings + flash messages available in every view automatically
app.use((req, res, next) => {
  const db = readDb();
  res.locals.settings = db.settings;
  res.locals.success = req.flash('success');
  res.locals.error = req.flash('error');
  next();
});

// ---------------- File upload configuration ----------------
const graphicsStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, 'uploads/graphics')),
  filename: (req, file, cb) => cb(null, id() + path.extname(file.originalname))
});

const uploadVideo = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = file.fieldname === 'thumbnail' ? 'uploads/thumbnails' : 'uploads/videos';
      cb(null, path.join(__dirname, dir));
    },
    filename: (req, file, cb) => cb(null, id() + path.extname(file.originalname))
  }),
  limits: { fileSize: 1024 * 1024 * 1024 } // 1GB max per file
});
const uploadGraphics = multer({ storage: graphicsStorage, limits: { fileSize: 15 * 1024 * 1024 } });

// ---------------- Helpers ----------------
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, paymentStatus: u.paymentStatus, createdAt: u.createdAt };
}
function sortByPopular(videos) { return [...videos].sort((a, b) => b.views - a.views); }
function sortByNewest(videos) { return [...videos].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); }

// ================= PUBLIC ROUTES =================
app.get('/', (req, res) => {
  const db = readDb();
  const popular = sortByPopular(db.videos).slice(0, 8);
  const newest = sortByNewest(db.videos).slice(0, 8);
  res.render('index', { popular, newest });
});

app.get('/search', (req, res) => {
  const db = readDb();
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
});

app.get('/video/:id', (req, res) => {
  const db = readDb();
  const video = db.videos.find(v => v.id === req.params.id);
  if (!video) return res.status(404).render('404');

  const canWatch = req.user && req.user.paymentStatus === 'paid';

  if (canWatch) {
    const alreadyViewed = db.views.find(v => v.videoId === video.id && v.userId === req.user.id);
    if (!alreadyViewed) {
      db.views.push({ videoId: video.id, userId: req.user.id, viewedAt: new Date().toISOString() });
      const v = db.videos.find(v => v.id === video.id);
      v.views = (v.views || 0) + 1;
      writeDb(db);
    }
  }

  const freshDb = readDb();
  const freshVideo = freshDb.videos.find(v => v.id === req.params.id);
  const comments = freshDb.comments
    .filter(c => c.videoId === video.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const liked = req.user ? (freshVideo.likedBy || []).includes(req.user.id) : false;

  res.render('video', { video: freshVideo, comments, canWatch, liked });
});

// ================= AUTH ROUTES =================
app.get('/register', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('register');
});

app.post('/register', (req, res) => {
  const db = readDb();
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
  writeDb(db);

  req.session.userId = newUser.id;
  req.flash('success', `Welcome to ${db.settings.siteName}! Complete your payment to start watching.`);
  res.redirect('/payment');
});

app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('login');
});

app.post('/login', (req, res) => {
  const db = readDb();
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
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

// ================= LOGGED-IN USER ROUTES =================
app.get('/account', requireLogin, (req, res) => {
  const db = readDb();
  const myPayments = db.payments.filter(p => p.userId === req.user.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const watchedCount = db.views.filter(v => v.userId === req.user.id).length;
  res.render('account', { myPayments, watchedCount });
});

app.get('/payment', requireLogin, (req, res) => {
  const db = readDb();
  if (req.user.paymentStatus === 'paid') {
    req.flash('success', 'You already have full access. Enjoy!');
    return res.redirect('/');
  }
  const pending = db.payments.find(p => p.userId === req.user.id && p.status === 'pending');
  res.render('payment', { pending });
});

app.post('/payment', requireLogin, (req, res) => {
  const db = readDb();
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
  writeDb(db);

  req.flash('success', 'Payment submitted! The admin will approve it shortly.');
  res.redirect('/payment');
});

app.post('/video/:id/like', requirePaid, (req, res) => {
  const db = readDb();
  const video = db.videos.find(v => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: 'Not found' });
  video.likedBy = video.likedBy || [];
  const idx = video.likedBy.indexOf(req.user.id);
  if (idx === -1) video.likedBy.push(req.user.id);
  else video.likedBy.splice(idx, 1);
  writeDb(db);
  res.redirect('/video/' + req.params.id);
});

app.post('/video/:id/comment', requirePaid, (req, res) => {
  const db = readDb();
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
    writeDb(db);
  }
  res.redirect('/video/' + req.params.id);
});

app.post('/video/:id/share', requirePaid, (req, res) => {
  const db = readDb();
  const video = db.videos.find(v => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: 'Not found' });
  video.shares = (video.shares || 0) + 1;
  writeDb(db);
  res.json({ shares: video.shares, url: `${req.protocol}://${req.get('host')}/video/${video.id}` });
});

app.get('/video/:id/download', requirePaid, (req, res) => {
  const db = readDb();
  const video = db.videos.find(v => v.id === req.params.id);
  if (!video) return res.status(404).render('404');
  const filePath = path.join(__dirname, 'uploads/videos', video.filename);
  if (!fs.existsSync(filePath)) {
    req.flash('error', 'File not available.');
    return res.redirect('/video/' + video.id);
  }
  res.download(filePath, video.title + path.extname(video.filename));
});

// ================= ADMIN ROUTES =================
require('./admin')(app, { requireAdmin, uploadVideo, uploadGraphics, readDb, writeDb, id, bcrypt, fs, path, __dirname });

// ================= 404 =================
app.use((req, res) => res.status(404).render('404'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`NB HUB is running: http://localhost:${PORT}`);
});
