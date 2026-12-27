// Contact response formatting shared by the API route and its tests.
import { localeDir, type Lang } from "@/lib/i18n";
import { formatRateLimitDuration, type RateLimitLabels } from "./form-contract";

export type ContactResponseContext = {
  lang: Lang;
  wantsHtml: boolean;
  fallbackTitle: string;
  backHome: string;
};

export type ContactRateLimitReply = {
  message: string;
  json: {
    ok: false;
    error: "rate_limit";
    message: string;
    retryAfter: number;
  };
  headers: Record<string, string>;
};

export function buildContactResponse(
  context: ContactResponseContext,
  status: number,
  message: string,
  json?: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  if (!context.wantsHtml) {
    if (json === undefined) {
      return new Response(message, { status, headers: extraHeaders });
    }
    return new Response(JSON.stringify(json), {
      status,
      headers: { "Content-Type": "application/json", ...extraHeaders },
    });
  }

  return new Response(
    `<!doctype html><html lang="${context.lang}" dir="${localeDir(context.lang)}"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<title>${context.fallbackTitle}</title></head><body style="font-family:system-ui,sans-serif;` +
      `max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.6">` +
      `<p>${message}</p><p><a href="/">${context.backHome}</a></p></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        ...extraHeaders,
      },
    },
  );
}

export function buildRateLimitReply(
  retryAfter: number,
  labels: RateLimitLabels,
): ContactRateLimitReply {
  const seconds = Math.max(1, Math.ceil(retryAfter));
  const message = formatRateLimitDuration(seconds, labels);
  return {
    message,
    json: {
      ok: false,
      error: "rate_limit",
      message,
      retryAfter: seconds,
    },
    headers: { "Retry-After": String(seconds) },
  };
}
