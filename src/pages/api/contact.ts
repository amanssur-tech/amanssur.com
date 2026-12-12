// src/pages/api/contactForm.ts
// force rebuild 2025-10-05
export const prerender = false;

import type { APIRoute } from "astro";
import { getProps, type Lang } from "../../lib/i18n";
import {
  normalizeWebsite,
  normalizePhone,
  langFullName,
  mapReasonToLabel,
  buildSubmissionRecord,
  sanitize,
} from "@/lib/contact/transform";
import { appendSubmission } from "@/lib/data/store.ts";
import { buildAutoReply, buildContactNotif } from "@/lib/mail";
import type { ContactFormSubmission } from "@/lib/mail/types";
import {
  parseAndValidate,
  checkRateLimit,
  parseDomain,
  isDisposableDomainWithEnv,
} from "@/lib/contact/schema";
import { handleContactMailFlow } from "@/lib/mail/mailer";

export const POST: APIRoute = async ({ request, clientAddress, locals }) => {
  try {
    const readEnv = (source: unknown): Record<string, string> => {
      if (typeof source !== "object" || source === null) return {};
      const record = source as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [key, val] of Object.entries(record)) {
        if (typeof val === "string") out[key] = val;
      }
      return out;
    };
    const localsEnv = locals as {
      runtime?: { env?: unknown };
      env?: unknown;
    };
    const env: Record<string, string> = {
      ...readEnv(localsEnv.runtime?.env),
      ...readEnv(localsEnv.env),
    };
    const isProd = env.MODE === "production";
    const ip = clientAddress || "unknown";
    const t0 = Date.now();

    // Validate data early to determine language for i18n errors
    const formData = await request.formData();
    const data = Object.fromEntries(formData) as Record<string, string>;
    const parsedLang: Lang = data.lang === "de" ? "de" : "en";
    const formI18n = getProps(parsedLang, "contact").form;

    // The Svelte form always asks for JSON. A browser without JS posts the form
    // itself and expects a page back, so answer with a small HTML document there.
    const accept = request.headers.get("accept") ?? "";
    const wantsHtml =
      accept.includes("text/html") && !accept.includes("application/json");
    const htmlPage = (status: number, message: string): Response => {
      const title = parsedLang === "de" ? "Kontakt" : "Contact";
      const back =
        parsedLang === "de" ? "Zurück zur Startseite" : "Back to the homepage";
      return new Response(
        `<!doctype html><html lang="${parsedLang}"><head><meta charset="utf-8">` +
          `<meta name="viewport" content="width=device-width,initial-scale=1">` +
          `<title>${title}</title></head><body style="font-family:system-ui,sans-serif;` +
          `max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.6">` +
          `<p>${message}</p><p><a href="/">${back}</a></p></body></html>`,
        { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    };
    const reply = (status: number, message: string, json?: unknown): Response =>
      wantsHtml
        ? htmlPage(status, message)
        : json === undefined
          ? new Response(message, { status })
          : new Response(JSON.stringify(json), {
              status,
              headers: { "Content-Type": "application/json" },
            });

    // Rate limit check
    if (!checkRateLimit(ip)) {
      return reply(429, formI18n.rateLimit);
    }

    // Validate & parse using centralized schema
    let parsedData: ContactFormSubmission;
    try {
      ({ data: parsedData } = parseAndValidate(formData));
    } catch {
      return reply(400, formI18n.invalid);
    }
    const t1 = Date.now();
    let t2 = t1; // will be updated right after notification send succeeds

    // Allowlist bypass: if EMAIL_ALLOWLIST contains this exact email, skip disposable checks
    const allowCsv = env.EMAIL_ALLOWLIST ?? "";
    const allow = allowCsv
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const isAllowlisted =
      allow.length > 0 && allow.includes(parsedData.email.toLowerCase());

    if (!isAllowlisted) {
      const domain = parseDomain(parsedData.email);
      if (!domain || isDisposableDomainWithEnv(domain)) {
        if (env.MODE !== "production") {
          console.warn(
            `[DISPOSABLE-EMAIL] Blocked submission from ${parsedData.email} (domain: ${domain || "n/a"}, ip: ${ip})`,
          );
        }
        return reply(400, formI18n.invalid);
      }
    }

    const {
      firstName,
      lastName,
      email,
      message,
      lang: submittedLang,
      company,
      website,
      phone,
      reason,
      subjectOther,
    } = parsedData;
    const lang: Lang = submittedLang === "de" ? "de" : "en";

    const langFull = langFullName(lang);

    const reasonLabel = mapReasonToLabel(lang, reason) || "";

    const websiteNorm = normalizeWebsite(website);
    const phoneNorm = normalizePhone(phone);
    const subjectEsc = sanitize(subjectOther) || "";

    const msgPreview = message.replaceAll(/\s+/g, " ").slice(0, 300);
    const slackCtx = `From: ${firstName} ${lastName} <${email}>\nReason: ${reason || "-"}${subjectEsc ? ` (${subjectEsc})` : ""}\nLang: ${lang} | IP: ${ip}\nMsg: ${msgPreview}`;

    // Log submission for daily digest (non-blocking)
    try {
      appendSubmission(
        buildSubmissionRecord({
          firstName,
          lastName,
          email,
          message,
          lang,
          company: company || undefined,
          website: website || undefined,
          phone: phone || undefined,
          ip,
          ...(subjectOther ? { subjectOther } : {}),
          ...(reason ? { reason } : {}),
        }),
      );
    } catch {
      // ignore logging errors
    }

    // Build notif email with the extracted template
    const {
      subject: notifSubject,
      text: notifText,
      html: notifHtml,
    } = buildContactNotif({
      firstName,
      lastName,
      email,
      message,
      langFull,
      reasonLabel,
      reason,
      subjectEsc,
      company: company || undefined,
      phoneNorm: phoneNorm || undefined,
      websiteNorm: websiteNorm || undefined,
    });
    // Prebuild auto‑reply so we can enqueue it even if notif send fails in DEV
    const ar = buildAutoReply({
      t: getProps(lang, "contact").autoreply,
      firstName,
      message,
      reasonLabel,
      subjectEsc,
      ...(subjectOther ? { subjectOther } : {}),
      ...(reason ? { reason } : {}),
    });

    const result = await handleContactMailFlow({
      firstName,
      lastName,
      email,
      message,
      lang,
      ip,
      notifText,
      notifHtml,
      notifSubject,
      ar,
      slackCtx,
      env,
      isProd,
    });

    t2 = result.t2;

    // Nothing was delivered and nothing was stored: say so instead of claiming
    // the message went through. The form shows this text as its error message.
    if (!result.ok) {
      return reply(502, formI18n.errorUnavailable);
    }

    if (result.queued) {
      return reply(200, formI18n.success, { ok: true, queued: true });
    }

    const t3 = Date.now();
    if (!isProd) {
      console.log(
        `[contact] validate=${t1 - t0}ms notif=${t2 - t1}ms bg=${t3 - t2}ms total=${t3 - t0}ms`,
      );
    }

    return reply(200, formI18n.success, { ok: true });
  } catch (err) {
    const formI18n = getProps("en", "contact").form; // fallback to English
    console.error("Contact form error:", err);
    return new Response(formI18n.error, { status: 500 });
  }
};
