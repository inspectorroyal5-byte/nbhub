// middleware.js
const { readDb } = require('./db');

// Attaches the logged-in user (if any) to req.user on every request.
async function currentUser(req, res, next) {
  try {
    if (req.session && req.session.userId) {
      const db = await readDb();
      const user = db.users.find(u => u.id === req.session.userId);
      if (user && user.status !== 'blocked') {
        req.user = user;
      } else {
        // Account was blocked or deleted since the session was created.
        req.session.destroy(() => {});
      }
    }
    res.locals.user = req.user || null;
    next();
  } catch (err) {
    next(err);
  }
}

function requireLogin(req, res, next) {
  if (!req.user) {
    req.flash('error', 'Please log in to continue.');
    return res.redirect('/login');
  }
  next();
}

function requirePaid(req, res, next) {
  if (!req.user) {
    req.flash('error', 'Please log in to continue.');
    return res.redirect('/login');
  }
  if (req.user.paymentStatus !== 'paid') {
    req.flash('error', 'You need an approved payment to do that.');
    return res.redirect('/payment');
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    req.flash('error', 'Admin access only.');
    return res.redirect('/');
  }
  next();
}

module.exports = { currentUser, requireLogin, requirePaid, requireAdmin };
