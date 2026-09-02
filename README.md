# NB HUB — Setup & Deployment Guide

A complete paid video platform: users register, pay to unlock the library, then
watch, like, comment, share and download videos. You control everything from
an admin panel — upload videos, edit thumbnails/logo, set the price, approve
payments, and manage users.

No coding required to run this — just follow the steps below in order.

---

## How it works (read this first)

- **Storage**: instead of a separate database server, NB HUB stores everything
  in a single file, `data/db.json`, plus your uploaded files in `uploads/`.
  This means fewer things to install and configure. Back up those two things
  regularly (see "Backups" below) — they *are* your website's data.
- **Payments**: there is no automatic mobile money charge built in, because
  that requires a registered merchant account with MTN/Airtel/your bank and
  their private API keys, which only you can obtain. Instead, NB HUB uses the
  standard approach small platforms use: you show your Mobile Money number and
  price, the user pays you directly and types in the transaction ID they
  received by SMS, and you approve it with one click in the admin panel. This
  works everywhere, today, with no paperwork. If you later register a MoMo
  merchant/API account, a developer can wire it into the `/payment` route to
  make approval automatic — the rest of the app doesn't need to change.

---

## Step 1 — Install Node.js

You need Node.js (version 18 or newer) on whichever computer or server will
run the site.

- Windows/Mac: download the "LTS" installer from https://nodejs.org and run it.
- Linux (Ubuntu/Debian) server:
  ```
  curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
  sudo apt-get install -y nodejs
  ```
Check it worked:
```
node -v
npm -v
```

## Step 2 — Get the project files

Unzip the project you downloaded from this chat. You'll get a folder called
`nbhub` containing everything — open a terminal inside that folder.

## Step 3 — Install dependencies

Inside the `nbhub` folder, run:
```
npm install
```
This downloads the small set of libraries the app needs (Express, EJS, etc).
It only needs to be done once (and again if you move the project).

## Step 4 — Configure your site

Copy the example settings file:
```
cp .env.example .env
```
(On Windows, just duplicate `.env.example`, rename the copy to `.env`.)

Open `.env` in any text editor and set:
- `SESSION_SECRET` — replace with any long random string (this keeps logins secure).
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — the login for **your** admin account. This
  account is created automatically the first time you start the server.

Everything else (site name, price, mobile money number, logo, banner) is set
later from inside the admin panel — you don't need to touch code for that.

## Step 5 — Run it locally and test

```
npm start
```
You'll see `NB HUB is running: http://localhost:3000`. Open that address in
your browser.

1. Go to `/login` and sign in with the admin email/password from your `.env`.
2. You'll land in `/admin`. Go to **Settings & graphics** and set your real
   price, mobile money number, site name, logo and hero banner.
3. Go to **Videos → Upload video** and add your first video (video file +
   thumbnail image).
4. Open the site in a new private/incognito window, register a normal test
   account, go through the payment flow, then approve that test payment from
   **Admin → Payments**, and confirm you can now watch, like, comment, share
   and download.

Once you're happy, stop the server (Ctrl+C) and move to deployment.

## Step 6 — Put it on the internet

Pick ONE of these. If you're not sure, option A is the easiest for a beginner.

### Option A — Render.com (easiest, small monthly cost for storage)
1. Push the `nbhub` folder to a GitHub repository (create a free GitHub
   account if needed, create a new repo, upload the files).
2. Create a free account at https://render.com, click **New → Web Service**,
   connect your GitHub repo.
3. Build command: `npm install`  •  Start command: `npm start`
4. Under **Environment**, add the same variables from your `.env` file
   (`SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`).
5. **Important**: Render's free tier wipes uploaded files on every restart.
   Add a **Persistent Disk** (Render's paid disk add-on, a few dollars/month)
   mounted at `/opt/render/project/src/data` and another at
   `.../uploads` so your videos and database survive restarts.
6. Deploy. Render gives you a free `https://yourapp.onrender.com` address
   immediately — that's your live site.

### Option B — A VPS (DigitalOcean, Contabo, Hetzner) — full control
Best if you'll host many/large videos, since you get full disk space.
1. Create an Ubuntu server from your provider (~$5-6/month for a small one).
2. SSH into it, install Node.js (Step 1 commands above).
3. Upload your `nbhub` folder (e.g. with `scp` or by cloning from GitHub).
4. `npm install`, create your `.env` file on the server.
5. Install a process manager so the site restarts automatically:
   ```
   sudo npm install -g pm2
   pm2 start server.js --name nbhub
   pm2 save
   pm2 startup
   ```
6. Install Nginx as a reverse proxy so visitors reach you on port 80/443
   instead of :3000, then get a free HTTPS certificate:
   ```
   sudo apt install nginx
   ```
   Point an Nginx site config at `http://localhost:3000`, then run:
   ```
   sudo apt install certbot python3-certbot-nginx
   sudo certbot --nginx -d yourdomain.com
   ```

### Option C — Railway.app
Same idea as Render: connect your GitHub repo, set the same environment
variables, add a persistent volume for `data/` and `uploads/`, deploy.

## Step 7 — Point your domain at it

Buy a domain (Namecheap, GoDaddy, or a local registrar). In its DNS settings:
- Hosting on Render/Railway: add a **CNAME** record pointing to the address
  they give you, then add the custom domain inside their dashboard.
- Hosting on your own VPS: add an **A record** pointing to your server's IP
  address, then run the `certbot` command above with your domain name.

Once DNS updates (a few minutes to a few hours), your site is live at your own
domain, reachable from any browser, on any device.

---

## Backups

Everything that matters lives in two places:
- `data/db.json` — all users, videos metadata, payments, comments, likes.
- `uploads/` — the actual video and image files.

Download/copy both regularly (or set up automatic backups on your host) so you
never lose your content or your users.

## Changing the admin password later

Log in as admin, then edit `data/db.json` directly is the only built-in way
right now — find your admin user entry and note it uses a bcrypt hash, so the
simplest approach is: stop the server, delete your admin entry from
`data/db.json`, update `ADMIN_PASSWORD` in `.env`, and restart the server — a
fresh admin account will be created automatically.

## Project structure

```
nbhub/
  server.js         → app setup + public/user routes
  admin.js          → all admin panel routes
  db.js             → the JSON file "database"
  middleware.js      → login/paid/admin access control
  views/             → all page templates (EJS)
  public/            → CSS, JS, default logo
  uploads/            → videos, thumbnails, and your uploaded logo/banner
  data/db.json        → your website's data (created automatically)
```

---

That's the full site — enjoy building NB HUB. If you later want automatic
mobile money payments, user profile pictures, video categories/playlists, or
a native mobile app, all of that can be added on top of this same foundation.
