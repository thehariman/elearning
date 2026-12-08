/* Thiranex E-Learning – page behaviour & enquiry form */
(function () {
  'use strict';

  var MAIL = 'training.thiranex@gmail.com';
  /* Opened by double-clicking index.html: there is no server behind /api, so say so plainly */
  /* Static hosting (GitHub Pages etc.) has no Node server: forms are then sent straight to the Google Apps Script
     web app, which validates, stores the row in the sheet and e-mails the team. Not a secret: the script
     itself rejects bad input and spam. Leave empty to require the Node server. */
  var DIRECT_URL = 'https://script.google.com/macros/s/AKfycbxcQUHE0_ccCMcpTUMwq184JwRzfYN-W16F9idfdVKreOBbYD-0AsWIP3xK9x-36ilu/exec';
  var BROCHURE_PATH = 'Thiranex-Programme-Brochure.pdf';
  var NO_SERVER = location.protocol === 'file:' || /\.github\.io$/.test(location.hostname);
  var AS_FILE = location.protocol === 'file:' && !DIRECT_URL;

  function viaNode(kind, payload, signal) {
    return fetch(kind === 'enquiry' ? '/api/enquiry' : '/api/brochure', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload), signal: signal
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, data: data }; });
    }).catch(function () { return { status: 0, data: {} }; });
  }
  function viaSheet(kind, payload, signal) {
    return fetch(DIRECT_URL, {
      method: 'POST', redirect: 'follow', signal: signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },          // no CORS pre-flight needed
      body: JSON.stringify({ type: kind, data: payload })
    }).then(function (res) { return res.json(); }).then(function (data) {
      if (data && data.ok) { if (kind === 'brochure') data.url = BROCHURE_PATH; return { status: 200, data: data }; }
      var st = data && data.errors ? 400 : (data && data.error === 'rate_limited' ? 429 : 502);
      return { status: st, data: data || {} };
    });
  }
  /* Node server first; if there is none (404/405/unreachable) use the Apps Script. Resolves {status,data}, rejects on network failure. */
  function send(kind, payload, signal) {
    var first = NO_SERVER ? Promise.resolve({ status: 0, data: {} }) : viaNode(kind, payload, signal);
    return first.then(function (r) {
      if (r.status !== 0 && r.status !== 404 && r.status !== 405) return r;
      if (!DIRECT_URL) { if (r.status === 0) throw new Error('network'); return r; }
      return viaSheet(kind, payload, signal);
    });
  }
  var IS_LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var LOCAL_503 = 'The server is running, but no delivery is set up yet. Open the <strong>.env</strong> file in the project folder, fill in <strong>SHEETS_SECRET</strong> (and/or <strong>SMTP_PASS</strong>), then close and re-run start.bat.';
  var FILE_MSG = 'This page was opened as a plain file, so the form cannot reach the server. Double-click <strong>start.bat</strong> in the project folder and use <strong>http://localhost:3000</strong>, or open the live website.';

  /* ---------- Footer year ---------- */
  var yr = document.getElementById('year');
  if (yr) yr.textContent = new Date().getFullYear();

  /* ---------- Mobile navigation ---------- */
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('site-nav');
  function setNav(open) {
    nav.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  if (toggle && nav) {
    toggle.addEventListener('click', function () { setNav(!nav.classList.contains('open')); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) setNav(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setNav(false); });
    window.matchMedia('(min-width:1100px)').addEventListener('change', function () { setNav(false); });
  }

  /* ---------- Sticky mobile CTA: hide while the form is in view ---------- */
  var sticky = document.querySelector('.sticky-cta');
  var reg = document.getElementById('register');
  var hero = document.querySelector('.hero-actions');
  if (sticky && reg && 'IntersectionObserver' in window) {
    var hidden = {};
    var update = function () { sticky.classList.toggle('hide', hidden.reg || hidden.hero); };
    sticky.classList.add('hide'); /* hero is on screen at load and has its own CTAs */
    new IntersectionObserver(function (entries) {
      hidden.reg = entries[0].isIntersecting; update();
    }, { threshold: 0.05 }).observe(reg);
    if (hero) {
      new IntersectionObserver(function (entries) {
        hidden.hero = entries[0].isIntersecting; update();
      }).observe(hero);
    }
  }

  /* ---------- Active nav link ---------- */
  var links = [].slice.call(document.querySelectorAll('.nav li a'));
  if ('IntersectionObserver' in window && links.length) {
    var map = {};
    links.forEach(function (a) { map[a.getAttribute('href').slice(1)] = a; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting && map[en.target.id]) {
          links.forEach(function (l) { l.classList.remove('active'); l.removeAttribute('aria-current'); });
          map[en.target.id].classList.add('active');
          map[en.target.id].setAttribute('aria-current', 'true');
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    Object.keys(map).forEach(function (id) { var s = document.getElementById(id); if (s) io.observe(s); });
  }

  /* ---------- Brochure popup: collect details, then download ---------- */
  (function () {
    var modal = document.getElementById('brochure-modal');
    var bform = document.getElementById('brochure-form');
    if (!modal || !bform || typeof modal.showModal !== 'function') return;
    var bstatus = document.getElementById('bm-status');
    var bsubmit = document.getElementById('bm-submit');
    var done = document.getElementById('bm-done');
    var bsent = false, bopenedAt = 0, opener = null;
    var F = { name: 'b-name', email: 'b-email', mobile: 'b-mobile', college: 'b-college', consent: 'b-consent' };
    var R = {
      name: function (v) { return !v ? 'Please enter your full name.' : (v.length < 2 || !/^[\p{L}][\p{L}\p{M} .'\-]*$/u.test(v)) ? 'Please enter a valid name (letters only).' : ''; },
      email: function (v) { return !v ? 'Please enter your email address.' : (v.length > 120 || !/^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/.test(v)) ? 'Please enter a valid email, e.g. name@example.com.' : ''; },
      mobile: function (v) {
        var d = String(v).replace(/[\s\-()]/g, '').replace(/^(?:\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');
        return !v ? 'Please enter your mobile number.' : !/^[6-9]\d{9}$/.test(d) ? 'Enter a valid 10-digit Indian mobile number (starting with 6-9).' : '';
      },
      college: function (v) { return !v ? 'Please enter your college or institution.' : v.length < 2 ? 'Please enter at least 2 characters.' : ''; },
      consent: function (c) { return c ? '' : 'Please accept the privacy consent to continue.'; }
    };
    function val(k) { var el = document.getElementById(F[k]); return k === 'consent' ? el.checked : el.value.replace(/\s+/g, ' ').trim(); }
    function err(k, m) {
      var el = document.getElementById(F[k]);
      document.getElementById('be-' + k).textContent = m;
      el.classList.toggle('invalid', !!m);
      if (m) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    }
    function bstat(msg, bad) { bstatus.className = 'form-status' + (bad ? ' error' : ''); bstatus.innerHTML = msg; }
    function busy(on) { bsent = on; bsubmit.disabled = on; bsubmit.querySelector('.btn-label').textContent = on ? 'Preparing…' : 'Download Brochure (PDF)'; }

    function openModal(e) {
      opener = e.currentTarget;
      bform.hidden = false; done.hidden = true; bstat('', false); busy(false);
      Object.keys(F).forEach(function (k) { err(k, ''); });
      bopenedAt = Date.now();
      modal.showModal();
      document.body.classList.add('modal-open');
      document.getElementById('b-name').focus();
    }
    function closeModal() { if (modal.open) modal.close(); }
    modal.addEventListener('close', function () { document.body.classList.remove('modal-open'); if (opener) opener.focus(); });
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
    document.getElementById('bm-close').addEventListener('click', closeModal);
    document.querySelectorAll('[data-brochure]').forEach(function (b) { b.addEventListener('click', openModal); });

    Object.keys(F).forEach(function (k) {
      var el = document.getElementById(F[k]);
      el.addEventListener('blur', function () { if (k !== 'consent') err(k, R[k](val(k))); });
      el.addEventListener(k === 'consent' ? 'change' : 'input', function () { if (el.classList.contains('invalid')) err(k, R[k](val(k))); });
    });

    bform.addEventListener('submit', function (e) {
      e.preventDefault();
      if (bsent) return;
      var bad = null;
      Object.keys(F).forEach(function (k) { var m = R[k](val(k)); err(k, m); if (m && !bad) bad = document.getElementById(F[k]); });
      if (bad) { bad.focus(); bstat('Please correct the highlighted fields.', true); return; }
      bstat('', false); busy(true);
      var d = val('mobile').replace(/[\s\-()]/g, '').replace(/^(?:\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');
      var ctrl = 'AbortController' in window ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 25000);
      send('brochure', { name: val('name'), email: val('email'), mobile: d, college: val('college'), consent: true, website: document.getElementById('b-website').value, elapsed: Date.now() - bopenedAt }, ctrl ? ctrl.signal : undefined).then(function (r) {
        clearTimeout(timer);
        if (r.status === 200 && r.data.ok && r.data.url) {
          var a = document.getElementById('bm-link');
          a.href = r.data.url;
          bform.hidden = true; done.hidden = false; done.focus();
          a.click();                                   // start the download
          return;
        }
        busy(false);
        if (r.status === 400 && r.data.errors) {
          Object.keys(r.data.errors).forEach(function (k) { if (F[k]) err(k, r.data.errors[k]); });
          bstat('Please correct the highlighted fields.', true);
        } else if (r.status === 503 && IS_LOCAL) {
          bstat(LOCAL_503, true);
        } else if (r.status === 429) {
          bstat('Too many attempts. Please wait a few minutes and try again.' + mailFallback(), true);
        } else {
          bstat('Sorry, the brochure could not be prepared right now. Please try again in a moment.' + mailFallback(), true);
        }
      }).catch(function (e2) {
        clearTimeout(timer); busy(false);
        bstat(AS_FILE ? FILE_MSG : (e2 && e2.name === 'AbortError' ? 'The request took too long.' : 'We could not reach the server. Please check your connection.') + ' Please try again.' + mailFallback(), true);
      });
    });
  })();

  /* ---------- Form ---------- */
  var form = document.getElementById('enquiry-form');
  if (!form) return;

  var statusEl = document.getElementById('form-status');
  var successEl = document.getElementById('form-success');
  var btn = document.getElementById('submit-btn');
  var loadedAt = Date.now();
  var inFlight = false;

  // "Apply for this track" links preselect the domain
  document.querySelectorAll('[data-domain]').forEach(function (a) {
    a.addEventListener('click', function () {
      var sel = document.getElementById('f-domain');
      sel.value = a.getAttribute('data-domain');
      clearError(sel);
    });
  });

  var RULES = {
    name: function (v) {
      if (!v) return 'Please enter your full name.';
      if (v.length < 2) return 'Name must be at least 2 characters.';
      if (!/^[\p{L}][\p{L}\p{M} .'\-]*$/u.test(v)) return 'Name can contain letters, spaces, dots, hyphens and apostrophes only.';
      return '';
    },
    email: function (v) {
      if (!v) return 'Please enter your email address.';
      if (v.length > 120 || !/^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/.test(v)) return 'Please enter a valid email address, e.g. name@example.com.';
      return '';
    },
    mobile: function (v) {
      if (!v) return 'Please enter your mobile number.';
      if (!/^[+\d][\d\s\-()]*$/.test(v) || !normaliseMobile(v)) return 'Enter a valid 10-digit Indian mobile number (starting with 6-9).';
      return '';
    },
    enquiryType: function (v) { return v ? '' : 'Please choose how you are enquiring.'; },
    college: function (v) { return !v ? 'Please enter your college or institution.' : v.length < 2 ? 'Please enter at least 2 characters.' : ''; },
    department: function (v) { return !v ? 'Please enter your department or specialisation.' : v.length < 2 ? 'Please enter at least 2 characters.' : ''; },
    year: function (v) { return v ? '' : 'Please select your current academic year.'; },
    domain: function (v) { return v ? '' : 'Please select the programme you are interested in.'; },
    message: function (v) { return v.length > 1000 ? 'Message must be 1000 characters or fewer.' : ''; },
    consent: function (checked) { return checked ? '' : 'Please accept the privacy consent to continue.'; }
  };
  var FIELD_IDS = { name: 'f-name', email: 'f-email', mobile: 'f-mobile', enquiryType: 'f-type', college: 'f-college', department: 'f-dept', year: 'f-year', domain: 'f-domain', message: 'f-msg', consent: 'f-consent' };
  var ERR_IDS = { name: 'e-name', email: 'e-email', mobile: 'e-mobile', enquiryType: 'e-type', college: 'e-college', department: 'e-dept', year: 'e-year', domain: 'e-domain', message: 'e-msg', consent: 'e-consent' };

  function normaliseMobile(v) {
    var d = String(v).replace(/[\s\-()]/g, '');
    d = d.replace(/^(?:\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');
    return /^[6-9]\d{9}$/.test(d) ? d : '';
  }

  function value(key) {
    var el = document.getElementById(FIELD_IDS[key]);
    if (key === 'consent') return el.checked;
    return el.value.replace(/\s+/g, ' ').trim();
  }
  function showError(key, msg) {
    var el = document.getElementById(FIELD_IDS[key]);
    var out = document.getElementById(ERR_IDS[key]);
    out.textContent = msg;
    if (msg) { el.classList.add('invalid'); el.setAttribute('aria-invalid', 'true'); }
    else { el.classList.remove('invalid'); el.removeAttribute('aria-invalid'); }
  }
  function clearError(el) {
    var key = Object.keys(FIELD_IDS).filter(function (k) { return FIELD_IDS[k] === el.id; })[0];
    if (key) showError(key, '');
  }
  function validateAll() {
    var firstBad = null, ok = true;
    Object.keys(RULES).forEach(function (key) {
      var msg = RULES[key](value(key));
      showError(key, msg);
      if (msg) { ok = false; if (!firstBad) firstBad = document.getElementById(FIELD_IDS[key]); }
    });
    if (firstBad) firstBad.focus();
    return ok;
  }

  // Live validation after the first blur / change
  Object.keys(FIELD_IDS).forEach(function (key) {
    var el = document.getElementById(FIELD_IDS[key]);
    var touched = false;
    el.addEventListener('blur', function () { touched = true; showError(key, RULES[key](value(key))); });
    el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', function () {
      if (touched || el.classList.contains('invalid')) showError(key, RULES[key](value(key)));
    });
  });

  function setStatus(html, isError) {
    statusEl.className = 'form-status' + (isError ? ' error' : '');
    statusEl.innerHTML = html;
  }
  function setLoading(on) {
    inFlight = on;
    btn.disabled = on;
    btn.classList.toggle('is-loading', on);
    btn.querySelector('.btn-label').textContent = on ? 'Submitting…' : 'Submit Application';
    form.setAttribute('aria-busy', String(on));
  }
  function mailFallback() {
    return ' You can also email us directly at <a href="mailto:' + MAIL + '">' + MAIL + '</a>.';
  }
  function showSuccess(data) {
    form.hidden = true;
    successEl.hidden = false;
    document.getElementById('success-text').textContent = data.duplicate
      ? 'We already have your enquiry on record, so there is no need to submit it again. The Thiranex training team will contact you shortly.'
      : 'A confirmation of your details has reached the Thiranex training team. They will contact you on the email or mobile number you provided.';
    document.getElementById('success-ref').textContent = data.ref ? 'Reference: ' + data.ref : '';
    successEl.focus();
    successEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function idempotencyKey() {
    var k = null;
    try { k = sessionStorage.getItem('thx-enq-key'); } catch (e) { /* storage unavailable */ }
    if (!k) {
      k = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      try { sessionStorage.setItem('thx-enq-key', k); } catch (e) { /* ignore */ }
    }
    return k;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (inFlight) return;                       // prevent double submission
    setStatus('', false);
    if (!validateAll()) { setStatus('Please correct the highlighted fields.', true); return; }

    var payload = {
      name: value('name'),
      email: value('email'),
      mobile: normaliseMobile(value('mobile')),
      enquiryType: value('enquiryType'),
      college: value('college'),
      department: value('department'),
      year: value('year'),
      domain: value('domain'),
      message: document.getElementById('f-msg').value.trim(),
      consent: true,
      website: document.getElementById('f-website').value,   // honeypot
      elapsed: Date.now() - loadedAt,
      key: idempotencyKey()
    };

    setLoading(true);
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 25000);

    send('enquiry', payload, ctrl ? ctrl.signal : undefined).then(function (r) {
      clearTimeout(timer);
      if (r.status === 200 && r.data.ok) {
        try { sessionStorage.removeItem('thx-enq-key'); } catch (e) { /* ignore */ }
        showSuccess(r.data);
        return;
      }
      setLoading(false);
      if (r.status === 400 && r.data.errors) {
        Object.keys(r.data.errors).forEach(function (k) { if (FIELD_IDS[k]) showError(k, r.data.errors[k]); });
        setStatus('Please correct the highlighted fields.', true);
      } else if (r.status === 503 && IS_LOCAL) {
        setStatus(LOCAL_503, true);
      } else if (r.status === 429) {
        setStatus('Too many attempts. Please wait a few minutes and try again.' + mailFallback(), true);
      } else {
        setStatus('Sorry, we could not submit your application right now. Please try again in a moment.' + mailFallback(), true);
      }
    }).catch(function (err) {
      clearTimeout(timer);
      setLoading(false);
      setStatus(AS_FILE ? FILE_MSG : (err && err.name === 'AbortError'
        ? 'The request took too long.'
        : 'We could not reach the server. Please check your connection.') + ' Please try again.' + mailFallback(), true);
    });
  });
})();
