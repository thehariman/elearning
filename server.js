'use strict';
/**
 * Thiranex E-Learning – web server + secure enquiry API
 *
 *  - Serves the landing page (only whitelisted files; server code and .env are never exposed)
 *  - POST /api/enquiry  validates the registration form and e-mails it to MAIL_TO
 *    (default: training.thiranex@gmail.com) through SMTP. Credentials live ONLY in
 *    environment variables / the server-side .env file – never in front-end code.
 *
 * Only dependency: nodemailer.   Run:  npm install && npm start
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

/* ------------------------------------------------------------------ config */
loadDotEnv(path.join(__dirname, '.env'));

const env = process.env;
const PORT = parseInt(env.PORT, 10) || 3000;
const HOST = env.HOST || '0.0.0.0';
const SITE_URL = (env.SITE_URL || 'https://elearning.thiranex.in').replace(/\/$/, '');
const MAIL_TO = env.MAIL_TO || 'training.thiranex@gmail.com';
const SMTP_HOST = env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = parseInt(env.SMTP_PORT, 10) || 465;
const SMTP_SECURE = env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : SMTP_PORT === 465;
const SMTP_USER = env.SMTP_USER || '';
const SMTP_PASS = (env.SMTP_PASS || '').replace(/\s+/g, ''); // Gmail app passwords are shown with spaces
const MAIL_FROM = env.MAIL_FROM || SMTP_USER;
const TRUST_PROXY = env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true';
const FORCE_HTTPS = env.FORCE_HTTPS === '1' || env.FORCE_HTTPS === 'true';
const MAIL_CONFIGURED = Boolean(SMTP_USER && SMTP_PASS);
const SHEETS_URL = env.SHEETS_WEBHOOK_URL || '';   // Google Apps Script web-app URL (see google-apps-script.gs)
const SHEETS_SECRET = env.SHEETS_SECRET || '';
const SHEETS_CONFIGURED = Boolean(SHEETS_URL && SHEETS_SECRET);

const MAX_BODY = 20 * 1024;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 5;                       // attempts per IP per window
const DAILY_CAP = parseInt(env.DAILY_CAP, 10) || 400; // stay under Gmail's ~500/day limit
const DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
const BROCHURE_FILE = 'Thiranex-Programme-Brochure.pdf';
const TOKEN_TTL_MS = 60 * 60 * 1000;      // download link stays valid for 1 hour

const DOMAINS = ['AI & Machine Learning', 'Python Full Stack Development', 'Deep Learning', 'RAG Application Development', 'MCP Server Development', 'Generative AI', 'Not sure yet – please guide me'];
const YEARS = ['1st year', '2nd year', '3rd year', '4th year', 'Graduate / passed out', 'Other'];
const TYPES = ['Individual student', 'College / institution (batch enquiry)'];

/* ------------------------------------------------------------ static files */
const TYPES_MAP = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8'
};
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.txt', '.xml']);
const PUBLIC_FILES = new Set([
  'index.html', 'styles.css', 'script.js', 'logo.png', 'kings-logo.png', 'favicon.png', 'og-image.png', 'robots.txt', 'sitemap.xml',
  'poppins-400.woff2', 'poppins-500.woff2', 'poppins-600.woff2', 'poppins-700.woff2', 'poppins-800.woff2',
  'poppins-ext-600.woff2', 'poppins-ext-800.woff2'
]);
const fileCache = new Map(); // name -> { mtimeMs, body, gzip, etag }

function cacheControl(ext) {
  if (ext === '.woff2') return 'public, max-age=31536000, immutable';
  if (ext === '.png') return 'public, max-age=604800';
  if (ext === '.pdf') return 'private, no-store';
  return 'no-cache'; // html/css/js revalidate through ETag
}

