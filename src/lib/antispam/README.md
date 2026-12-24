# Disposable-email snapshot

The contact form rejects disposable email domains before Turnstile and delivery. The domain data is bundled in `disposable-domains.ts`; submissions never fetch an external list.

## Source

- Repository: [disposable-email-domains/disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains)
- File: `disposable_email_blocklist.conf`
- License: CC0 1.0 Universal (public domain dedication)
- Snapshot: generated locally at build time (the generator reports the current count and enforces a 20,000-entry cap)
- Maintenance: pull-request driven with evidence that a provider issues disposable addresses; updates are not on a fixed schedule

This list was chosen over larger daily aggregates because its curation reduces false positives on legitimate domains. Broad spam-domain feeds were not bundled: public spam-domain DNS feeds require runtime lookups or licenses, while static aggregated spam lists age quickly and have higher false-positive risk for custom contact content. Manual live rules remain in the private `CONTACT_BLOCKLIST` secret.

## Local setup and update procedure

After installing dependencies in a fresh checkout, run `pnpm disposable:update` before `pnpm dev`, `pnpm check` or `pnpm test`. Build, preview and manual deploy workflows regenerate the snapshot automatically.

```bash
pnpm disposable:update
git check-ignore -v src/lib/antispam/disposable-domains.ts
pnpm check
pnpm test
pnpm build
```

The generator normalizes hosts (lowercase, trailing dots, IDN/punycode), deduplicates, sorts, rejects malformed entries and caps the snapshot at 20,000 domains. Review the generator output and keep the generated module out of Git; do not fetch this list during a form submission.

## Precedence

`EMAIL_ALLOWLIST` (private Worker configuration) bypasses the disposable snapshot for an exact email address. It does not bypass manual `CONTACT_BLOCKLIST` rules: manual blocks are evaluated after the allowlist check. Disposable rules match a listed domain and its subdomains on a label boundary.
