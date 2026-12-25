import { z } from "zod";

/**
 * Project metadata, one entry per project, with the copy for every language
 * side by side. Each project has a folder under src/content/projects holding
 * en.md, de.md and fa-AF.md bodies, so every language file has the same shape
 * and a new language is one file per project plus one `copy` block.
 */

const Copy = z.object({
  title: z.string(),
  description: z.string(),
  features: z.array(z.string()),
});

const Project = z.object({
  tech: z.array(z.string()),
  liveUrl: z.url().optional(),
  liveLabel: z
    .object({ en: z.string(), de: z.string(), "fa-AF": z.string() })
    .optional(),
  repoUrl: z.url().optional(),
  heroImage: z.string(),
  hideLiveUrl: z.boolean().optional(),
  hideRepoUrl: z.boolean().optional(),
  published: z.boolean(),
  copy: z.object({
    en: Copy,
    de: Copy,
    "fa-AF": Copy,
  }),
});

export type ProjectMeta = z.infer<typeof Project>;

export const projectMeta = z.record(z.string(), Project).parse({
  "case-intake-automation": {
    tech: ["n8n", "Google Sheets", "Slack", "JavaScript", "Workflow Design"],
    liveUrl: "https://amanssur.com/projects/case-intake-automation",
    repoUrl: "https://github.com/amanssur-tech",
    heroImage:
      "/images/projects/case-intake-automation/case-intake-automation.webp",
    hideLiveUrl: true,
    hideRepoUrl: true,
    published: true,
    copy: {
      en: {
        title: "Case Intake and Routing Automation",
        description:
          "A private case intake and routing system that turns inconsistent requests into structured cases with an owner, a priority and a written reason, then follows up on anything that stalls.",
        features: [
          "Every request leaves intake with a case ID, an owner and a priority in about three seconds.",
          "Incomplete requests are flagged as Waiting for Info instead of entering the queue looking ready.",
          "Routing decisions carry a one line written reason, so the queue stays explainable.",
          "The follow-up sweep waits 24 hours between reminders and escalates on the third.",
        ],
      },
      de: {
        title: "Case-Intake und Routing-Automation",
        description:
          "Ein privates System für den Anfrageeingang, das aus unstrukturierten Anfragen Vorgänge mit Zuständigkeit, Priorität und nachvollziehbarer Begründung macht und bei liegengebliebenen Fällen nachfasst.",
        features: [
          "Jede Anfrage wird in rund drei Sekunden zu einem Vorgang mit Nummer, Zuständigkeit und Priorität.",
          "Unvollständige Anfragen werden als „Waiting for Info“ markiert, statt als bearbeitbar in der Warteschlange zu landen.",
          "Jede Zuweisung wird in einem Satz begründet, damit die Warteschlange nachvollziehbar bleibt.",
          "Zwischen zwei Erinnerungen liegen 24 Stunden, nach der dritten wird eskaliert.",
        ],
      },
      "fa-AF": {
        title: "ثبت، ارجاع و پیگیری خودکار درخواست‌ها",
        description:
          "درخواست‌ها از طریق یک فورم خصوصی ثبت می‌شوند. سیستم اولویت و مسئول رسیدگی را تعیین می‌کند و هر روز درخواست‌های معطل‌مانده را پیگیری می‌کند.",
        features: [
          "در حدود سه ثانیه پس از ارسال فورم، شمارهٔ درخواست، اولویت و مسئول رسیدگی مشخص می‌شود.",
          "درخواست‌های ناقص با وضعیت «در انتظار معلومات» ثبت می‌شوند و اولویت خود را حفظ می‌کنند.",
          "سیستم در یک جمله توضیح می‌دهد که چرا درخواست را به بخش مربوط سپرده است.",
          "بین دو یادآوری ۲۴ ساعت فاصله است. بار سوم، سیستم موضوع را به سطح بالاتر ارجاع می‌دهد.",
        ],
      },
    },
  },
  "tree-markdown": {
    tech: [
      "TypeScript",
      "Node.js",
      "remark/rehype",
      "markdown-it",
      "Pandoc",
      "WeasyPrint",
    ],
    liveUrl:
      "https://marketplace.visualstudio.com/items?itemName=amanssur.vscode-tree-markdown",
    liveLabel: {
      en: "Open in VS Code Marketplace",
      de: "Im VS Code Marketplace öffnen",
      "fa-AF": "مشاهدهٔ افزونه در VS Code Marketplace",
    },
    repoUrl: "https://github.com/amanssur-tech/tree-markdown-parser",
    heroImage: "/images/projects/tree-markdown/before-after.webp",
    published: true,
    copy: {
      en: {
        title: "Tree Markdown Parser",
        description:
          "A parser that turns fenced tree blocks into a real structure, then renders them as collapsible HTML that survives previews, exports and a PDF pipeline.",
        features: [
          "Parses tree blocks into an AST, so every output renders the same tree.",
          "Folders collapse through native details elements, with no JavaScript and no build step.",
          "CLI, remark and markdown-it plugins, and a VS Code extension.",
          "tmd --to pdf preprocesses the file and hands it to Pandoc with two stylesheets.",
        ],
      },
      de: {
        title: "Tree Markdown Parser",
        description:
          "Ein Parser, der Baum-Blöcke in eine echte Struktur übersetzt und daraus einklappbares HTML macht, das Vorschauen, Exporte und eine PDF-Pipeline übersteht.",
        features: [
          "Liest Baum-Blöcke in einen AST ein, damit jede Ausgabe denselben Baum zeigt.",
          "Ordner klappen über native details-Elemente auf, ohne JavaScript und ohne Build-Schritt.",
          "CLI, remark- und markdown-it-Plugin sowie eine VS-Code-Erweiterung.",
          "tmd --to pdf bereitet die Datei auf und übergibt sie mit zwei Stylesheets an Pandoc.",
        ],
      },
      "fa-AF": {
        title: "نمایش ساختار درختی در مارک‌داون",
        description:
          "این ابزار ساختار فایل‌ها و فولدرها را از متن مارک‌داون تشخیص می‌دهد و آن را در پیش‌نمایش، نسخهٔ HTML و فایل PDF یکسان نگه می‌دارد.",
        features: [
          "پارسر از هر بلاک کد با برچسب «tree» یک ساختار درختی (AST) می‌سازد که مبنای همهٔ خروجی‌هاست.",
          "در نسخهٔ HTML، فولدرها به کمک عنصر details باز و بسته می‌شوند. برای این کار به جاوااسکریپت یا مرحلهٔ جداگانهٔ ساخت نیاز نیست.",
          "می‌توانید از این ابزار در ترمینل، در VS Code یا از طریق افزونه‌های remark و markdown-it استفاده کنید.",
          "فرمان tmd --to pdf فایل را پیش‌پردازش می‌کند و همراه با دو فایل CSS به Pandoc می‌سپارد.",
        ],
      },
    },
  },
  "viz-dashboard": {
    tech: [
      "React",
      "Vite",
      "TypeScript",
      "D3.js",
      "Tailwind CSS",
      "Framer Motion",
      "React Router",
      "i18next",
      "Vercel",
    ],
    liveUrl: "https://viz.amanssur.com",
    repoUrl: "https://github.com/amanssur-tech/d3-visualizations",
    heroImage: "/images/projects/viz-dashboard/viz-dashboard.webp",
    published: true,
    copy: {
      en: {
        title: "D3 Visualizations Dashboard",
        description:
          "A multi-view React dashboard for data storytelling: D3 charts, bilingual copy, light and dark theming, and a structure that takes on new case studies without touching the rest.",
        features: [
          "Modular React router with a dashboard landing page and a route per case study.",
          "Custom useD3 hook that keeps SVG rendering in sync with React's lifecycle.",
          "Nine D3 renderers, each owning one chart type, from bars and lines to parallel coordinates.",
          "Bilingual copy via i18next, with the chosen language kept in a cookie.",
          "Light and dark themes, responsive from 390 pixels up.",
        ],
      },
      de: {
        title: "D3 Datenvisualisierungs-Dashboard",
        description:
          "Ein mehrseitiges React-Dashboard für Datengeschichten: D3-Diagramme, zweisprachige Texte, heller und dunkler Modus und ein Aufbau, der neue Fallstudien aufnimmt, ohne den Rest anzufassen.",
        features: [
          "Modularer React-Router mit Übersichtsseite und einer eigenen Route pro Fallstudie.",
          "Eigener useD3-Hook, der die SVG-Ausgabe im Takt von React hält.",
          "Neun D3-Renderer, jeder für einen Diagrammtyp, von Balken und Linien bis zu parallelen Koordinaten.",
          "Zweisprachige Texte über i18next, die gewählte Sprache bleibt im Cookie.",
          "Heller und dunkler Modus, responsiv ab 390 Pixeln.",
        ],
      },
      "fa-AF": {
        title: "داشبورد نمایش داده‌ها با D3",
        description:
          "در هر صفحه، نمودارها به یک پرسش مشخص پاسخ می‌دهند. مثلاً در کدام ساعت‌های روز فروش بیشتر است؟",
        features: [
          "هر نمونه در React Router مسیر جداگانه‌ای دارد. می‌توان نمونهٔ تازه‌ای افزود، بی‌آن‌که صفحه‌های قبلی تغییر کنند.",
          "هوک useD3 زمان رسم و به‌روزرسانی نمودارهای SVG را با تغییرات صفحه در React هماهنگ می‌کند.",
          "برای هر یک از نُه نوع نمودار، از نمودار میله‌ای تا نمودار با محورهای موازی، یک تابع جداگانه در D3 نوشته‌ام.",
          "با استفاده از i18next، متن‌ها به انگلیسی و آلمانی در دسترس‌اند. زبان انتخابی شما در یک کوکی ذخیره می‌شود.",
          "هر دو حالت روشن و تاریک برای نمایشگرهایی با عرض ۳۹۰ پیکسل یا بیشتر طراحی شده‌اند.",
        ],
      },
    },
  },
});

/**
 * Nested collection ids are "<slug>/<locale>" (for example
 * "case-intake-automation/en"). Keep the split in one place so metadata,
 * routes and sitemap URLs continue to use the public slug only.
 */
const PROJECT_ENTRY_RE = /^([^/]+)\/(en|de|fa-AF)$/;

export type ProjectLocale = "en" | "de" | "fa-AF";

function projectParts(entry: { id: string }): {
  slug: string;
  locale: ProjectLocale;
} {
  const id = entry.id.replace(/\.mdx?$/, "");
  const match = PROJECT_ENTRY_RE.exec(id);
  if (!match) {
    throw new Error(`Unexpected project content id: ${entry.id}`);
  }
  return {
    slug: match[1]!,
    locale: match[2] as ProjectLocale,
  };
}

export const projectSlug = (entry: { id: string }) => projectParts(entry).slug;

export const projectLocale = (entry: { id: string }) =>
  projectParts(entry).locale;

export const getProjectMeta = (slug: string): ProjectMeta | undefined =>
  projectMeta[slug];
