# html-form-doctor

Audit HTML forms for accessibility, UX, validation, security, and autofill issues.

This is a practical pre-launch checklist for login, signup, checkout, and contact forms. It is dependency-free and runs locally in CI.

## Quick start

```bash
npx html-form-doctor login.html --profile login
```

```bash
npx html-form-doctor checkout.html --profile checkout --format markdown > FORM_REPORT.md
npx html-form-doctor page.html --fail-on-error
cat page.html | npx html-form-doctor - --profile signup
```

## What it catches

- missing accessible labels
- placeholder-only fields
- sensitive fields submitted with `GET`
- insecure `http://` form actions
- missing CSRF hints on POST forms
- missing submit buttons
- missing `name` attributes
- email/phone fields using the wrong input type
- missing password `autocomplete`
- missing autofill hints for common fields
- invalid `pattern` attributes
- impossible `minlength` / `maxlength` combinations
- one-time code fields missing numeric input mode

## Profiles

- `login`
- `signup`
- `checkout`
- `contact`
- `generic`

Profiles make autofill and UX suggestions more relevant.

## License

MIT