function serveStatic(req, res, name) {
  const ext = path.extname(name);
  const full = path.join(__dirname, name);
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) return notFound(req, res);
    let entry = fileCache.get(name);
    if (!entry || entry.mtimeMs !== st.mtimeMs) {
      const body = fs.readFileSync(full);
      entry = {
        mtimeMs: st.mtimeMs, body,
        gzip: COMPRESSIBLE.has(ext) ? zlib.gzipSync(body, { level: 9 }) : null,
        etag: '"' + crypto.createHash('sha1').update(body).digest('hex').slice(0, 20) + '"'
      };
      fileCache.set(name, entry);
    }
    const headers = { 'Content-Type': TYPES_MAP[ext] || 'application/octet-stream', 'Cache-Control': cacheControl(ext), ETag: entry.etag, Vary: 'Accept-Encoding' };
    if (name === 'Thiranex-Programme-Brochure.pdf') headers['Content-Disposition'] = 'attachment; filename="Thiranex-Programme-Brochure.pdf"';
    if (req.headers['if-none-match'] === entry.etag) { res.writeHead(304, headers); return res.end(); }
    let body = entry.body;
    if (entry.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { body = entry.gzip; headers['Content-Encoding'] = 'gzip'; }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  });
}

function notFound(req, res) {
  const body = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page not found | Thiranex</title>'
    + '<body style="font-family:system-ui,sans-serif;text-align:center;padding:15vh 20px;color:#071A4A"><h1>404 &ndash; page not found</h1><p><a href="/" style="color:#1747E0">Back to the Thiranex programme page</a></p></body>';
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(req.method === 'HEAD' ? undefined : body);
}

/* ---------------------------------------------------------------- security */
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin'
};

function clientIp(req) {
  if (TRUST_PROXY) {
    const xff = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xff) return xff;
  }
  return req.socket.remoteAddress || 'unknown';
}

/* --------------------------------------------------------------- API state */
const attempts = new Map();   // ip -> [timestamps]
const seen = new Map();       // dedupe hash -> { ref, ts }
const keys = new Map();       // idempotency key -> { ref, ts }
const inFlight = new Set();
const tokens = new Map();     // brochure download token -> expiry
const leadSeen = new Map();   // sha256(email|mobile) -> ts (one lead e-mail per person per 24h)   // hashes currently being sent
let daily = { day: '', count: 0 };

function rateLimited(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  list.push(now);
  attempts.set(ip, list);
  return list.length > RATE_MAX;
}
function dailyCapReached() {
  const day = new Date().toISOString().slice(0, 10);
  if (daily.day !== day) daily = { day, count: 0 };
  return daily.count >= DAILY_CAP;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of attempts) { const l = v.filter(t => now - t < RATE_WINDOW_MS); l.length ? attempts.set(k, l) : attempts.delete(k); }
  for (const [k, v] of tokens) if (now > v) tokens.delete(k);
  for (const m of [seen, keys, leadSeen]) for (const [k, v] of m) if (now - v.ts > DEDUPE_TTL_MS) m.delete(k);
}, 10 * 60 * 1000).unref();

/* -------------------------------------------------------------- validation */
const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, max + 1) : '');

