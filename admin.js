// admin.js
// All admin-panel routes live here and are mounted onto the main app from server.js.
module.exports = function (app, deps) {
  const { requireAdmin, uploadVideo, uploadGraphics, readDb, writeDb, id, fs, path, __dirname } = deps;

  function stats(db) {
    const totalUsers = db.users.filter(u => u.role === 'user').length;
    const paidUsers = db.users.filter(u => u.paymentStatus === 'paid').length;
    const pendingPayments = db.payments.filter(p => p.status === 'pending').length;
    const totalVideos = db.videos.length;
    const totalViews = db.videos.reduce((sum, v) => sum + (v.views || 0), 0);
    const blockedUsers = db.users.filter(u => u.status === 'blocked').length;
    return { totalUsers, paidUsers, pendingPayments, totalVideos, totalViews, blockedUsers };
  }

  // ---------------- Dashboard ----------------
  app.get('/admin', requireAdmin, (req, res) => {
    const db = readDb();
    const topVideos = [...db.videos].sort((a, b) => b.views - a.views).slice(0, 5);
    const recentPayments = [...db.payments]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 5)
      .map(p => ({ ...p, userName: (db.users.find(u => u.id === p.userId) || {}).name || 'Unknown' }));
    res.render('admin/dashboard', { stats: stats(db), topVideos, recentPayments });
  });

  // ---------------- Videos ----------------
  app.get('/admin/videos', requireAdmin, (req, res) => {
    const db = readDb();
    const videos = [...db.videos].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.render('admin/videos', { videos });
  });

  app.get('/admin/videos/new', requireAdmin, (req, res) => {
    res.render('admin/video_form', { video: null });
  });

  app.post('/admin/videos/new',
    requireAdmin,
    uploadVideo.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]),
    (req, res) => {
      const db = readDb();
      const { title, description, category } = req.body;
      const videoFile = req.files && req.files.video && req.files.video[0];
      const thumbFile = req.files && req.files.thumbnail && req.files.thumbnail[0];

      if (!title || !videoFile) {
        req.flash('error', 'Title and a video file are required.');
        return res.redirect('/admin/videos/new');
      }

      db.videos.push({
        id: id(),
        title: title.trim(),
        description: (description || '').trim(),
        category: (category || 'General').trim(),
        filename: videoFile.filename,
        thumbnail: thumbFile ? thumbFile.filename : '',
        views: 0,
        shares: 0,
        likedBy: [],
        uploadedBy: req.user.id,
        createdAt: new Date().toISOString()
      });
      writeDb(db);
      req.flash('success', 'Video uploaded.');
      res.redirect('/admin/videos');
    }
  );

  app.get('/admin/videos/:id/edit', requireAdmin, (req, res) => {
    const db = readDb();
    const video = db.videos.find(v => v.id === req.params.id);
    if (!video) return res.status(404).render('404');
    res.render('admin/video_form', { video });
  });

  app.post('/admin/videos/:id/edit',
    requireAdmin,
    uploadVideo.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]),
    (req, res) => {
      const db = readDb();
      const video = db.videos.find(v => v.id === req.params.id);
      if (!video) return res.status(404).render('404');

      video.title = (req.body.title || video.title).trim();
      video.description = (req.body.description || '').trim();
      video.category = (req.body.category || video.category).trim();

      const videoFile = req.files && req.files.video && req.files.video[0];
      const thumbFile = req.files && req.files.thumbnail && req.files.thumbnail[0];

      if (videoFile) {
        const oldPath = path.join(__dirname, 'uploads/videos', video.filename);
        if (video.filename && fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        video.filename = videoFile.filename;
      }
      if (thumbFile) {
        const oldThumb = path.join(__dirname, 'uploads/thumbnails', video.thumbnail);
        if (video.thumbnail && fs.existsSync(oldThumb)) fs.unlinkSync(oldThumb);
        video.thumbnail = thumbFile.filename;
      }
      writeDb(db);
      req.flash('success', 'Video updated.');
      res.redirect('/admin/videos');
    }
  );

  app.post('/admin/videos/:id/delete', requireAdmin, (req, res) => {
    const db = readDb();
    const video = db.videos.find(v => v.id === req.params.id);
    if (video) {
      const vPath = path.join(__dirname, 'uploads/videos', video.filename);
      const tPath = path.join(__dirname, 'uploads/thumbnails', video.thumbnail || '');
      if (video.filename && fs.existsSync(vPath)) fs.unlinkSync(vPath);
      if (video.thumbnail && fs.existsSync(tPath)) fs.unlinkSync(tPath);
      db.videos = db.videos.filter(v => v.id !== req.params.id);
      db.comments = db.comments.filter(c => c.videoId !== req.params.id);
      db.views = db.views.filter(v => v.videoId !== req.params.id);
      writeDb(db);
      req.flash('success', 'Video deleted.');
    }
    res.redirect('/admin/videos');
  });

  // ---------------- Users ----------------
  app.get('/admin/users', requireAdmin, (req, res) => {
    const db = readDb();
    const users = db.users
      .filter(u => u.role === 'user')
      .map(u => ({
        ...u,
        videosWatched: db.views.filter(v => v.userId === u.id).length,
        likesGiven: db.videos.filter(v => (v.likedBy || []).includes(u.id)).length,
        commentsPosted: db.comments.filter(c => c.userId === u.id).length
      }))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.render('admin/users', { users });
  });

  app.post('/admin/users/:id/block', requireAdmin, (req, res) => {
    const db = readDb();
    const u = db.users.find(u => u.id === req.params.id);
    if (u) { u.status = 'blocked'; writeDb(db); req.flash('success', `${u.name} was blocked.`); }
    res.redirect('/admin/users');
  });

  app.post('/admin/users/:id/unblock', requireAdmin, (req, res) => {
    const db = readDb();
    const u = db.users.find(u => u.id === req.params.id);
    if (u) { u.status = 'active'; writeDb(db); req.flash('success', `${u.name} was unblocked.`); }
    res.redirect('/admin/users');
  });

  app.post('/admin/users/:id/approve-payment', requireAdmin, (req, res) => {
    const db = readDb();
    const u = db.users.find(u => u.id === req.params.id);
    if (u) {
      u.paymentStatus = 'paid';
      const p = db.payments.find(p => p.userId === u.id && p.status === 'pending');
      if (p) { p.status = 'approved'; p.decidedAt = new Date().toISOString(); }
      writeDb(db);
      req.flash('success', `${u.name} approved for full access.`);
    }
    res.redirect('/admin/users');
  });

  // ---------------- Payments ----------------
  app.get('/admin/payments', requireAdmin, (req, res) => {
    const db = readDb();
    const payments = [...db.payments]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map(p => ({ ...p, user: db.users.find(u => u.id === p.userId) }));
    res.render('admin/payments', { payments });
  });

  app.post('/admin/payments/:id/approve', requireAdmin, (req, res) => {
    const db = readDb();
    const p = db.payments.find(p => p.id === req.params.id);
    if (p) {
      p.status = 'approved';
      p.decidedAt = new Date().toISOString();
      const u = db.users.find(u => u.id === p.userId);
      if (u) u.paymentStatus = 'paid';
      writeDb(db);
      req.flash('success', 'Payment approved. User now has full access.');
    }
    res.redirect('/admin/payments');
  });

  app.post('/admin/payments/:id/reject', requireAdmin, (req, res) => {
    const db = readDb();
    const p = db.payments.find(p => p.id === req.params.id);
    if (p) {
      p.status = 'rejected';
      p.decidedAt = new Date().toISOString();
      const u = db.users.find(u => u.id === p.userId);
      if (u && u.paymentStatus === 'pending') u.paymentStatus = 'unpaid';
      writeDb(db);
      req.flash('success', 'Payment rejected.');
    }
    res.redirect('/admin/payments');
  });

  // ---------------- Settings ----------------
  app.get('/admin/settings', requireAdmin, (req, res) => {
    const db = readDb();
    res.render('admin/settings', { settings: db.settings });
  });

  app.post('/admin/settings', requireAdmin, (req, res) => {
    const db = readDb();
    const { siteName, tagline, price, currency, paymentInstructions, momoNumber, momoName } = req.body;
    db.settings.siteName = siteName || db.settings.siteName;
    db.settings.tagline = tagline || db.settings.tagline;
    db.settings.price = Number(price) || db.settings.price;
    db.settings.currency = currency || db.settings.currency;
    db.settings.paymentInstructions = paymentInstructions || db.settings.paymentInstructions;
    db.settings.momoNumber = momoNumber || db.settings.momoNumber;
    db.settings.momoName = momoName || db.settings.momoName;
    writeDb(db);
    req.flash('success', 'Settings updated.');
    res.redirect('/admin/settings');
  });

  app.post('/admin/settings/graphics', requireAdmin, uploadGraphics.fields([{ name: 'logo', maxCount: 1 }, { name: 'banner', maxCount: 1 }]), (req, res) => {
    const db = readDb();
    const logoFile = req.files && req.files.logo && req.files.logo[0];
    const bannerFile = req.files && req.files.banner && req.files.banner[0];
    if (logoFile) db.settings.logo = logoFile.filename;
    if (bannerFile) db.settings.banner = bannerFile.filename;
    writeDb(db);
    req.flash('success', 'Graphics updated.');
    res.redirect('/admin/settings');
  });
};
