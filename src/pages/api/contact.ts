// Contact endpoint: validates and rate-limits submissions, verifies Turnstile,
// sends or queues the notification and auto-reply, and answers JSON or no-JS HTML.
export const prerender = false;

const SUBMISSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;

import type { APIRoute } from "astro";
import { env as workerEnv } from "cloudflare:workers";
import { getProps, isLang, localeDir, type Lang } from "../../lib/i18n";
import {
  normalizeWebsite,
  normalizePhone,
  langFullName,
  mapReasonToLabel,
  sanitize,
} from "@/lib/contact/transform";
import { buildAutoReply, buildContactNotif, hmacSHA256 } from "@/lib/mail";
import type { ContactFormSubmission } from "@/lib/mail/types";
import {
  parseAndValidate,
  submissionFingerprint,
  parseDomain,
  isDisposableDomainWithEnv,
  ContactValidationError,
} from "@/lib/contact/schema";
import { formatRateLimitDuration } from "@/lib/contact/form-contract";
import { handleContactMailFlow } from "@/lib/mail/mailer";
import { verifyTurnstile } from "@/lib/contact/turnstile";
import { readStringEnv } from "@/lib/contact/runtime-env";
import { getContactState } from "@/lib/contact/state-types";
import { parseBlocklist, isBlockedSubmission } from "@/lib/contact/blocklist";
import {
  logContactDecision,
  senderDomainFrom,
  type ContactDecision,
} from "@/lib/contact/telemetry";

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const telemetry: ContactDecision = {
    rayId: request.headers.get("cf-ray"),
    senderDomain: null,
    honeypot: "unknown",
    turnstile: "not_checked",
    rateLimit: "not_checked",
    outcome: "error",
    status: 500,
  };
  let decisionLogged = false;

  const recordDecision = (status: number, outcome: string): void => {
    telemetry.status = status;
    telemetry.outcome = outcome;
    decisionLogged = true;
    logContactDecision(telemetry);
  };

  try {
    // Worker bindings arrive on the cloudflare:workers env; string config is
    // read separately from the CONTACT_STATE Durable Object binding.
    const env = readStringEnv(workerEnv);
    const contactState = getContactState(workerEnv);
    if (!contactState) {
      throw new Error("CONTACT_STATE binding is not configured");
    }
    const isProd = import.meta.env.PROD;
    const ip = clientAddress || "unknown";
    const t0 = Date.now();

    // Only the site's own form may post here: reject other content types and
    // requests that did not originate from this site. A direct caller can spoof
    // the Origin header, but browsers cannot be tricked into sending the wrong
    // one, so this stops cross-site posts and casual API use.
    const contentType = (
      request.headers.get("content-type") ?? ""
    ).toLowerCase();
    const isFormPost =
      contentType.startsWith("application/x-www-form-urlencoded") ||
      contentType.startsWith("multipart/form-data");
    if (!isFormPost) {
      recordDecision(415, "unsupported_media_type");
      return new Response("Unsupported Media Type", { status: 415 });
    }

    // Reject only requests that declare a foreign origin: browser automation and
    // scripted clients that follow the form contract (form encoding, all required
    // fields, consent, and a Turnstile token) are fine. A browser cannot be
    // tricked into reporting the wrong origin, so cross-site posts are stopped.
    const requestUrl = new URL(request.url);
    const allowedOrigins = new Set([requestUrl.origin]);
    const host = request.headers.get("host");
    if (host) {
      allowedOrigins.add(`${requestUrl.protocol}//${host}`);
      allowedOrigins.add(`https://${host}`);
    }
    const originHeader = request.headers.get("origin");
    const refererHeader = request.headers.get("referer");
    let sourceOrigin: string | null = null;
    try {
      sourceOrigin = originHeader
        ? new URL(originHeader).origin
        : refererHeader
          ? new URL(refererHeader).origin
          : null;
    } catch {
      sourceOrigin = null;
    }
    if (sourceOrigin && !allowedOrigins.has(sourceOrigin)) {
      recordDecision(403, "forbidden_origin");
      return new Response("Forbidden", { status: 403 });
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      recordDecision(400, "invalid_body");
      return new Response("Bad Request", { status: 400 });
    }

    telemetry.senderDomain = senderDomainFrom(formData.get("email"));
    const guardPresent = formData.has("contactGuard");
    const guardValue = formData.get("contactGuard");
    telemetry.honeypot = !guardPresent
      ? "missing"
      : typeof guardValue === "string" && guardValue.trim() === ""
        ? "blank"
        : "filled";

    const turnstileValue = formData.get("cf-turnstile-response");
    const turnstileToken =
      typeof turnstileValue === "string" ? turnstileValue : "";

    const data = Object.fromEntries(formData) as Record<string, string>;
    const parsedLang: Lang = isLang(data.lang) ? data.lang : "en";
    const formI18n = getProps(parsedLang, "contact").form;
    const contactCopy = getProps(parsedLang, "contact");

    // The Svelte form always asks for JSON. A browser without JS posts the form
    // itself and expects a page back, so answer with a small HTML document there.
    const accept = request.headers.get("accept") ?? "";
    const wantsHtml =
      accept.includes("text/html") && !accept.includes("application/json");
    const htmlPage = (
      status: number,
      message: string,
      extraHeaders: Record<string, string> = {},
    ): Response => {
      return new Response(
        `<!doctype html><html lang="${parsedLang}" dir="${localeDir(parsedLang)}"><head><meta charset="utf-8">` +
          `<meta name="viewport" content="width=device-width,initial-scale=1">` +
          `<title>${contactCopy.fallbackTitle}</title></head><body style="font-family:system-ui,sans-serif;` +
          `max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.6">` +
          `<p>${message}</p><p><a href="/">${contactCopy.backHome}</a></p></body></html>`,
        {
          status,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            ...extraHeaders,
          },
        },
      );
    };
    const reply = (
      status: number,
      message: string,
      json?: unknown,
      extraHeaders: Record<string, string> = {},
    ): Response =>
      wantsHtml
        ? htmlPage(status, message, extraHeaders)
        : json === undefined
          ? new Response(message, { status, headers: extraHeaders })
          : new Response(JSON.stringify(json), {
              status,
              headers: { "Content-Type": "application/json", ...extraHeaders },
            });
    const finish = (
      status: number,
      outcome: string,
      message: string,
      json?: unknown,
      extraHeaders: Record<string, string> = {},
    ): Response => {
      recordDecision(status, outcome);
      return reply(status, message, json, extraHeaders);
    };
    const rateLimited = (outcome: string, retryAfter: number): Response => {
      const seconds = Math.max(1, Math.ceil(retryAfter));
      const message = formatRateLimitDuration(seconds, formI18n);
      return finish(
        429,
        outcome,
        message,
        { ok: false, error: "rate_limit", message, retryAfter: seconds },
        { "Retry-After": String(seconds) },
      );
    };

    // Stable per-caller keys are derived before they reach the Durable Object;
    // raw IP addresses never enter shared state.
    const keySecret = env.STELLAR_HMAC_SECRET ?? "contact-key-fallback";
    const attemptKey = await hmacSHA256(keySecret, `contact-attempt:${ip}`);
    const rateKey = await hmacSHA256(keySecret, `contact-rate-limit:${ip}`);
    const attempt = await contactState.admitAttempt(attemptKey);
    if (!attempt.allowed) {
      telemetry.rateLimit = "shared_attempt_limited";
      return rateLimited("rate_limited", attempt.retryAfter);
    }
    telemetry.rateLimit = "shared_attempt_allowed";

    let parsedData: ContactFormSubmission;
    try {
      ({ data: parsedData } = parseAndValidate(formData));
    } catch (error) {
      if (error instanceof ContactValidationError) {
        if (error.generic) {
          return finish(400, "invalid", formI18n.invalid);
        }
        return finish(400, "invalid", formI18n.invalid, {
          ok: false,
          error: "validation",
          message: formI18n.invalid,
          errors: error.fields,
        });
      }
      return finish(400, "invalid", formI18n.invalid);
    }
    const rawSubmissionId = formData.get("submissionId");
    const requestedSubmissionId =
      typeof rawSubmissionId === "string" ? rawSubmissionId.trim() : "";
    if (
      requestedSubmissionId &&
      !SUBMISSION_ID_PATTERN.test(requestedSubmissionId)
    ) {
      return finish(400, "invalid", formI18n.invalid);
    }
    const submissionId = requestedSubmissionId || crypto.randomUUID();
    const t1 = Date.now();
    let t2 = t1;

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
      if (!domain || isDisposableDomainWithEnv(domain, env)) {
        if (!isProd) {
          console.warn(
            `[DISPOSABLE-EMAIL] Blocked submission from ${parsedData.email} (domain: ${domain || "n/a"}, ip: ${ip})`,
          );
        }
        return finish(400, "invalid", formI18n.invalid);
      }
    }

    // Private blocklist rules are checked after validation and before
    // Turnstile or any delivery call, so blocked senders consume no quota.
    if (
      isBlockedSubmission(parsedData, ip, parseBlocklist(env.CONTACT_BLOCKLIST))
    ) {
      return finish(400, "blocked", formI18n.invalid);
    }

    // Turnstile is checked before any submission budget or delivery path is
    // touched, so an invalid token cannot consume a genuine caller's quota.
    // Local hostnames are admitted only in a dev build; deployed production
    // must not accept a token minted for localhost.
    const turnstile = await verifyTurnstile({
      token: turnstileToken,
      remoteIp: ip,
      env,
      isProd,
    });
    if (!turnstile.ok) {
      telemetry.turnstile = `failed:${turnstile.reason}`;
      return finish(403, "turnstile_failed", formI18n.verificationFailed);
    }
    telemetry.turnstile = "passed";

    // Shared submission limits, duplicate fingerprints and rate windows live in
    // the Durable Object and are checked atomically after validation.
    const fingerprint = await submissionFingerprint(parsedData);
    const reservation = await contactState.reserveSubmission(
      rateKey,
      fingerprint,
      submissionId,
    );
    if (reservation.status === "accepted") {
      telemetry.rateLimit = "already_accepted";
      return finish(200, "accepted_duplicate", formI18n.success, { ok: true });
    }
    if (reservation.status === "duplicate") {
      telemetry.rateLimit = "duplicate";
      return rateLimited("rate_limited", reservation.retryAfter);
    }
    if (reservation.status === "limited") {
      telemetry.rateLimit = "shared_limited";
      return rateLimited("rate_limited", reservation.retryAfter);
    }
    telemetry.rateLimit = "shared_allowed";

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
    const lang: Lang = submittedLang;

    const langFull = langFullName(lang);

    const reasonLabel = mapReasonToLabel(lang, reason) || "";

    const websiteNorm = normalizeWebsite(website);
    const phoneNorm = normalizePhone(phone);
    const subjectEsc = sanitize(subjectOther) || "";

    const msgPreview = message.replaceAll(/\s+/g, " ").slice(0, 300);
    const slackCtx = `From: ${firstName} ${lastName} <${email}>\nReason: ${reason || "-"}${subjectEsc ? ` (${subjectEsc})` : ""}\nLang: ${lang} | IP: ${ip}\nMsg: ${msgPreview}`;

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
    // Build the auto-reply before sending so the queue has the exact body.
    const ar = buildAutoReply({
      lang,
      t: getProps(lang, "contact").autoreply,
      firstName,
      message,
      reasonLabel,
      subjectEsc,
      ...(subjectOther ? { subjectOther } : {}),
      ...(reason ? { reason } : {}),
    });

    const submission = {
      submissionId,
      digest: {
        ts: new Date().toISOString(),
        firstName,
        lastName,
        email,
        reason: reasonLabel,
        subject: subjectEsc,
        message,
        lang,
      },
    };
    const acceptance = {
      submissionId,
      key: rateKey,
      fingerprint,
      digest: submission.digest,
    };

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
      state: contactState,
      acceptance,
    });

    t2 = result.t2;

    // Nothing was delivered and nothing was stored: say so instead of claiming
    // the message went through. The form shows this text as its error message.
    if (!result.ok) {
      return finish(502, "mail_failed", formI18n.errorUnavailable);
    }

    // Idempotent when the notification fallback already committed acceptance in
    // the enqueue transaction; otherwise this records the accepted submission.
    const accepted = await contactState.acceptSubmission(acceptance);
    if (!accepted.accepted) {
      console.error("[contact] acceptance was not recorded after delivery");
      return finish(502, "accept_failed", formI18n.errorUnavailable);
    }

    if (result.queued) {
      return finish(200, "accepted_queued", formI18n.success, {
        ok: true,
        queued: true,
      });
    }

    const t3 = Date.now();
    if (!isProd) {
      console.log(
        `[contact] validate=${t1 - t0}ms notif=${t2 - t1}ms total=${t3 - t0}ms`,
      );
    }

    return finish(200, "accepted", formI18n.success, { ok: true });
  } catch (err) {
    const formI18n = getProps("en", "contact").form; // fallback to English
    console.error("Contact form error:", err);
    if (!decisionLogged) {
      telemetry.outcome = "error";
      telemetry.status = 500;
      logContactDecision(telemetry);
    }
    return new Response(formI18n.error, { status: 500 });
  }
};