function validate(b) {
  const e = {};
  const d = {
    name: clean(b.name, 80), email: clean(b.email, 120).toLowerCase(), mobile: String(b.mobile == null ? '' : b.mobile).replace(/[\s\-()]/g, ''),
    enquiryType: clean(b.enquiryType, 60), college: clean(b.college, 140), department: clean(b.department, 100),
    year: clean(b.year, 40), domain: clean(b.domain, 60), message: typeof b.message === 'string' ? b.message.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim() : ''
  };
  if (d.name.length < 2 || d.name.length > 80 || !/^[\p{L}][\p{L}\p{M} .'\-]*$/u.test(d.name)) e.name = 'Please enter your full name.';
  if (d.email.length > 120 || !/^[^\s@<>()[\]\\,;:"]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(d.email)) e.email = 'Please enter a valid email address.';
  const mob = d.mobile.replace(/^(?:\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  if (!/^[6-9]\d{9}$/.test(mob)) e.mobile = 'Please enter a valid 10-digit Indian mobile number.'; else d.mobile = mob;
  if (!TYPES.includes(d.enquiryType)) e.enquiryType = 'Please choose how you are enquiring.';
  if (d.college.length < 2 || d.college.length > 140) e.college = 'Please enter your college or institution.';
  if (d.department.length < 2 || d.department.length > 100) e.department = 'Please enter your department or specialisation.';
  if (!YEARS.includes(d.year)) e.year = 'Please select your current academic year.';
  if (!DOMAINS.includes(d.domain)) e.domain = 'Please select the programme you are interested in.';
  if (d.message.length > 1000) e.message = 'Message must be 1000 characters or fewer.';
  if (b.consent !== true) e.consent = 'Please accept the privacy consent to continue.';
  return { errors: e, data: d };
}

/* ------------------------------------------------------------------- email */
let transporter;
function getTransport() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST, port: SMTP_PORT, secure: SMTP_SECURE,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000
    });
  }
  return transporter;
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const oneLine = s => String(s).replace(/[\r\n]+/g, ' ');

function buildMail(d, ref, ip) {
  const rows = [
    ['Reference', ref], ['Full name', d.name], ['Email', d.email], ['Mobile', '+91 ' + d.mobile], ['Enquiring as', d.enquiryType],
    ['College / Institution', d.college], ['Department / Specialisation', d.department], ['Academic year', d.year],
    ['Programme interested in', d.domain], ['Message', d.message || '(none)']
  ];
  const text = 'New Thiranex programme enquiry (' + SITE_URL + ')\n\n' + rows.map(r => r[0] + ': ' + r[1]).join('\n')
    + '\n\nPrivacy consent: given\nReceived: ' + new Date().toISOString() + '\nIP: ' + ip + '\n';
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:auto;color:#071A4A">'
    + '<div style="background:#071A4A;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0"><div style="font-size:12px;letter-spacing:1px;color:#FFB020;font-weight:bold">Thiranex E-LEARNING</div><div style="font-size:20px;font-weight:bold">New programme enquiry</div></div>'
    + '<table style="width:100%;border-collapse:collapse;border:1px solid #E3EEFF">'
    + rows.map((r, i) => '<tr style="background:' + (i % 2 ? '#F5F8FF' : '#fff') + '"><td style="padding:10px 14px;width:36%;font-weight:bold;font-size:13px;vertical-align:top">' + esc(r[0]) + '</td><td style="padding:10px 14px;font-size:14px;white-space:pre-wrap">' + esc(r[1]) + '</td></tr>').join('')
    + '</table><p style="font-size:12px;color:#52628A">Privacy consent given &middot; Received ' + esc(new Date().toUTCString()) + '<br>Reply to this email to respond directly to the student.</p></div>';
  return {
    from: '"Thiranex E-Learning" <' + MAIL_FROM + '>',
    to: MAIL_TO,
    replyTo: '"' + d.name.replace(/["\\]/g, '') + '" <' + d.email + '>',
    subject: oneLine('New enquiry [' + ref + '] ' + d.name + ' – ' + d.domain),
    text, html
  };
}

/* Append a row to the Google Sheet through the Apps Script web app. Resolves true/false, never throws. */
async function appendToSheet(type, data) {
  if (!SHEETS_CONFIGURED) return false;
  try {
    const r = await fetch(SHEETS_URL, {
      method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // text/plain avoids a CORS pre-flight on Apps Script
      body: JSON.stringify({ secret: SHEETS_SECRET, type, data })
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) return true;
    console.error('[sheet] rejected', type, r.status, j.error || '');
  } catch (err) { console.error('[sheet] failed', type, err.message); }
  return false;
}

function makeRef() {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return 'THX-' + day + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

function saveFailed(d, ref) {
  try { fs.appendFileSync(path.join(__dirname, 'failed-enquiries.jsonl'), JSON.stringify({ ref, at: new Date().toISOString(), ...d }) + '\n', { mode: 0o600 }); }
  catch (err) { console.error('[enquiry] could not write failed-enquiries.jsonl:', err.message); }
}

/* -------------------------------------------------------------- API handler */
function json(res, status, obj, extra) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }, extra));
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin form posts from some browsers omit it; JSON content-type already blocks plain cross-site forms
  try {
    const o = new URL(origin);
    return o.host === req.headers.host || o.origin === new URL(SITE_URL).origin;
  } catch (e) { return false; }
}

async function handleEnquiry(req, res) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method_not_allowed' }, { Allow: 'POST' });
  if (!originAllowed(req)) return json(res, 403, { ok: false, error: 'forbidden' });
  if (!/^application\/json/i.test(req.headers['content-type'] || '')) return json(res, 415, { ok: false, error: 'unsupported_media_type' });

  const ip = clientIp(req);
  if (rateLimited(ip)) return json(res, 429, { ok: false, error: 'rate_limited' }, { 'Retry-After': '600' });

  let body;
  try { body = JSON.parse(await readBody(req)); }
  catch (err) { return json(res, err.code === 413 ? 413 : 400, { ok: false, error: err.code === 413 ? 'payload_too_large' : 'bad_json' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { ok: false, error: 'bad_json' });

  // Bot traps: filled honeypot or implausibly fast submission -> pretend success, send nothing
  if ((typeof body.website === 'string' && body.website !== '') || !(Number(body.elapsed) >= 1500)) {
    return json(res, 200, { ok: true, ref: makeRef() });
  }

  const { errors, data } = validate(body);
  if (Object.keys(errors).length) return json(res, 400, { ok: false, errors });

  // Duplicate prevention: same idempotency key, or same email+mobile within 24h
  const key = typeof body.key === 'string' ? body.key.slice(0, 64) : '';
  const hash = crypto.createHash('sha256').update(data.email + '|' + data.mobile).digest('hex');
  const prior = (key && keys.get(key)) || seen.get(hash);
  if (prior && Date.now() - prior.ts < DEDUPE_TTL_MS) return json(res, 200, { ok: true, duplicate: true, ref: prior.ref });
  if (inFlight.has(hash)) return json(res, 409, { ok: false, error: 'in_progress' });

  if (!MAIL_CONFIGURED && !SHEETS_CONFIGURED) {
    console.error('[enquiry] Neither SMTP nor the Google Sheet is configured - cannot deliver enquiries.');
    return json(res, 503, { ok: false, error: 'mail_not_configured' });
  }
  const mailOk = MAIL_CONFIGURED && !dailyCapReached();
  if (!mailOk && !SHEETS_CONFIGURED) return json(res, 503, { ok: false, error: 'daily_cap' });

  const ref = makeRef();
  inFlight.add(hash);
  try {
    const [mailed, sheeted] = await Promise.all([
      mailOk ? getTransport().sendMail(buildMail(data, ref, ip)).then(() => { daily.count++; return true; }).catch(err => { console.error('[enquiry] mail failure', ref, err.code || '', err.message); return false; }) : false,
      appendToSheet('enquiry', Object.assign({ ref }, data))
    ]);
    if (!mailed && !sheeted) {
      saveFailed(data, ref);
      return json(res, 502, { ok: false, error: 'mail_failed' });
    }
    const rec = { ref, ts: Date.now() };
    seen.set(hash, rec); if (key) keys.set(key, rec);
    console.log('[enquiry] delivered', ref, mailed ? 'mail' : '', sheeted ? 'sheet' : '');
    if ((MAIL_CONFIGURED && !mailed) || (SHEETS_CONFIGURED && !sheeted)) saveFailed(data, ref);   // keep a local copy of anything one channel missed
    return json(res, 200, { ok: true, ref });
  } finally {
    inFlight.delete(hash);
  }
}


/* --------------------------------------------- brochure lead + gated download */
function validateLead(b) {
  const e = {};
  const d = { name: clean(b.name, 80), email: clean(b.email, 120).toLowerCase(), mobile: String(b.mobile == null ? '' : b.mobile).replace(/[\s\-()]/g, ''), college: clean(b.college, 140) };
  if (d.name.length < 2 || d.name.length > 80 || !/^[\p{L}][\p{L}\p{M} .'\-]*$/u.test(d.name)) e.name = 'Please enter your full name.';
  if (d.email.length > 120 || !/^[^\s@<>()[\]\\,;:"]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(d.email)) e.email = 'Please enter a valid email address.';
  const mob = d.mobile.replace(/^(?:\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  if (!/^[6-9]\d{9}$/.test(mob)) e.mobile = 'Please enter a valid 10-digit Indian mobile number.'; else d.mobile = mob;
  if (d.college.length < 2 || d.college.length > 140) e.college = 'Please enter your college or institution.';
  if (b.consent !== true) e.consent = 'Please accept the privacy consent to continue.';
  return { errors: e, data: d };
}

function buildLeadMail(d, ref, ip) {
  const rows = [['Reference', ref], ['Full name', d.name], ['Email', d.email], ['Mobile', '+91 ' + d.mobile], ['College / Institution', d.college]];
  const text = 'Brochure download lead (' + SITE_URL + ')\n\n' + rows.map(r => r[0] + ': ' + r[1]).join('\n') + '\n\nPrivacy consent: given\nReceived: ' + new Date().toISOString() + '\nIP: ' + ip + '\n';
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:auto;color:#071A4A">'
    + '<div style="background:#071A4A;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0"><div style="font-size:12px;letter-spacing:1px;color:#FFB020;font-weight:bold">Thiranex E-LEARNING</div><div style="font-size:20px;font-weight:bold">New brochure download</div></div>'
    + '<table style="width:100%;border-collapse:collapse;border:1px solid #E3EEFF">'
    + rows.map((r, i) => '<tr style="background:' + (i % 2 ? '#F5F8FF' : '#fff') + '"><td style="padding:10px 14px;width:36%;font-weight:bold;font-size:13px">' + esc(r[0]) + '</td><td style="padding:10px 14px;font-size:14px">' + esc(r[1]) + '</td></tr>').join('')
    + '</table><p style="font-size:12px;color:#52628A">Privacy consent given &middot; Reply to this email to contact the student.</p></div>';
  return { from: '"Thiranex E-Learning" <' + MAIL_FROM + '>', to: MAIL_TO, replyTo: '"' + d.name.replace(/["\\]/g, '') + '" <' + d.email + '>', subject: oneLine('Brochure download [' + ref + '] ' + d.name + ' – ' + d.college), text, html };
}

function saveLead(d, ref, mailed, sheeted) {
  try { fs.appendFileSync(path.join(__dirname, 'brochure-leads.jsonl'), JSON.stringify({ ref, at: new Date().toISOString(), mailed, sheeted, ...d }) + '\n', { mode: 0o600 }); return true; }
  catch (err) { console.error('[brochure] could not write brochure-leads.jsonl:', err.message); return false; }
}

async function handleBrochure(req, res) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method_not_allowed' }, { Allow: 'POST' });
  if (!originAllowed(req)) return json(res, 403, { ok: false, error: 'forbidden' });
  if (!/^application\/json/i.test(req.headers['content-type'] || '')) return json(res, 415, { ok: false, error: 'unsupported_media_type' });
  const ip = clientIp(req);
  if (rateLimited('b:' + ip)) return json(res, 429, { ok: false, error: 'rate_limited' }, { 'Retry-After': '600' });

  let body;
  try { body = JSON.parse(await readBody(req)); }
  catch (err) { return json(res, err.code === 413 ? 413 : 400, { ok: false, error: err.code === 413 ? 'payload_too_large' : 'bad_json' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { ok: false, error: 'bad_json' });
  // Bot traps: no token is issued, so a bot gets nothing
  if ((typeof body.website === 'string' && body.website !== '') || !(Number(body.elapsed) >= 1500)) return json(res, 400, { ok: false, error: 'rejected' });

  const { errors, data } = validateLead(body);
  if (Object.keys(errors).length) return json(res, 400, { ok: false, errors });

  const ref = makeRef();
  const hash = crypto.createHash('sha256').update(data.email + '|' + data.mobile).digest('hex');
  const again = leadSeen.has(hash) && Date.now() - leadSeen.get(hash) < DEDUPE_TTL_MS;
  if (!again) {
    // The lead is always stored on the server; the e-mail is sent when SMTP is configured.
    const [mailed, sheeted] = await Promise.all([
      (MAIL_CONFIGURED && !dailyCapReached())
        ? getTransport().sendMail(buildLeadMail(data, ref, ip)).then(() => { daily.count++; return true; }).catch(err => { console.error('[brochure] mail failure', ref, err.code || '', err.message); return false; })
        : false,
      appendToSheet('brochure', Object.assign({ ref }, data))
    ]);
    if (!saveLead(data, ref, mailed, sheeted) && !mailed && !sheeted) return json(res, 502, { ok: false, error: 'lead_not_saved' });
    leadSeen.set(hash, Date.now());
    console.log('[brochure] lead', ref, (mailed ? 'mail ' : '') + (sheeted ? 'sheet ' : '') + 'file');
  }
  const token = crypto.randomBytes(18).toString('hex');
  tokens.set(token, Date.now() + TOKEN_TTL_MS);
  return json(res, 200, { ok: true, ref, url: '/brochure/' + token });
}

/* ------------------------------------------------------------------ server */
const server = http.createServer((req, res) => {
  for (const k in SECURITY_HEADERS) res.setHeader(k, SECURITY_HEADERS[k]);
  res.setHeader('X-Robots-Tag', 'all');

  if (FORCE_HTTPS && (req.headers['x-forwarded-proto'] || 'https') === 'http') {
    res.writeHead(301, { Location: 'https://' + req.headers.host + req.url });
    return res.end();
  }

  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }

  if (pathname === '/healthz') return json(res, 200, { ok: true, mail: MAIL_CONFIGURED, sheet: SHEETS_CONFIGURED });
  if (pathname === '/api/enquiry') {
    return handleEnquiry(req, res).catch(err => { console.error('[enquiry] unexpected', err); if (!res.headersSent) json(res, 500, { ok: false, error: 'server_error' }); });
  }

  if (pathname === '/api/brochure') {
    return handleBrochure(req, res).catch(err => { console.error('[brochure] unexpected', err); if (!res.headersSent) json(res, 500, { ok: false, error: 'server_error' }); });
  }
  const tk = pathname.match(/^\/brochure\/([a-f0-9]{36})$/);
  if (tk && (req.method === 'GET' || req.method === 'HEAD')) {
    const exp = tokens.get(tk[1]);
    if (!exp || Date.now() > exp) { res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('This download link has expired. Please request the brochure again from the page.'); }
    return serveStatic(req, res, BROCHURE_FILE);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
  const name = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
  if (!PUBLIC_FILES.has(name)) return notFound(req, res);
  serveStatic(req, res, name);
});

server.requestTimeout = 30000;
server.headersTimeout = 15000;

if (process.argv.includes('--test-mail')) {
  // npm run test-mail  ->  sends one test message through the configured SMTP account
  if (!MAIL_CONFIGURED) { console.error('Set SMTP_USER and SMTP_PASS in .env first.'); process.exit(1); }
  getTransport().sendMail({
    from: '"Thiranex E-Learning" <' + MAIL_FROM + '>', to: MAIL_TO, subject: 'Thiranex enquiry form – test email',
    text: 'This is a test message from the Thiranex landing-page server. If you can read it, enquiry delivery is working.'
  }).then(info => { console.log('Test email sent to', MAIL_TO, '(' + info.messageId + ')'); process.exit(0); })
    .catch(err => { console.error('Test email FAILED:', err.message); process.exit(1); });
} else {
  server.listen(PORT, HOST, () => {
    console.log('Thiranex landing page running on http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT + '  (site URL: ' + SITE_URL + ')');
    console.log(SHEETS_CONFIGURED ? 'Leads will also be appended to the Google Sheet.' : 'Google Sheet not configured (SHEETS_WEBHOOK_URL / SHEETS_SECRET) - see README.md.');
    console.log(MAIL_CONFIGURED ? 'Enquiries will be e-mailed to ' + MAIL_TO + ' via ' + SMTP_HOST + ':' + SMTP_PORT : 'WARNING: SMTP_USER / SMTP_PASS not set - the enquiry form will return an error until they are configured (see README.md).');
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
}

/* ----------------------------------------------------------------- helpers */
function loadDotEnv(file) {
  let txt;
  try { txt = fs.readFileSync(file, 'utf8'); } catch (e) { return; }
  txt.split(/\r?\n/).forEach(line => {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) return;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  });
}

