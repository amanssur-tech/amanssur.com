// Known disposable email domains.

const disposableDomains = new Set<string>([
  "10minutemail.com",
  "20minutemail.com",
  "guerrillamail.com",
  "guerrillamailblock.com",
  "mailinator.com",
  "maildrop.cc",
  "yopmail.com",
  "yopmail.net",
  "yopmail.fr",
  "fakeinbox.com",
  "getnada.com",
  "inboxbear.com",
  "inboxkitten.com",
  "spamgourmet.com",
  "sharklasers.com",
  "trashmail.com",
  "trashmail.de",
  "temp-mail.org",
  "tempmail.net",
  "tempmailo.com",
  "throwawaymail.com",
  "mintemail.com",
]);

/** True when the domain is on the disposable list. */
export function isDisposableDomain(domain: string): boolean {
  return disposableDomains.has(domain.toLowerCase());
}
