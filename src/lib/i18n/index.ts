import en from "./en";
import de from "./de";
import faAF from "./fa-AF";

export type TranslationSchema = {
  meta: {
    title: string;
    description: string;
  };
  hero: {
    heading: string;
    subheading: string;
    cta: string;
  };
  about: {
    heading: string;
    paragraphs: string[];
    cta: string;
  };
  projects: {
    github: string;
    githubSuffix: string;
  };
  selectedWork: {
    heading: string;
    paragraph: string;
    project: string;
    article: string;
    allProjects: string;
    allArticles: string;
    empty: string;
  };
  work: {
    metaTitle: string;
    metaDescription: string;
    heading: string;
    paragraph: string;
    empty: string;
    detail: {
      label: string;
      features: string;
      tech: string;
      live: string;
      repo: string;
      back: string;
    };
  };
  articles: {
    metaTitle: string;
    metaDescription: string;
    heading: string;
    paragraph: string;
    empty: string;
    readTime: string;
    readTimeLong: string;
    readArticle: string;
    updatedOn: string;
    allLanguages: string;
    filterLabel: string;
    medium: string;
    mediumSuffix: string;
    detail: {
      back: string;
    };
  };
  contact: {
    heading: string;
    paragraph: string;
    fallbackTitle: string;
    backHome: string;
    form: {
      firstName: string;
      lastName: string;
      email: string;
      phone: string;
      message: string;
      submit: string;
      success: string;
      error: string;
      errorUnavailable: string;
      rateLimit: string;
      rateLimitRetry: string;
      rateLimitSeconds: string;
      rateLimitOneSecond: string;
      rateLimitMinutes: string;
      rateLimitOneMinute: string;
      verificationRequired: string;
      verificationFailed: string;
      retryVerification: string;
      enableJavaScript: string;
      sending: string;
      invalid: string;
      company: string;
      website: string;
      subject: string;
      reason: string;
      reasonRecruitment: string;
      reasonCollaboration: string;
      reasonEvent: string;
      reasonInterview: string;
      reasonOther: string;
      consent1: string;
      consent2: string;
      privacy: string;
      fieldErrors: {
        required: string;
        tooLong: string;
        invalidEmail: string;
        invalidReason: string;
        consentRequired: string;
        invalid: string;
      };
    };
    autoreply: {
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
    };
  };
  footer: {
    paragraph1: string;
    paragraph2: string;
    impressum: { name: string; href: string };
    disclaimer: { name: string; href: string };
    copyright: { name: string; href: string };
    privacy: { name: string; href: string };
    follow: string;
    mywork: string;
    notice: string;
    legal: { name: string; href: string };
  };
  navlinks: {
    sitename: string;
    about: { name: string; href: string };
    projects: { name: string; href: string };
    articles: { name: string; href: string };
    contact: { name: string; href: string };
    cv: { name: string; href: string };
  };
  cv: {
    photoUnselected: string;
    photoSelected: string;
    download: string;
    fileNoPhoto: string;
    fileWithPhoto: string;
  };
  impressum: {
    title: string;
    heading: string;
    responsible: string;
    email: string;
    menu: string;
    note: string;
    noteAfter: string;
    form: { name: string; href: string };
  };
  sectionNav: {
    label: string;
  };
  ui: {
    home: string;
    toggleMenu: string;
    changeLanguage: string;
    language: string;
    backToTop: string;
    showPhotoTitle: string;
    lightboxClose: string;
    lightboxDialog: string;
    viewProject: string;
    imagePreview: string;
    heroImage: string;
  };
  seo: {
    home: string;
    projects: string;
    articles: string;
    cv: string;
    legal: string;
    caseStudy: string;
    article: string;
    project: string;
    projectsDescription: string;
    personDescription: string;
    personKnowsAbout: string[];
    personAbout: string;
    organizationDescription: string;
    siteNavigation: string[];
    imageAlt: string;
  };
  notFound: { heading: string; home: string };
};

// Canonical BCP 47 tags. Persian is authored as the Afghan Dari variant, and
// `prs` is its ISO 639-3 alias; both resolve to this one dictionary.
export const LANGUAGE_CODES = ["en", "de", "fa-AF"] as const;
export type Lang = (typeof LANGUAGE_CODES)[number];

export const translations: Record<Lang, TranslationSchema> = {
  en,
  de,
  "fa-AF": faAF,
};

/** Text direction used for the page and for direction-aware localized chrome. */
export const LOCALE_DIR: Record<Lang, "ltr" | "rtl"> = {
  en: "ltr",
  de: "ltr",
  "fa-AF": "rtl",
};

/** Open Graph uses underscores where BCP 47 uses hyphens. */
export const OG_LOCALE: Record<Lang, string> = {
  en: "en_US",
  de: "de_DE",
  "fa-AF": "fa_AF",
};

/**
 * Wrapper/heading anchors used by the legal page. German keeps its existing
 * translated anchors, while the privacy wrapper provides a short stable target
 * for the Persian section whose generated heading slug is longer.
 */
export const LEGAL_ANCHORS: Record<
  Lang,
  { disclaimer: string; copyright: string; privacy: string }
> = {
  en: { disclaimer: "disclaimer", copyright: "copyright", privacy: "privacy" },
  de: {
    disclaimer: "haftungsausschluss",
    copyright: "urheberrecht",
    privacy: "datenschutz",
  },
  "fa-AF": {
    disclaimer: "سلب-مسئولیت",
    copyright: "حق-نشر",
    privacy: "حریم-خصوصی",
  },
};

export const isLang = (value: unknown): value is Lang =>
  typeof value === "string" &&
  (LANGUAGE_CODES as readonly string[]).includes(value);

export const localeDir = (lang: Lang): "ltr" | "rtl" => LOCALE_DIR[lang];

export type ComponentKey = keyof TranslationSchema;

export const getProps = <K extends ComponentKey>(
  lang: Lang,
  key: K,
): TranslationSchema[K] => {
  return translations[lang][key];
};
