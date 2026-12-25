import type { AstroCookies } from "astro";
import type { Lang } from "./locale";

const COOKIE_NAME = "lang";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

type CookieReader = Pick<AstroCookies, "get">;
type CookieWriter = Pick<AstroCookies, "set">;

type WeightedTag = { tag: string; q: number; order: number };

/**
 * Resolve a BCP 47 tag or a Persian ISO 639-3 code to a supported UI locale.
 * Persian is authored in the Afghan Dari variant, so `fa`, `prs`, `pes` and
 * their region variants map to the single `fa-AF` dictionary when they use
 * Perso-Arabic script. Tajik defaults to Cyrillic and is rejected in that form,
 * but an explicit `tg-Arab` tag describes Perso-Arabic Tajik and is accepted.
 * Cyrillic or Latin-script Persian tags cannot read the authored copy.
 */
export const normalizeLang = (value?: string | null): Lang | null => {
  if (!value) return null;
  const tag = value.trim().toLowerCase();
  if (!tag) return null;
  const parts = tag.split("-");
  const language = parts[0];
  if (language === "en") return "en";
  if (language === "de") return "de";
  if (language === "fa" || language === "prs" || language === "pes") {
    return hasArabicScriptOrUnspecified(parts) ? "fa-AF" : null;
  }
  if (language === "tg") {
    return scriptSubtag(parts) === "arab" ? "fa-AF" : null;
  }
  return null;
};

/** Script subtags are four letters and precede extensions or private use. */
const scriptSubtag = (parts: string[]): string | null => {
  for (const part of parts.slice(1)) {
    if (part.length === 1) break;
    if (/^[a-z]{4}$/.test(part)) return part;
  }
  return null;
};

const hasArabicScriptOrUnspecified = (parts: string[]): boolean => {
  const script = scriptSubtag(parts);
  return script === null || script === "arab";
};

export const getLangCookie = (cookies?: CookieReader): Lang | null => {
  if (cookies) {
    return normalizeLang(cookies.get(COOKIE_NAME)?.value ?? undefined);
  }

  if (typeof document !== "undefined") {
    const cookie = document.cookie
      .split("; ")
      .map((row) => row.trim())
      .find((row) => row.startsWith(`${COOKIE_NAME}=`));
    if (cookie) {
      const [, value] = cookie.split("=");
      return normalizeLang(value);
    }
  }

  return null;
};

export const setLangCookie = (lang: Lang, cookies?: CookieWriter) => {
  if (cookies) {
    cookies.set(COOKIE_NAME, lang, {
      path: "/",
      maxAge: COOKIE_MAX_AGE,
      sameSite: "lax",
      secure: true,
    });
    return;
  }

  if (typeof document !== "undefined") {
    document.cookie = `${COOKIE_NAME}=${lang}; Max-Age=${COOKIE_MAX_AGE}; Path=/; SameSite=lax; Secure`;
  }
};

/**
 * Pick the highest-weighted supported non-fallback language from an
 * Accept-Language header. English is deliberately not inspected: it is the
 * default when no German or Persian preference applies, whatever else the
 * header contains. Ranges with q=0 are explicitly refused and unsupported
 * ranges, including `*` and non-Perso-Arabic Persian/Tajik tags, fall through
 * to the next preference.
 */
export const detectLangFromHeader = (
  header?: string | null,
): Exclude<Lang, "en"> | null => {
  if (!header) return null;

  const candidates: WeightedTag[] = header
    .split(",")
    .map((part, order) => {
      const [rawTag = "", ...params] = part.trim().split(";");
      let q = 1;
      for (const param of params) {
        const [key = "", rawValue = ""] = param.trim().split("=");
        if (key.toLowerCase() !== "q") continue;
        const parsed = Number(rawValue.trim());
        q = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 1) : 0;
      }
      return { tag: rawTag.trim().toLowerCase(), q, order };
    })
    .filter((candidate) => candidate.tag !== "" && candidate.q > 0)
    .sort((left, right) => right.q - left.q || left.order - right.order);

  for (const candidate of candidates) {
    if (candidate.tag === "*") continue;
    const lang = normalizeLang(candidate.tag);
    if (lang && lang !== "en") return lang;
  }
  return null;
};

export const detectLangFromNavigator = (): Lang => {
  if (typeof navigator !== "undefined" && navigator.language) {
    return normalizeLang(navigator.language) ?? "en";
  }
  return "en";
};

export const resolveLang = ({
  cookies,
  acceptLanguage,
}: {
  cookies?: AstroCookies;
  acceptLanguage?: string | null;
}): Lang => {
  const cookieLang = cookies ? getLangCookie(cookies) : null;
  if (cookieLang) return cookieLang;

  const headerLang = detectLangFromHeader(acceptLanguage);
  const resolved: Lang = headerLang ?? "en";

  // No cookie is written on the first request: the visitor has not chosen a
  // language yet, and only an explicit choice is stored (see LanguageToggle).
  return resolved;
};
