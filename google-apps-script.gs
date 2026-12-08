/**
 * Thiranex – Google Sheet receiver
 *
 * Paste this whole file into Extensions > Apps Script of your Google Sheet,
 * set the Script Property SECRET (Project Settings > Script properties),
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 * Full steps are in README.md ("Store leads in Google Sheets").
 *
 * The website server posts every enquiry and brochure lead here. Rows are appended to two
 * tabs that are created automatically: "Enquiries" and "Brochure Leads".
 */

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

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    if (!secret || body.secret !== secret) return out_({ ok: false, error: 'unauthorized' });
    var tab = TABS[body.type];
    if (!tab) return out_({ ok: false, error: 'unknown_type' });

    lock.waitLock(20000);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(tab.name);
    if (!sh) {
      sh = ss.insertSheet(tab.name);
      sh.appendRow(tab.headers);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, tab.headers.length).setFontWeight('bold').setBackground('#071A4A').setFontColor('#FFFFFF');
    }
    var now = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
    var cells = [now].concat(tab.row(body.data || {}).map(safe_));
    // Mobile is stored as text so Sheets never drops or reformats digits
    sh.appendRow(cells);
    var last = sh.getLastRow();
    sh.getRange(last, 5).setNumberFormat('@').setValue(String(cells[4]));
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) { /* not held */ }
  }
}

// Visiting the web-app URL in a browser only confirms it is deployed
function doGet() { return out_({ ok: true, service: 'thiranex-sheet' }); }

// Stops values starting with = + - @ from being run as formulas
function safe_(v) {
  v = v == null ? '' : String(v);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
