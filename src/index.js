import fs from 'node:fs';

const PROFILE_AUTOCOMPLETE = {
  login: ['username', 'email', 'current-password', 'one-time-code'],
  signup: ['name', 'username', 'email', 'new-password'],
  checkout: ['name', 'email', 'tel', 'street-address', 'address-line1', 'address-line2', 'postal-code', 'cc-name', 'cc-number', 'cc-exp', 'cc-csc'],
  contact: ['name', 'email', 'tel', 'organization']
};
const KNOWN_PROFILES = new Set(['generic', ...Object.keys(PROFILE_AUTOCOMPLETE)]);

export function parseAttrs(raw = '') {
  const attrs = {};
  const re = /([:@A-Za-z_][:@A-Za-z0-9_.-]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>`]+))?/g;
  let m;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    let value = m[2];
    if (value === undefined) value = true;
    else value = value.replace(/^['"]|['"]$/g, '');
    attrs[name] = value;
  }
  return attrs;
}

export function extractForms(html) {
  const text = String(html ?? '');
  const forms = [];
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let match;
  while ((match = formRe.exec(text))) {
    forms.push(parseForm(match[0], match[1], match[2], forms.length + 1));
  }
  if (!forms.length) {
    const controls = extractControls(text);
    if (controls.length) forms.push({ index: 1, attrs: {}, html: text, controls, labels: extractLabels(text), buttons: extractButtons(text), synthetic: true });
  }
  return forms;
}

function parseForm(full, rawAttrs, body, index) {
  return { index, attrs: parseAttrs(rawAttrs), html: full, controls: extractControls(body), labels: extractLabels(body), buttons: extractButtons(body), synthetic: false };
}

function extractControls(html) {
  const controls = [];
  const inputRe = /<(input|textarea|select)\b([^>]*?)(?:\/?>|>[\s\S]*?<\/\1>)/gi;
  let m;
  while ((m = inputRe.exec(html))) {
    const tag = m[1].toLowerCase();
    const attrs = parseAttrs(m[2]);
    if (tag === 'input' && (attrs.type || 'text').toLowerCase() === 'hidden') continue;
    controls.push({ tag, attrs, type: tag === 'input' ? String(attrs.type || 'text').toLowerCase() : tag, raw: m[0] });
  }
  return controls;
}

function extractLabels(html) {
  const labels = [];
  const labelRe = /<label\b([^>]*)>([\s\S]*?)<\/label>/gi;
  let m;
  while ((m = labelRe.exec(html))) {
    labels.push({ attrs: parseAttrs(m[1]), text: stripTags(m[2]).trim(), html: m[0] });
  }
  return labels;
}

function extractButtons(html) {
  const buttons = [];
  const buttonRe = /<button\b([^>]*)>([\s\S]*?)<\/button>|<input\b([^>]*\btype\s*=\s*['"]?(?:submit|button|reset)['"]?[^>]*)>/gi;
  let m;
  while ((m = buttonRe.exec(html))) {
    const attrs = parseAttrs(m[1] || m[3] || '');
    buttons.push({ attrs, text: stripTags(m[2] || attrs.value || '').trim(), type: String(attrs.type || 'submit').toLowerCase() });
  }
  return buttons;
}

function stripTags(s) { return String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); }
function issue(severity, code, message, fix, form, control) { return { severity, code, message, fix, form: form.index, ...(control ? { control: describeControl(control) } : {}) }; }
function describeControl(c) { return c.attrs.name || c.attrs.id || `${c.tag}[type=${c.type}]`; }
function hasLabel(control, labels) {
  const id = control.attrs.id;
  if (id && labels.some(l => l.attrs.for === id)) return true;
  if (control.raw && /<label\b/i.test(control.raw)) return true;
  return Boolean(control.attrs['aria-label'] || control.attrs['aria-labelledby'] || control.attrs.title);
}
function isRequired(c) { return c.attrs.required === true || c.attrs['aria-required'] === 'true'; }
function isSensitiveName(name = '') { return /(password|token|secret|card|cc-|credit|cvv|cvc|ssn|social)/i.test(name); }
function inferredAutocomplete(control) {
  const text = `${control.attrs.name || ''} ${control.attrs.id || ''} ${control.attrs.placeholder || ''}`.toLowerCase();
  if (control.type === 'password') return /new|confirm|signup|register/.test(text) ? 'new-password' : 'current-password';
  if (control.type === 'email' || /email/.test(text)) return 'email';
  if (control.type === 'tel' || /phone|mobile|tel/.test(text)) return 'tel';
  if (/first.*name|given/.test(text)) return 'given-name';
  if (/last.*name|family/.test(text)) return 'family-name';
  if (/full.*name|name/.test(text)) return 'name';
  if (/address|street/.test(text)) return 'street-address';
  if (/zip|postal/.test(text)) return 'postal-code';
  if (/card.*number|ccnum|cc-number/.test(text)) return 'cc-number';
  if (/exp/.test(text)) return 'cc-exp';
  if (/cvc|cvv|security.*code/.test(text)) return 'cc-csc';
  if (/user|login/.test(text)) return 'username';
  return '';
}

export function auditHtmlForms(html, options = {}) {
  const profile = KNOWN_PROFILES.has(options.profile) ? options.profile : 'generic';
  const forms = extractForms(html);
  const issues = [];
  if (!forms.length) issues.push({ severity: 'warn', code: 'no-forms', message: 'No forms or form controls found.', fix: 'Point the CLI at an HTML file that contains forms.' });

  for (const form of forms) {
    if (form.synthetic) issues.push(issue('warn', 'controls-outside-form', 'Form controls were found outside a <form> element.', 'Wrap related controls in a <form> element.', form));
    const method = String(form.attrs.method || 'get').toLowerCase();
    const action = String(form.attrs.action || '');
    if (!form.attrs.method) issues.push(issue('warn', 'missing-method', 'Form is missing method; browsers default to GET.', 'Add method="post" for submissions that send user data.', form));
    if (method === 'get' && form.controls.some(c => c.type === 'password' || isSensitiveName(c.attrs.name))) issues.push(issue('error', 'sensitive-get', 'Sensitive fields are submitted with GET.', 'Use method="post" so sensitive values are not placed in URLs.', form));
    if (/^http:\/\//i.test(action)) issues.push(issue('error', 'insecure-action', 'Form action uses plain HTTP.', 'Use an HTTPS action URL.', form));
    if (method === 'post' && !/csrf|_token|authenticity_token/i.test(form.html)) issues.push(issue('warn', 'missing-csrf-hint', 'POST form has no obvious CSRF token field.', 'Include a CSRF token for state-changing forms.', form));
    if (!form.buttons.some(b => b.type === 'submit')) issues.push(issue('warn', 'missing-submit', 'Form has no submit button.', 'Add a clear submit button.', form));

    const names = new Map();
    for (const control of form.controls) {
      const name = control.attrs.name || '';
      const id = control.attrs.id || '';
      if (!name && control.tag !== 'button') issues.push(issue('warn', 'missing-name', 'Control has no name and may not be submitted.', 'Add a stable name attribute.', form, control));
      if (name) {
        if (names.has(name)) issues.push(issue('warn', 'duplicate-name', `Duplicate control name "${name}".`, 'Ensure duplicate names are intentional, such as checkbox groups.', form, control));
        else names.set(name, control);
      }
      if (!hasLabel(control, form.labels)) issues.push(issue('error', 'missing-label', 'Control has no accessible label.', 'Add <label for="id">, aria-label, or aria-labelledby.', form, control));
      if (control.attrs.placeholder && !hasLabel(control, form.labels)) issues.push(issue('error', 'placeholder-only-label', 'Placeholder is being used instead of a real label.', 'Use a visible label; placeholders disappear as users type.', form, control));
      if (isRequired(control) && !control.attrs['aria-required'] && !control.attrs.required) issues.push(issue('warn', 'unclear-required', 'Required state may not be clear to assistive technology.', 'Use required or aria-required="true".', form, control));
      if ((control.type === 'email' || /email/i.test(name)) && control.type !== 'email') issues.push(issue('warn', 'email-not-email', 'Email-like control is not type="email".', 'Use type="email" for better keyboards and validation.', form, control));
      if ((/phone|tel|mobile/i.test(name) || control.type === 'tel') && control.type !== 'tel') issues.push(issue('warn', 'phone-not-tel', 'Phone-like control is not type="tel".', 'Use type="tel" for mobile keyboards.', form, control));
      if (control.type === 'password') {
        if (!control.attrs.autocomplete) issues.push(issue('warn', 'password-missing-autocomplete', 'Password field is missing autocomplete.', 'Use current-password for login or new-password for signup.', form, control));
        if (!control.attrs.minlength && profile !== 'login') issues.push(issue('warn', 'password-no-minlength', 'Password field has no minlength.', 'Add a reasonable minlength for new-password fields.', form, control));
      }
      const guessed = inferredAutocomplete(control);
      if (guessed && !control.attrs.autocomplete) issues.push(issue('warn', 'missing-autocomplete', `Control looks like it should use autocomplete="${guessed}".`, `Add autocomplete="${guessed}" to improve autofill.`, form, control));
      if (control.attrs.autocomplete && profile !== 'generic') {
        const allowed = PROFILE_AUTOCOMPLETE[profile] || [];
        const ac = String(control.attrs.autocomplete).split(/\s+/).pop();
        if (allowed.length && !allowed.includes(ac) && ac !== 'off') issues.push(issue('warn', 'profile-autocomplete-mismatch', `autocomplete="${ac}" is unusual for ${profile} forms.`, `Use common ${profile} tokens: ${allowed.join(', ')}.`, form, control));
      }
      if (control.attrs.pattern) {
        try { new RegExp(control.attrs.pattern); } catch { issues.push(issue('error', 'invalid-pattern', 'Control has an invalid pattern regex.', 'Fix or remove the pattern attribute.', form, control)); }
      }
      if ((control.attrs.minlength && control.attrs.maxlength) && Number(control.attrs.minlength) > Number(control.attrs.maxlength)) issues.push(issue('error', 'minlength-greater-maxlength', 'minlength is greater than maxlength.', 'Make minlength less than or equal to maxlength.', form, control));
      if (/one-time|otp|code/i.test(name) && !String(control.attrs.inputmode || '').match(/numeric|decimal/)) issues.push(issue('warn', 'otp-inputmode', 'One-time code fields should usually set inputmode="numeric".', 'Add inputmode="numeric" for better mobile UX.', form, control));
    }
  }
  const summary = { forms: forms.length, controls: forms.reduce((n, f) => n + f.controls.length, 0), issues: issues.length, errors: issues.filter(i => i.severity === 'error').length, warnings: issues.filter(i => i.severity === 'warn').length };
  const score = Math.max(0, Math.min(100, 100 - summary.errors * 18 - summary.warnings * 6));
  return { ok: summary.errors === 0, profile, score, grade: grade(score), summary, issues, forms: forms.map(f => ({ index: f.index, synthetic: f.synthetic, method: f.attrs.method || 'get', action: f.attrs.action || '', controls: f.controls.map(describeControl) })) };
}

function grade(score) { return score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F'; }

export function formatReport(report, format = 'text') {
  if (format === 'json') return JSON.stringify(report, null, 2) + '\n';
  if (format === 'markdown') {
    const lines = ['# HTML Form Doctor Report', '', `Profile: ${report.profile} · Grade: ${report.grade} · Score: ${report.score}/100 · Forms: ${report.summary.forms} · Controls: ${report.summary.controls}`, '', `Errors: ${report.summary.errors} · Warnings: ${report.summary.warnings}`, ''];
    if (!report.issues.length) lines.push('✅ Forms look accessible and production-ready for this profile.');
    else lines.push('| Severity | Code | Form | Control | Fix |', '|---|---|---:|---|---|', ...report.issues.map(i => `| ${i.severity} | \`${i.code}\` | ${i.form || ''} | ${i.control || ''} | ${i.fix || i.message} |`));
    return lines.join('\n') + '\n';
  }
  const lines = [`HTML Form Doctor: ${report.ok ? 'ok' : 'errors found'}`, `Profile: ${report.profile}`, `Grade: ${report.grade}`, `Score: ${report.score}/100`, `Forms: ${report.summary.forms}`, `Controls: ${report.summary.controls}`, `Errors: ${report.summary.errors}`, `Warnings: ${report.summary.warnings}`];
  if (report.issues.length) lines.push('', ...report.issues.map(i => `- [${i.severity}] ${i.code}${i.control ? ` (${i.control})` : ''}: ${i.message} Fix: ${i.fix}`));
  return lines.join('\n') + '\n';
}

export function readText(file) { return file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8'); }
