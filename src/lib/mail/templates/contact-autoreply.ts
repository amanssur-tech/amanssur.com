// Builds the visitor auto-reply from i18n and form data.
import { escapeHtml } from "@/lib/contact/transform";
import type { Lang } from "@/lib/i18n";

export interface AutoReplyI18n {
  subject: string;
  greeting: string;
  greetingSeparator: string;
  lead: string;
  yourMessage: string;
  closing: string;
  regards: string;
  separator: string;
  followMe: string;
  signatureName: string;
  signatureTitle: string;
  reasonLabel?: string; // localized label, e.g. “Collaboration Request”
  reason?: string; // internal reason key, e.g. “collaboration”
  subjectEsc?: string; // if reason === “other”, the escaped user subject
}

export interface AutoReplyParams {
  lang?: Lang; // UI language, used for HTML direction
  t: AutoReplyI18n; // contact.autoreply i18n object
  firstName: string;
  message: string;
  reasonLabel?: string; // localized label (e.g., "Collaboration Request")
  reason?: string; // internal key (e.g., "collaboration")
  subjectEsc?: string; // user subject when reason === "other"
}

export function buildAutoReply(p: AutoReplyParams) {
  const { t, firstName, message, reasonLabel, reason, subjectEsc } = p;
  const lang = p.lang ?? "en";
  const isRtl = lang === "fa-AF";

  const subject = `Re: ${reason === "other" ? subjectEsc : reasonLabel} — ${t.subject}`;

  const text = [
    `${t.greeting} ${firstName}${t.greetingSeparator}`,
    "",
    t.lead,
    "",
    t.yourMessage,
    t.separator,
    message,
    t.separator,
    "",
    t.closing,
    "",
    t.regards,
    "",
    t.signatureName,
    t.signatureTitle,
    "",
    "📧 hi@amanssur.com",
    "🌐 amanssur.com",
    "",
    t.followMe,
    "LinkedIn: linkedin.com/in/amanssur",
    "GitHub: github.com/amanssur-tech",
  ].join("\n");

  const htmlLang = isRtl ? ' lang="fa-AF" dir="rtl"' : "";
  const directionStyle = isRtl
    ? " direction:rtl; text-align:right; font-family: Tahoma, Arial, Helvetica, sans-serif;"
    : "";
  const quoteStyle = isRtl
    ? "margin:0; padding:10px 10px 10px 0; border-right:3px solid #ccc;"
    : "margin:0; padding:10px 0 10px 10px; border-left:3px solid #ccc;";
  const darkQuoteStyle = isRtl
    ? ".dm-body blockquote { border-left: 0 !important; border-right: 3px solid #666 !important; } /* avoid low-contrast #ccc */"
    : ".dm-body blockquote { border-left: 3px solid #666 !important; } /* avoid low-contrast #ccc */";
  const logoCellStyle = isRtl ? "padding-left:10px;" : "padding-right:10px;";
  const ltr = (value: string) =>
    isRtl ? `<span dir="ltr">${value}</span>` : value;

  const html = `
  <style>
  /* Tell clients we support dark mode */
  :root { color-scheme: light dark; supported-color-schemes: light dark; }

  /* Only fix contrast. No layout/margins touched. */
  @media (prefers-color-scheme: dark) {
    /* Let client pick background; we only fix text/accents */
    .dm-body { color: #ddd !important; }                /* overrides the container's inline colour */
    .dm-body strong { color: #eee !important; }         /* headings/bold */
    .dm-body .dm-muted { color: #aaa !important; }      /* your muted spans */
    .dm-body a { color: #4E93FF !important; }           /* readable links on dark */
    ${darkQuoteStyle}
  }
</style>

  <div class="dm-body"${htmlLang} style="max-width:660px; margin:0 auto; padding:30px 40px; font-family: Arial, Helvetica, sans-serif; font-size:16px; line-height:1.5; color:#333;${directionStyle}">
    <p style="margin:0 0 16px 0;"><strong>${t.greeting} ${escapeHtml(firstName)}${t.greetingSeparator}</strong></p>
    <p style="margin:0 0 16px 0;">${t.lead}</p>
    <p style="margin:0 0 16px 0;">${t.yourMessage}<br>
      <blockquote style="${quoteStyle}">
        <em class="dm-muted" style="color:#555;" dir="auto">“${escapeHtml(message).replaceAll("\n", "<br>")}”</em>
      </blockquote>
    </p>
    <p style="margin:0 0 16px 0;">${t.closing}</p>
    <p style="margin:0 0 16px 0;">${t.regards}</p>

    <table cellpadding="0" cellspacing="0" border="0" style="padding-bottom:16px;">
      <tr>
        <td valign="middle" style="${logoCellStyle}">
          <img src="https://amanssur.com/favicons/AM-Logo-180.png" width="40" height="40" alt="Amanullah Manssur Logo" style="display:block;">
        </td>
        <td valign="middle" style="line-height:1.4; font-size:16px;">
          <strong style="font-size:16px;">${escapeHtml(t.signatureName)}</strong><br>
          <span class="dm-muted" style="color:#555; font-size:16px;">${escapeHtml(t.signatureTitle)}</span>
        </td>
      </tr>
    </table>

    <p style="margin:10px 0 16px 0;">
      ${ltr("📧 hi@amanssur.com")}<br>
      ${ltr("🌐 amanssur.com")}
    </p>
    <p style="margin:0;">
      🤝 ${t.followMe}<br>
      LinkedIn: ${ltr('<a href="https://linkedin.com/in/amanssur">linkedin.com/in/amanssur</a>')}<br>
      GitHub: ${ltr('<a href="https://github.com/amanssur-tech">github.com/amanssur-tech</a>')}
    </p>
  </div>
`;

  return { subject, text, html };
}
