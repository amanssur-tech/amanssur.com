// Server-only JSON-LD construction. Keep this module out of the client bundle:
// the browser only swaps prebuilt localized nodes from the inert payload.
import type { CollectionEntry } from "astro:content";
import { getProjectMeta, projectSlug } from "./content/projects";
import { LANGUAGE_CODES, getProps, type Lang } from "./i18n";
import type { ProjectSummary } from "./summaries";
import {
  LOCALIZED_STRUCTURED_DATA_IDS,
  type LocalizedStructuredDataId,
} from "./structured-data-ids";

export type StructuredDataScript = {
  id?: LocalizedStructuredDataId;
  data: Record<string, unknown>;
};

export type LocalizedStructuredData = Record<
  Lang,
  Partial<Record<LocalizedStructuredDataId, Record<string, unknown>>>
>;

type StructuredDataInput = {
  lang: Lang;
  page?: string;
  title: string;
  pathname: string;
  projects?: ProjectSummary[];
  projectEntry?: CollectionEntry<"projects"> | null;
  articleEntry?: CollectionEntry<"articles"> | null;
};

type StructuredDataBundleInput = {
  lang: Lang;
  page?: string;
  pathname: string;
  titles: Record<Lang, string>;
  projects?: ProjectSummary[];
  projectEntry?: CollectionEntry<"projects"> | null;
  articleEntry?: CollectionEntry<"articles"> | null;
};

type Crumb = {
  "@type": "ListItem";
  position: number;
  name: string;
  item: string;
};

