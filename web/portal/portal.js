/*
 * Activation / new password page for customers' links: https://<site>/#ABCD-EFGH-JKLM-NPQR
 * The code is after '#', so it never reaches the web server. Everything is checked by the
 * customer-access function; the key below is public (it only allows calling public functions).
 */
(function () {
  'use strict';
  var API = 'https://qtfhahmvycvyrhjjwfss.supabase.co/functions/v1/customer-access';
  var KEY = 'sb_publishable_ukBTUCcSBvNkxSdbxNobDQ_RcXqklSb';
  var $ = function (id) { return document.getElementById(id); };
  var code = '';

  function clean(s) {
    var c = String(s || '').replace(/^.*#/, '').replace(/[\s-]/g, '').toUpperCase();
    return /^[2-9A-HJ-NP-Z]{16}$/.test(c) ? c : '';
  }
  function fail(message) {
    $('error').textContent = message || '';
    $('error').hidden = !message;
  }
  async function call(body) {
    var res;
    try {
      res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY }, body: JSON.stringify(body) });
    } catch (e) {
      throw new Error('No connection. Check your internet and try again.');
    }
    var data = await res.json().catch(function () { return null; });
    if (!res.ok) throw new Error((data && data.error && data.error.message) || 'Something went wrong. Please try again.');
    return data;
  }
  async function busy(form, job) {
    var b = form.querySelector('button');
    if (b.disabled) return;
    b.disabled = true;
    fail('');
    try { await job(); } catch (e) { fail(e.message); } finally { b.disabled = false; }
  }

  $('code-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    code = clean($('code').value);
    if (!code) return fail('Enter the 16-character code from your message.');
    void busy(this, async function () {
      var i = await call({ action: 'inspect', code: code });
      $('title').textContent = i.kind === 'reset' ? 'Set a new password' : 'Activate your account';
      $('name').textContent = i.name;
      $('username').textContent = $('done-user').textContent = $('hidden-user').value = i.username;
      $('owner').textContent = i.owner || '-';
      $('step-code').hidden = true;
      $('step-password').hidden = false;
      $('pw').focus();
    });
  });
  $('step-password').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var p = $('pw').value;
    if (p.length < 8 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) return fail('Use at least 8 characters with letters and numbers.');
    if (p !== $('pw2').value) return fail('The two passwords do not match.');
    void busy(this, async function () {
      await call({ action: 'activate', code: code, password: p });
      $('pw').value = $('pw2').value = '';
      $('step-password').hidden = true;
      $('step-done').hidden = false;
      $('title').textContent = 'All set';
      $('sub').textContent = 'Your Nexora account is ready';
    });
  });
  $('show').addEventListener('change', function () { $('pw').type = $('pw2').type = this.checked ? 'text' : 'password'; });

  var given = clean(location.hash);
  if (given) {
    $('code').value = given.replace(/(.{4})(?=.)/g, '$1-');
    $('open-app').href = 'app.nexora.android://activate#' + given;
    $('open-app').hidden = $('or').hidden = false;
    history.replaceState(null, '', location.pathname); // not left in the browser history
  }
})();
