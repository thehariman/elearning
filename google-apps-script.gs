/**
 * Thiranex - Google Sheet + e-mail receiver (Google Apps Script)
 *
 * Two ways of using this script, both supported at the same time:
 *
 *  1. STATIC HOSTING (GitHub Pages, Netlify, ...): the website posts the forms straight here.
 *     The script validates everything itself, blocks spam, stores the row in the sheet and
 *     e-mails training.thiranex@gmail.com. No server needed.
 *  2. NODE SERVER (server.js): the server posts here with the shared SECRET.
 *
 * Setup (details in README.md, "Store leads in Google Sheets"):
 *   Extensions > Apps Script > paste this file > Save
 *   Project Settings > Script properties > SECRET = a long random string (only needed for the Node server)
 *   Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy   (first time: New deployment > Web app,
 *   Execute as: Me, Who has access: Anyone) and approve the permissions (Sheets + sending e-mail).
 */

var NOTIFY_TO = 'training.thiranex@gmail.com';

var TABS = {
  enquiry: {
    name: 'Enquiries',
    headers: ['Received (IST)', 'Reference', 'Full name', 'Email', 'Mobile', 'Enquiring as', 'College / Institution', 'Department', 'Academic year', 'Programme', 'Message', 'Consent'],
    row: function (d) { return [d.ref, d.name, d.email, d.mobile, d.enquiryType, d.college, d.department, d.year, d.domain, d.message, 'Yes']; }
  },
  brochure: {
    name: 'Brochure Leads',
    headers: ['Received (IST)', 'Reference', 'Full name', 'Email', 'Mobile', 'College / Institution', 'Consent'],
    row: function (d) { return [d.ref, d.name, d.email, d.mobile, d.college, 'Yes']; }
  }
};

var DOMAINS = ['AI & Machine Learning', 'Python Full Stack Development', 'Deep Learning', 'RAG Application Development', 'MCP Server Development', 'Generative AI', 'Not sure yet – please guide me'];
var YEARS = ['1st year', '2nd year', '3rd year', '4th year', 'Graduate / passed out', 'Other'];
var TYPES = ['Individual student', 'College / institution (batch enquiry)'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    var body = JSON.parse(e.postData.contents);
    var tab = TABS[body.type];
    if (!tab) return out_({ ok: false, error: 'unknown_type' });
    var d = body.data || {};

    var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    var trusted = false;
    if (body.secret !== undefined) {                       // Node server path
      if (!secret || body.secret !== secret) return out_({ ok: false, error: 'unauthorized' });
      trusted = true;
    } else {                                               // public (browser) path: full validation + spam checks
      if (String(d.website || '') !== '' || !(Number(d.elapsed) >= 1500)) return out_({ ok: false, error: 'rejected' });
      var v = validate_(body.type, d);
      if (v.errors) return out_({ ok: false, errors: v.errors });
      d = v.data;
      if (rateLimited_()) return out_({ ok: false, error: 'rate_limited' });
      var cache = CacheService.getScriptCache();
      var dupKey = 'dup_' + body.type + '_' + Utilities.base64EncodeWebSafe(d.email + '|' + d.mobile);
      if (cache.get(dupKey)) return out_({ ok: true, duplicate: true, ref: cache.get(dupKey) });
      d.ref = 'THX-' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyyMMdd') + '-' + Utilities.getUuid().slice(0, 6).toUpperCase();
      cache.put(dupKey, d.ref, 6 * 60 * 60);               // 6 h is the cache maximum
    }

    lock.waitLock(20000); locked = true;
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(tab.name);
    if (!sh) {
      sh = ss.insertSheet(tab.name);
      sh.appendRow(tab.headers);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, tab.headers.length).setFontWeight('bold').setBackground('#071A4A').setFontColor('#FFFFFF');
    }
    var now = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
    var cells = [now].concat(tab.row(d).map(safe_));
    sh.appendRow(cells);
    sh.getRange(sh.getLastRow(), 5).setNumberFormat('@').setValue(String(cells[4]));   // mobile stays text

    if (!trusted) notify_(body.type, d);                   // the Node server sends its own e-mail
    return out_({ ok: true, ref: d.ref });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    if (locked) { try { lock.releaseLock(); } catch (x) { /* ignore */ } }
  }
}

// Opening the web-app URL in a browser only confirms it is deployed
function doGet() { return out_({ ok: true, service: 'thiranex-sheet' }); }

function clean_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
}

function validate_(type, b) {
  var e = {};
  var d = { name: clean_(b.name, 80), email: clean_(b.email, 120).toLowerCase(), mobile: clean_(b.mobile, 20).replace(/[\s\-()]/g, ''), college: clean_(b.college, 140) };
  if (!/^[A-Za-zÀ-ɏऀ-෿][A-Za-zÀ-ɏऀ-෿ .'\-]{1,79}$/.test(d.name)) e.name = 'Please enter your full name.';
  if (!/^[^\s@<>()\[\]\\,;:"]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(d.email)) e.email = 'Please enter a valid email address.';
  var mob = d.mobile.replace(/^(?:\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  if (!/^[6-9]\d{9}$/.test(mob)) e.mobile = 'Please enter a valid 10-digit Indian mobile number.'; else d.mobile = mob;
  if (d.college.length < 2) e.college = 'Please enter your college or institution.';
  if (b.consent !== true) e.consent = 'Please accept the privacy consent to continue.';
  if (type === 'enquiry') {
    d.enquiryType = clean_(b.enquiryType, 60); d.department = clean_(b.department, 100); d.year = clean_(b.year, 40); d.domain = clean_(b.domain, 60);
    d.message = String(b.message == null ? '' : b.message).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    if (TYPES.indexOf(d.enquiryType) < 0) e.enquiryType = 'Please choose how you are enquiring.';
    if (d.department.length < 2) e.department = 'Please enter your department or specialisation.';
    if (YEARS.indexOf(d.year) < 0) e.year = 'Please select your current academic year.';
    if (DOMAINS.indexOf(d.domain) < 0) e.domain = 'Please select the programme you are interested in.';
    if (d.message.length > 1000) e.message = 'Message must be 1000 characters or fewer.';
  }
  for (var k in e) { if (e.hasOwnProperty(k)) return { errors: e }; }
  return { data: d };
}

// At most 40 accepted submissions per 10 minutes for the whole site (cheap flood protection)
function rateLimited_() {
  var cache = CacheService.getScriptCache();
  var bucket = 'rl_' + Math.floor(Date.now() / 600000);
  var n = Number(cache.get(bucket) || 0) + 1;
  cache.put(bucket, String(n), 700);
  return n > 40;
}

function notify_(type, d) {
  try {
    var rows = TABS[type].headers.slice(1).map(function (h, i) { return h + ': ' + TABS[type].row(d)[i]; });
    var title = type === 'enquiry' ? 'New enquiry' : 'Brochure download';
    MailApp.sendEmail({
      to: NOTIFY_TO,
      replyTo: d.email,
      name: 'Thiranex E-Learning',
      subject: title + ' [' + d.ref + '] ' + d.name + ' - ' + (type === 'enquiry' ? d.domain : d.college),
      body: title + ' (website form)\n\n' + rows.join('\n') + '\n\nReply to this email to contact the student.'
    });
  } catch (err) { /* the row is already in the sheet; never fail the visitor over e-mail quota */ }
}

// Stops values starting with = + - @ from being run as formulas
function safe_(v) {
  v = v == null ? '' : String(v);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
