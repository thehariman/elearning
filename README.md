# THIRANEX E-Learning – Integrated Skill Development Programme

Landing page for **https://elearning.thiranex.in**, built from `Thiranex_College_Brochure_v4.pdf` and the original `logo.png`.
Enquiries go to **training.thiranex@gmail.com** through a small Node backend, so the SMTP password never reaches the browser.

## What is in this folder

| File | Purpose |
|---|---|
| `index.html`, `styles.css`, `script.js` | The landing page (no framework, no build step) |
| `start.bat` | Windows one-click launcher for local use |
| `server.js` | Serves the site and handles `POST /api/enquiry` (validation, anti-spam, e-mail) |
| `package.json`, `package-lock.json` | One dependency: `nodemailer` |
| `google-apps-script.gs` | Paste into your Google Sheet (Apps Script) so enquiries and brochure leads are stored there |
| `.env.example` | Template for server settings. Copy to `.env` (never commit `.env`) |
| `logo.png` | Original logo, used unmodified |
| `kings-logo.png` | Kings Engineering College logo (MoU partner), used unmodified |
| `favicon.png`, `og-image.png` | Favicon (logo on a white tile) and social share image |
| `poppins-*.woff2` | Self-hosted Poppins font |
| `Thiranex-Programme-Brochure.pdf` | Premium 6-page brochure, behind the "Download Programme Brochure (PDF)" buttons. Served only after the popup form (`/api/brochure`) is submitted |
| `brochure-source.html` | Source the brochure PDF is generated from |
| `Thiranex_College_Brochure_v4.pdf` | Original brochure supplied (source of truth, not served) |
| `robots.txt`, `sitemap.xml` | SEO |

## Run locally

**Windows, easiest:** double-click `start.bat`. It installs what is needed, opens the settings file once, starts the server and opens http://localhost:3000. Always use that address. Opening `index.html` directly shows the design but the forms cannot submit, because they need the server.


Requires Node.js 18 or newer.

```bash
npm install
```

Create `.env` from the template and fill in `SMTP_PASS` (see below), then:

```bash
npm start
```

Open http://localhost:3000. Without `SMTP_PASS` the site works but the form honestly answers with an error instead of pretending to send.

Check the mail setup without using the form:

```bash
npm run test-mail
```

## Make e-mail delivery work (Gmail)

1. Sign in to the Google account `training.thiranex@gmail.com`.
2. Turn on **2-Step Verification** (Google Account → Security).
3. Create an **App password** (Google Account → Security → App passwords). Copy the 16 characters.
4. Put it in the server's `.env` (or the host's environment variables) as `SMTP_PASS`, with `SMTP_USER=training.thiranex@gmail.com`.
5. Run `npm run test-mail`; a test message should reach the inbox.

Any other SMTP provider (Zoho, Brevo, Amazon SES, Google Workspace) works. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`.

Each enquiry arrives as one e-mail, subject `New enquiry [THX-YYYYMMDD-XXXXXX] Name – Domain`, with **Reply-To set to the student**, so you can answer straight from the inbox. If sending fails, the student sees an error, and the enquiry is also saved to `failed-enquiries.jsonl` on the server so nothing is lost.

## Static hosting (GitHub Pages, Netlify) - no server needed

On static hosting there is no Node server, so the forms are sent straight to the Google Apps Script (`DIRECT_URL` at the top of `script.js`). The script validates the input, blocks spam (hidden field, minimum fill time, duplicate and flood limits), adds the row to the sheet and e-mails training.thiranex@gmail.com. Only the Apps Script steps in the next section are needed; `SHEETS_SECRET` is for the Node server only.

Limits of this mode: the brochure PDF is a normal public file (the popup asks for details first but the PDF link itself cannot be hidden), Gmail allows about 100 script e-mails per day (rows are always saved in the sheet), and the site's address must not change the `DIRECT_URL` (it is the same for any domain).

## Store leads in Google Sheets

Every enquiry and every brochure-download lead is added as a row to a Google Sheet, in addition to the e-mail. The sheet is written by a small Google Apps Script that you own, so no Google credentials are ever stored on the website server. Only a shared secret is.

1. Create a new Google Sheet (for example "Thiranex Leads") in the Google account that should own the data.
2. Open **Extensions → Apps Script**, delete the sample code and paste the whole of `google-apps-script.gs`. Save.
3. Open **Project Settings (gear icon) → Script properties → Add script property**: name `SECRET`, value = a long random string you make up (30+ characters). Save.
4. Click **Deploy → New deployment → type: Web app**. Execute as **Me**, Who has access **Anyone**. Click **Deploy**, approve the permissions and copy the **Web app URL**.
5. On the website server set `SHEETS_WEBHOOK_URL` to that URL and `SHEETS_SECRET` to the same secret (in `.env` or the host's environment variables), then restart.
6. Submit a test enquiry and a brochure download. The tabs **Enquiries** and **Brochure Leads** are created automatically on the first row.

Notes:
- Requests without the correct secret are rejected, so the public web-app URL cannot be used to write to your sheet.
- **After pasting a new version of the script you must redeploy it:** Deploy → Manage deployments → pencil icon → Version: *New version* → Deploy. Approve the extra permission to send email. The URL stays the same.
- If you later edit the script, use **Deploy → Manage deployments → Edit → New version** (the URL stays the same).
- If the sheet is unreachable, the e-mail still goes out and a copy is kept in `failed-enquiries.jsonl` / `brochure-leads.jsonl` on the server. An enquiry is accepted if at least one of e-mail or sheet succeeds.
- Keep the sheet private; it contains students' personal details.

## Environment variables

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `3000` | |
| `SITE_URL` | `https://elearning.thiranex.in` | Used for the origin check and e-mail text |
| `MAIL_TO` | `training.thiranex@gmail.com` | Recipient |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | `smtp.gmail.com` / `465` / `true` | |
| `SMTP_USER` / `SMTP_PASS` | – | Required for the form to work |
| `MAIL_FROM` | `SMTP_USER` | Sender address (must be allowed by your SMTP provider) |
| `TRUST_PROXY` | off | Set `1` behind Nginx / a PaaS so real visitor IPs are used for rate limiting |
| `FORCE_HTTPS` | off | Set `1` to redirect HTTP → HTTPS (needs `TRUST_PROXY=1` behind a proxy) |
| `SHEETS_WEBHOOK_URL` / `SHEETS_SECRET` | – | Google Sheet storage (next section) |
| `DAILY_CAP` | `400` | Maximum enquiries accepted per day |

