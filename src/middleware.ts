import type { MiddlewareHandler } from "astro";
import { resolveLang } from "./lib/lang";

// The old /portfolio namespace is retired, but backlinks and search results still
// point at it. Cloudflare Pages does not apply public/_redirects to requests that
// a Function serves, and _routes.json sends everything here, so the redirect has
// to live in the middleware.
const PORTFOLIO_PREFIX = "/portfolio";

const legacyPortfolioTarget = (pathname: string, search: string): string | null => {
  const path = pathname.replace(/\/+$/, "") || "/";

  if (path === PORTFOLIO_PREFIX) return `/projects${search}`;
  if (!path.startsWith(`${PORTFOLIO_PREFIX}/`)) return null;

  const rest = path.slice(PORTFOLIO_PREFIX.length + 1);
  return rest ? `/projects/${rest}${search}` : `/projects${search}`;
};

export const onRequest: MiddlewareHandler = async (context, next) => {
  if (context.request.method === "GET" || context.request.method === "HEAD") {
    const target = legacyPortfolioTarget(context.url.pathname, context.url.search);
    if (target) return context.redirect(target, 301);
  }

  const acceptLanguage = context.request.headers.get("accept-language");
  const lang = resolveLang({ cookies: context.cookies, acceptLanguage });

  (context.locals as Record<string, unknown>).lang = lang;

  return next();
};