export function buildStructuredData({
  lang,
  page = "home",
  title,
  pathname,
  projects = [],
  projectEntry = null,
  articleEntry = null,
}: StructuredDataInput): StructuredDataScript[] {
  const copy = getProps(lang, "seo");
  const pageLabel: Record<string, string> = {
    projects: copy.projects,
    articles: copy.articles,
    cv: copy.cv,
    legal: copy.legal,
  };

  const crumbs: Crumb[] = [
    {
      "@type": "ListItem",
      position: 1,
      name: copy.home,
      item: "https://amanssur.com/",
    },
  ];

  if (pageLabel[page]) {
    crumbs.push({
      "@type": "ListItem",
      position: 2,
      name: pageLabel[page],
      item: `https://amanssur.com${pathname}`,
    });
  }

  if (page === "projectdetail") {
    crumbs.push(
      {
        "@type": "ListItem",
        position: 2,
        name: copy.projects,
        item: "https://amanssur.com/projects",
      },
      {
        "@type": "ListItem",
        position: 3,
        name:
          (projectEntry &&
            getProjectMeta(projectSlug(projectEntry))?.copy[lang].title) ??
          copy.caseStudy,
        item: `https://amanssur.com${pathname}`,
      },
    );
  }

  if (page === "articledetail") {
    crumbs.push(
      {
        "@type": "ListItem",
        position: 2,
        name: copy.articles,
        item: "https://amanssur.com/articles",
      },
      {
        "@type": "ListItem",
        position: 3,
        name: articleEntry?.data.title ?? copy.article,
        item: `https://amanssur.com${pathname}`,
      },
    );
  }

  // A single "Home" crumb tells search engines nothing, and 404/test pages carry
  // their own navigational rules, so only multi-level trails are emitted.
  const showBreadcrumb = crumbs.length > 1;
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs,
  };

  const itemListLd =
    page === "projects" && projects.length
      ? {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: copy.projects,
          description: copy.projectsDescription,
          url: "https://amanssur.com/projects",
          numberOfItems: projects.length,
          itemListElement: projects.map((project, index) => ({
            "@type": "ListItem",
            position: index + 1,
            url: `https://amanssur.com/projects/${project.slug}`,
          })),
        }
      : null;

  // One BlogPosting per article, built entirely from the collection entry, so it
  // applies to one article or hundreds without per-article changes.
  const articleUrl = `https://amanssur.com${pathname}`;
  const blogPostingLd =
    page === "articledetail" && articleEntry
      ? {
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          "@id": `${articleUrl}#article`,
          headline: articleEntry.data.title,
          description: articleEntry.data.description,
          author: { "@id": "https://amanssur.com/#person" },
          publisher: { "@id": "https://amanssur.com/#person" },
          datePublished: articleEntry.data.publishedAt.toISOString(),
          ...(articleEntry.data.updatedAt
            ? { dateModified: articleEntry.data.updatedAt.toISOString() }
            : {}),
          inLanguage: articleEntry.data.lang,
          mainEntityOfPage: articleUrl,
          ...(articleEntry.data.cover
            ? { image: `https://amanssur.com${articleEntry.data.cover}` }
            : {}),
        }
      : null;

  const personLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    "@id": "https://amanssur.com/#person",
    name: "Amanullah Manssur",
    url: "https://amanssur.com",
    image: "https://amanssur.com/images/home/hero-photo.webp",
    jobTitle: "Solutions Engineer",
    worksFor: [
      {
        "@type": "Organization",
        name: "Manssur Media",
        url: "https://manssurmedia.com",
      },
      {
        "@type": "Organization",
        name: "Commanders Act",
        url: "https://www.commandersact.com",
      },
    ],
    sameAs: [
      "https://github.com/amanssur-tech",
      "https://linkedin.com/in/amanssur",
      "https://x.com/manssurmedia",
    ],
    description: copy.personDescription,
    knowsAbout: copy.personKnowsAbout,
    alumniOf: {
      "@type": "CollegeOrUniversity",
      name: "University of Cologne",
    },
    knowsLanguage: ["English", "German", "Persian (Dari)"],
    subjectOf: "https://amanssur.com/projects",
    about: copy.personAbout,
  };

  const organizationLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Manssur Media",
    url: "https://manssurmedia.com",
    logo: "https://manssurmedia.com/favicons/MM-Logo.svg",
    sameAs: ["https://linkedin.com/company/manssurmedia"],
    description: copy.organizationDescription,
  };

  const personRef = {
    "@type": "Person",
    "@id": "https://amanssur.com/#person",
    name: "Amanullah Manssur",
  };

  const pageLd = {
    "@context": "https://schema.org",
    "@type": page === "cv" ? "ProfilePage" : "WebPage",
    name: title,
    url: `https://amanssur.com${pathname}`,
    inLanguage: lang,
    isPartOf: {
      "@type": "WebSite",
      "@id": "https://amanssur.com/#website",
      url: "https://amanssur.com",
    },
    mainEntity: personRef,
  };

  const siteNavigationLd = {
    "@context": "https://schema.org",
    "@type": "SiteNavigationElement",
    name: copy.siteNavigation,
    url: [
      "https://amanssur.com/#about",
      "https://amanssur.com/projects",
      "https://amanssur.com/articles",
      "https://amanssur.com/cv",
      "https://amanssur.com/#contact",
    ],
  };

  const websiteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": "https://amanssur.com/#website",
    name: "amanssur.com",
    url: "https://amanssur.com",
  };

  const speakableLd = {
    "@context": "https://schema.org",
    "@type": "SpeakableSpecification",
    cssSelector: ["h1", "meta[name='description']"],
  };

  return [
    { id: LOCALIZED_STRUCTURED_DATA_IDS.person, data: personLd },
    { data: websiteLd },
    { id: LOCALIZED_STRUCTURED_DATA_IDS.organization, data: organizationLd },
    ...(showBreadcrumb
      ? [
          {
            id: LOCALIZED_STRUCTURED_DATA_IDS.breadcrumb,
            data: breadcrumbLd,
          },
        ]
      : []),
    ...(itemListLd
      ? [{ id: LOCALIZED_STRUCTURED_DATA_IDS.itemList, data: itemListLd }]
      : []),
    { data: speakableLd },
    {
      id: LOCALIZED_STRUCTURED_DATA_IDS.siteNavigation,
      data: siteNavigationLd,
    },
    { id: LOCALIZED_STRUCTURED_DATA_IDS.page, data: pageLd },
    ...(blogPostingLd ? [{ data: blogPostingLd }] : []),
  ];
}

export function buildStructuredDataBundle({
  lang,
  page = "home",
  pathname,
  titles,
  projects = [],
  projectEntry = null,
  articleEntry = null,
}: StructuredDataBundleInput): {
  active: StructuredDataScript[];
  localized: LocalizedStructuredData;
} {
  const scriptsByLang = {} as Record<Lang, StructuredDataScript[]>;
  const localized = {} as LocalizedStructuredData;

  for (const code of LANGUAGE_CODES) {
    const scripts = buildStructuredData({
      lang: code,
      page,
      title: titles[code],
      pathname,
      projects,
      projectEntry,
      articleEntry,
    });
    scriptsByLang[code] = scripts;
    const nodes: Partial<
      Record<LocalizedStructuredDataId, Record<string, unknown>>
    > = {};
    for (const script of scripts) {
      if (script.id) nodes[script.id] = script.data;
    }
    localized[code] = nodes;
  }

  return { active: scriptsByLang[lang], localized };
}