## Deploy to elearning.thiranex.in

The site needs a Node host (the form needs a backend), not plain static hosting.

### Option A – Render / Railway (simplest)

1. Upload this folder to a Git repository and create a new **Web Service** from it.
2. Build command: `npm install`. Start command: `npm start`.
3. Add the environment variables: `SMTP_USER`, `SMTP_PASS`, `SITE_URL=https://elearning.thiranex.in`, `TRUST_PROXY=1`, `FORCE_HTTPS=1`.
4. In the service's **Custom Domains** add `elearning.thiranex.in`. The platform shows the DNS record to create (next section) and issues the HTTPS certificate automatically.

### Option B – Your own VPS (Ubuntu, Nginx, PM2)

```bash
# one-time setup
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
sudo npm i -g pm2

# app
sudo mkdir -p /var/www/thiranex && sudo chown $USER /var/www/thiranex
# copy the project files into /var/www/thiranex, then:
cd /var/www/thiranex && npm install --omit=dev
cp .env.example .env && nano .env        # set SMTP_PASS etc.
pm2 start server.js --name thiranex && pm2 save && pm2 startup
```

Nginx site (`/etc/nginx/sites-available/elearning.thiranex.in`, then link it into `sites-enabled`):

```nginx
server {
  listen 80;
  server_name elearning.thiranex.in;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d elearning.thiranex.in
```

### DNS (at the registrar / DNS host of `thiranex.in`)

Create **one** record for the sub-domain `elearning`:

| Host provider | Type | Name | Value |
|---|---|---|---|
| Render / Railway / similar | `CNAME` | `elearning` | the hostname the platform gives you |
| Your own VPS | `A` | `elearning` | the server's public IPv4 address |

Propagation usually takes a few minutes, occasionally a few hours. HTTPS then works automatically (platform) or via certbot (VPS).

### After going live – checklist

- https://elearning.thiranex.in loads over HTTPS and `http://` redirects to it.
- Submit a real test enquiry and confirm it arrives at training.thiranex@gmail.com.
- Click **Download Programme Brochure (PDF)**, fill the popup, confirm the PDF downloads and the lead e-mail arrives.
- Optional: submit `https://elearning.thiranex.in/sitemap.xml` in Google Search Console.

## Form behaviour

Required fields are validated in the browser and again on the server (e-mail format, 10-digit Indian mobile, consent). Protection against duplicates and abuse: submit button lock, an idempotency key per submission, 24-hour duplicate detection on e-mail + mobile, a hidden honeypot field, a minimum-time check, and per-IP rate limits. The duplicate, rate-limit and cap counters are held in memory, so they reset when the server restarts.

## Brochure download popup

Every "Download Programme Brochure (PDF)" button opens a popup asking for name, email, mobile, college and consent. On submit the server saves the lead to `brochure-leads.jsonl` (never public), appends it to the Google Sheet when configured, e-mails it to `MAIL_TO` when SMTP is set, and returns a one-hour download link. The PDF is not publicly linkable and is not in the sitemap.

## Regenerating the brochure PDF

Edit `brochure-source.html`, then print it with Chrome or Edge (the page already defines A4 pages with zero margins):

```bash
chrome --headless --disable-gpu --allow-file-access-from-files --no-pdf-header-footer --print-to-pdf=Thiranex-Programme-Brochure.pdf brochure-source.html
```

## Notes on content

- All programme content (domains, hours split, fee, mentors, eligibility, FAQ, address, phone) comes from `Thiranex_College_Brochure_v4.pdf`. The brochure gives no calendar duration, so none is stated.
- Contact e-mail and domain are those requested for this site (`training.thiranex@gmail.com`, `elearning.thiranex.in`); the original PDF lists `info@thiranex.in` and `www.thiranex.in`. Update `index.html`, `brochure-source.html` and `sitemap.xml`/`robots.txt` together if that changes.

