# Disposable-email snapshot

The contact form rejects disposable email domains before Turnstile and delivery. The list is not tracked, generated at build time, or bundled with the Worker.

## Source

- Repository: [disposable-email-domains/disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains)
- File: `disposable_email_blocklist.conf`
- License: CC0 1.0 Universal (public domain dedication)
- Maintenance: pull-request driven with evidence that a provider issues disposable addresses; updates are not on a fixed schedule

This list was chosen over larger daily aggregates because its curation reduces false positives on legitimate domains. Broad spam-domain feeds were not used: public spam-domain DNS feeds require runtime lookups or licenses, while static aggregated spam lists age quickly and have higher false-positive risk for custom contact content. Manual live rules remain in the private `CONTACT_BLOCKLIST` secret.

## Runtime storage and refresh

`ContactState` (the SQLite-backed Durable Object) owns the snapshot. It persists the normalized domain list and refresh metadata in its own storage. The in-memory `Set` used for lookups is rebuilt from that storage after a Durable Object restart or eviction.

- The first domain check provisions the snapshot when no valid one is stored. A manual call to the Durable Object's internal `refreshDisposableDomains` method refreshes it immediately.
- A successful refresh schedules the next refresh 14 days later through the existing alarm scheduler. The alarm reschedules itself, so refreshes do not depend on deployments or ongoing contact traffic.
- A failed refresh preserves the last valid snapshot and schedules a retry after 24 hours. If no valid snapshot exists, checks continue with the private extra configuration until a later provisioning attempt succeeds.
- Domain checks share the existing Durable Object attempt call instead of adding another round trip.

Fetches are bounded by an 8-second timeout, up to 3 attempts, a 512 KiB body cap and a 20,000-domain cap. The source must contain at least 100 valid entries. Hosts are lowercased, normalized, deduplicated and sorted; malformed entries, oversized responses, too few or too many domains, and refreshes that would remove more than half of the previous entries are rejected. Validated replacements are written atomically with their metadata.

## Precedence

`EMAIL_ALLOWLIST` (private Worker configuration) bypasses the disposable snapshot for an exact email address. It does not bypass manual `CONTACT_BLOCKLIST` rules: manual blocks are evaluated after the allowlist check. `DISPOSABLE_EXTRA` remains an optional private comma-separated additional list. Disposable rules match a listed domain and its subdomains on a label boundary.
