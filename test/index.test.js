import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAttrs, extractForms, auditHtmlForms, formatReport } from '../src/index.js';

test('parses attributes with booleans and quotes', () => {
  assert.deepEqual(parseAttrs('id="email" required autocomplete=email'), { id: 'email', required: true, autocomplete: 'email' });
});

test('extracts forms and controls', () => {
  const forms = extractForms('<form method="post"><label for="e">Email</label><input id="e" name="email" type="email"></form>');
  assert.equal(forms.length, 1);
  assert.equal(forms[0].controls[0].attrs.name, 'email');
});

test('accepts a good login form', () => {
  const html = '<form method="post" action="/login"><input type="hidden" name="csrf" value="x"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><button type="submit">Login</button></form>';
  const r = auditHtmlForms(html, { profile: 'login' });
  assert.equal(r.summary.errors, 0);
});

test('detects insecure and inaccessible forms', () => {
  const html = '<form method="get" action="http://example.com"><input name="password" type="password" placeholder="Password"><input name="email"><button>Go</button></form>';
  const r = auditHtmlForms(html, { profile: 'login' });
  assert.ok(r.summary.errors >= 3);
});

test('detects invalid validation attributes', () => {
  const html = '<form><label for="x">X</label><input id="x" name="x" pattern="[" minlength="10" maxlength="2"><button>Go</button></form>';
  const r = auditHtmlForms(html);
  assert.equal(r.summary.errors, 2);
});

test('formats reports', () => {
  const r = auditHtmlForms('<form><label for="a">A</label><input id="a" name="a"><button>Go</button></form>');
  assert.match(formatReport(r, 'text'), /HTML Form/);
  assert.match(formatReport(r, 'markdown'), /Report/);
  assert.doesNotThrow(() => JSON.parse(formatReport(r, 'json')));
});
