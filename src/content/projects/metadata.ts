/**
 * Project metadata, one entry per project, with the copy for every language
 * side by side. Each project has a folder under src/content/projects holding
 * en.md, de.md and fa-AF.md bodies, so every language file has the same shape
 * and a new language is one file per project plus one `copy` block.
 *
 * Validation lives in src/lib/content/project-schema.ts so hydrated components
 * can import this data without pulling Zod into the browser bundle.
 */
export type ProjectSummaryCopy = {
  challenge: string;
  role: string;
  solution: string;
  outcome: string;
};

export type ProjectCopy = {
  title: string;
  description: string;
  features: string[];
  summary: ProjectSummaryCopy;
};

export type ProjectRelated = {
  projects?: string[];
  articles?: string[];
};

export type ProjectMeta = {
  tech: string[];
  liveUrl?: string;
  liveLabel?: { en: string; de: string; "fa-AF": string };
  repoUrl?: string;
  heroImage: string;
  hideLiveUrl?: boolean;
  hideRepoUrl?: boolean;
  published: boolean;
  related?: ProjectRelated;
  copy: {
    en: ProjectCopy;
    de: ProjectCopy;
    "fa-AF": ProjectCopy;
  };
};

export const projectMeta: Record<string, ProjectMeta> = {
  "case-intake-automation": {
    tech: ["n8n", "Google Sheets", "Slack", "JavaScript", "Workflow Design"],
    liveUrl: "https://amanssur.com/projects/case-intake-automation",
    repoUrl: "https://github.com/amanssur-tech",
    heroImage: "/images/projects/case-intake-automation/cover.webp",
    hideLiveUrl: true,
    hideRepoUrl: true,
    published: true,
    related: {
      projects: ["tree-markdown", "viz-dashboard"],
      articles: ["mcp-before-you-trust-ai"],
    },
    copy: {
      en: {
        title: "Case Intake and Routing Automation",
        description:
          "Turns scattered, incomplete requests into routed cases with an owner, priority and written reason in about three seconds, then follows up when a case stalls.",
        features: [
          "Every request leaves intake with a case ID, an owner and a priority in about three seconds.",
          "Incomplete requests are flagged as Waiting for Info instead of entering the queue looking ready.",
          "Routing decisions carry a one line written reason, so the queue stays explainable.",
          "The follow-up sweep waits 24 hours between reminders and escalates on the third.",
        ],
        summary: {
          challenge:
            "Requests arrived through a form, email, chat and calls in different shapes and urgency, so ownership, priority and follow-up depended on someone remembering.",
          role: "Designed and built the private n8n workflows, routing rules and daily follow-up loop.",
          solution:
            "One private intake form classifies each request with explicit category, priority and owner rules, writes one case to Google Sheets and posts a Slack card; a daily sweep follows up on stalled cases.",
          outcome:
            "Every request becomes an owned case in about three seconds; incomplete requests are flagged instead of looking ready, and reminders or escalations happen without manual chasing.",
        },
      },
      de: {
        title: "Case-Intake und Routing-Automation",
        description:
          "Aus verstreuten, unvollständigen Anfragen werden in rund drei Sekunden Vorgänge mit Zuständigkeit, Priorität und nachvollziehbarer Begründung; liegengebliebene Fälle werden automatisch nachverfolgt.",
        features: [
          "Jede Anfrage wird in rund drei Sekunden zu einem Vorgang mit Nummer, Zuständigkeit und Priorität.",
          "Unvollständige Anfragen werden als „Waiting for Info“ markiert, statt als bearbeitbar in der Warteschlange zu landen.",
          "Jede Zuweisung wird in einem Satz begründet, damit die Warteschlange nachvollziehbar bleibt.",
          "Zwischen zwei Erinnerungen liegen 24 Stunden, nach der dritten wird eskaliert.",
        ],
        summary: {
          challenge:
            "Anfragen kamen über Formular, E-Mail, Chat und Telefon in unterschiedlicher Form und Dringlichkeit – Zuständigkeit, Priorität und Nachfassen hingen davon ab, ob sich jemand daran erinnerte.",
          role: "Die privaten n8n-Workflows, die Routing-Regeln und die tägliche Nachfass-Schleife entworfen und gebaut.",
          solution:
            "Ein privates Eingabeformular ordnet jede Anfrage mit klaren Regeln für Kategorie, Priorität und Zuständigkeit ein, schreibt einen Vorgang in Google Sheets und postet eine Slack-Karte; ein täglicher Lauf verfolgt liegengebliebene Fälle weiter.",
          outcome:
            "Jede Anfrage wird in rund drei Sekunden zu einem zugewiesenen Vorgang; unvollständige Anfragen werden markiert, statt fertig zu wirken, und Erinnerungen oder Eskalationen laufen ohne manuelles Nachfassen.",
        },
      },
      "fa-AF": {
        title: "ثبت، ارجاع و پیگیری خودکار درخواست‌ها",
        description:
          "درخواست‌های پراکنده و ناقص را در حدود سه ثانیه به پرونده‌هایی با مسئول، اولویت و دلیل ارجاع تبدیل می‌کند و درخواست‌های معطل‌مانده را پیگیری می‌کند.",
        features: [
          "در حدود سه ثانیه پس از ارسال فورم، شمارهٔ درخواست، اولویت و مسئول رسیدگی مشخص می‌شود.",
          "درخواست‌های ناقص با وضعیت «در انتظار معلومات» ثبت می‌شوند و اولویت خود را حفظ می‌کنند.",
          "سیستم در یک جمله توضیح می‌دهد که چرا درخواست را به بخش مربوط سپرده است.",
          "بین دو یادآوری ۲۴ ساعت فاصله است. بار سوم، سیستم موضوع را به سطح بالاتر ارجاع می‌دهد.",
        ],
        summary: {
          challenge:
            "درخواست‌ها از فورم، ایمیل، چت و تماس‌های تلفنی با شکل و فوریت متفاوت می‌رسیدند؛ به همین دلیل مسئول رسیدگی، اولویت و پیگیری به حافظهٔ افراد وابسته بود.",
          role: "روندهای کاری خصوصی n8n، قواعد ارجاع و روند پیگیری روزانه را طراحی و پیاده‌سازی کردم.",
          solution:
            "یک فورم خصوصی هر درخواست را بر اساس قواعد روشن برای دسته، اولویت و مسئول رسیدگی طبقه‌بندی می‌کند، یک پرونده در Google Sheets ثبت می‌کند و کارت آن را در Slack می‌فرستد؛ یک بررسی روزانه پرونده‌های معطل‌مانده را پیگیری می‌کند.",
          outcome:
            "هر درخواست در حدود سه ثانیه به پرونده‌ای با مسئول مشخص تبدیل می‌شود؛ درخواست‌های ناقص به‌جای آماده به نظر رسیدن علامت‌گذاری می‌شوند و یادآوری‌ها یا ارجاع‌ها بدون پیگیری دستی انجام می‌شوند.",
        },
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
    heroImage: "/images/projects/tree-markdown/cover.webp",
    published: true,
    related: {
      projects: ["case-intake-automation", "viz-dashboard"],
    },
    copy: {
      en: {
        title: "Tree Markdown Parser",
        description:
          "Turns fragile directory-tree code blocks into one shared structure that renders as collapsible HTML, Mermaid, plain text or PDF, so trees survive previews and exports.",
        features: [
          "Parses tree blocks into an AST, so every output renders the same tree.",
          "Folders collapse through native details elements, with no JavaScript and no build step.",
          "CLI, remark and markdown-it plugins, and a VS Code extension.",
          "tmd --to pdf preprocesses the file and hands it to Pandoc with two stylesheets.",
        ],
        summary: {
          challenge:
            "Directory trees in documents were just fenced code-block text; they broke across fonts, indentation, previews, HTML and PDF exports and carried no real structure.",
          role: "Sole author of the parser, renderers, CLI, remark/markdown-it plugins and VS Code extension.",
          solution:
            "A parser turns a fenced tree block into one AST, and separate renderers output the same tree as native collapsible HTML, Mermaid, plain text or a Pandoc/WeasyPrint PDF.",
          outcome:
            "One source tree stays consistent from preview to HTML to PDF, and folders collapse in HTML through native details elements without JavaScript.",
        },
      },
      de: {
        title: "Tree Markdown Parser",
        description:
          "Verwandelt zerbrechliche Baum-Blöcke aus Verzeichnisbäumen in eine gemeinsame Struktur, die als einklappbares HTML, Mermaid, Klartext oder PDF erscheint – damit Bäume Vorschauen und Exporte überstehen.",
        features: [
          "Liest Baum-Blöcke in einen AST ein, damit jede Ausgabe denselben Baum zeigt.",
          "Ordner klappen über native details-Elemente auf, ohne JavaScript und ohne Build-Schritt.",
          "CLI, remark- und markdown-it-Plugin sowie eine VS-Code-Erweiterung.",
          "tmd --to pdf bereitet die Datei auf und übergibt sie mit zwei Stylesheets an Pandoc.",
        ],
        summary: {
          challenge:
            "Verzeichnisbäume in Dokumenten waren nur Text in Code-Blöcken; sie zerbrachen durch Schriften, Einrückung, Vorschauen, HTML und PDF-Exporte und hatten keine echte Struktur.",
          role: "Alleiniger Autor von Parser, Renderern, CLI, remark-/markdown-it-Plugins und VS-Code-Erweiterung.",
          solution:
            "Ein Parser übersetzt einen Baum-Block in einen gemeinsamen AST; getrennte Renderer geben denselben Baum als natives einklappbares HTML, Mermaid, Klartext oder PDF über Pandoc/WeasyPrint aus.",
          outcome:
            "Ein Quellbaum bleibt von der Vorschau über HTML bis PDF konsistent, und Ordner klappen in HTML über native details-Elemente ohne JavaScript auf.",
        },
      },
      "fa-AF": {
        title: "نمایش ساختار درختی در مارک‌داون",
        description:
          "بلوک‌های شکنندهٔ ساختار درختی را به یک ساختار مشترک تبدیل می‌کند که در قالب HTML بازشونده، Mermaid، متن ساده یا PDF نمایش داده می‌شود تا درخت‌ها در پیش‌نمایش و خروجی‌ها سالم بمانند.",
        features: [
          "پارسر از هر بلاک کد با برچسب «tree» یک ساختار درختی (AST) می‌سازد که مبنای همهٔ خروجی‌هاست.",
          "در نسخهٔ HTML، فولدرها به کمک عنصر details باز و بسته می‌شوند. برای این کار به جاوااسکریپت یا مرحلهٔ جداگانهٔ ساخت نیاز نیست.",
          "می‌توانید از این ابزار در ترمینل، در VS Code یا از طریق افزونه‌های remark و markdown-it استفاده کنید.",
          "فرمان tmd --to pdf فایل را پیش‌پردازش می‌کند و همراه با دو فایل CSS به Pandoc می‌سپارد.",
        ],
        summary: {
          challenge:
            "درخت‌های پوشه در اسناد فقط متن داخل بلوک کد بودند؛ به‌خاطر فونت، فرورفتگی، پیش‌نمایش، HTML و خروجی PDF خراب می‌شدند و ساختار واقعی نداشتند.",
          role: "پارسر، رندرکننده‌ها، CLI، افزونه‌های remark و markdown-it و افزونهٔ VS Code را خودم نوشتم.",
          solution:
            "پارسر یک بلوک درختی را به یک AST مشترک تبدیل می‌کند و رندرکننده‌های جدا همان درخت را به‌صورت HTML بازشوندهٔ بومی، Mermaid، متن ساده یا PDF با Pandoc و WeasyPrint بیرون می‌دهند.",
          outcome:
            "یک درخت منبع از پیش‌نمایش تا HTML و PDF یکسان می‌ماند و فولدرها در HTML با عنصرهای بومی details و بدون جاوااسکریپت باز و بسته می‌شوند.",
        },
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
    heroImage: "/images/projects/viz-dashboard/cover.webp",
    published: true,
    related: {
      projects: ["tree-markdown", "case-intake-automation"],
    },
    copy: {
      en: {
        title: "D3 Visualizations Dashboard",
        description:
          "Makes data answer a question at a glance: nine hand-built D3 chart types in a reusable React shell, with English/German copy, light/dark themes and one route per case study.",
        features: [
          "Modular React router with a dashboard landing page and a route per case study.",
          "Custom useD3 hook that keeps SVG rendering in sync with React's lifecycle.",
          "Nine D3 renderers, each owning one chart type, from bars and lines to parallel coordinates.",
          "Bilingual copy via i18next, with the chosen language kept in a cookie.",
          "Light and dark themes, responsive from 390 pixels up.",
        ],
        summary: {
          challenge:
            "Many dashboards look finished without making their data easy to read or answering a clear question, especially on smaller screens.",
          role: "Sole designer and developer of the React shell, custom useD3 hook and nine D3 chart renderers.",
          solution:
            "Each case study has its own route and purpose-built D3 chart inside a shared shell with English/German copy, light/dark themes and a useD3 hook that keeps SVG rendering in step with React.",
          outcome:
            "Nine chart types make their questions legible on desktop and mobile, and each new case study can be added as an isolated route without touching existing ones.",
        },
      },
      de: {
        title: "D3 Datenvisualisierungs-Dashboard",
        description:
          "Lässt Daten eine Frage auf einen Blick beantworten: neun selbst gebaute D3-Diagrammtypen in einer wiederverwendbaren React-Hülle, mit englischen und deutschen Texten, hellem und dunklem Modus und einer Route pro Fallstudie.",
        features: [
          "Modularer React-Router mit Übersichtsseite und einer eigenen Route pro Fallstudie.",
          "Eigener useD3-Hook, der die SVG-Ausgabe im Takt von React hält.",
          "Neun D3-Renderer, jeder für einen Diagrammtyp, von Balken und Linien bis zu parallelen Koordinaten.",
          "Zweisprachige Texte über i18next, die gewählte Sprache bleibt im Cookie.",
          "Heller und dunkler Modus, responsiv ab 390 Pixeln.",
        ],
        summary: {
          challenge:
            "Viele Dashboards wirken fertig, machen ihre Daten aber weder leicht lesbar noch beantworten sie eine klare Frage – besonders auf kleinen Bildschirmen.",
          role: "Alleiniger Designer und Entwickler der React-Hülle, des eigenen useD3-Hooks und der neun D3-Renderer.",
          solution:
            "Jede Fallstudie hat eine eigene Route und ein maßgeschneidertes D3-Diagramm in einer gemeinsamen Hülle mit englischen und deutschen Texten, hellem und dunklem Modus sowie einem useD3-Hook, der das SVG-Rendering mit React synchron hält.",
          outcome:
            "Neun Diagrammtypen beantworten ihre Fragen auf Desktop und Smartphone, und jede neue Fallstudie lässt sich als getrennte Route ergänzen, ohne bestehende anzufassen.",
        },
      },
      "fa-AF": {
        title: "داشبورد نمایش داده‌ها با D3",
        description:
          "داده‌ها را به‌گونه‌ای نمایش می‌دهد که پاسخ یک پرسش را در یک نگاه ببینید: نُه نوع نمودار D3 در یک پوستهٔ قابل استفادهٔ مجدد React، با متن انگلیسی و آلمانی، حالت روشن و تاریک و یک مسیر جدا برای هر مطالعهٔ موردی.",
        features: [
          "هر نمونه در React Router مسیر جداگانه‌ای دارد. می‌توان نمونهٔ تازه‌ای افزود، بی‌آن‌که صفحه‌های قبلی تغییر کنند.",
          "هوک useD3 زمان رسم و به‌روزرسانی نمودارهای SVG را با تغییرات صفحه در React هماهنگ می‌کند.",
          "برای هر یک از نُه نوع نمودار، از نمودار میله‌ای تا نمودار با محورهای موازی، یک تابع جداگانه در D3 نوشته‌ام.",
          "با استفاده از i18next، متن‌ها به انگلیسی و آلمانی در دسترس‌اند. زبان انتخابی شما در یک کوکی ذخیره می‌شود.",
          "هر دو حالت روشن و تاریک برای نمایشگرهایی با عرض ۳۹۰ پیکسل یا بیشتر طراحی شده‌اند.",
        ],
        summary: {
          challenge:
            "بسیاری از داشبوردها آماده به نظر می‌رسند، اما داده‌ها را آسان‌خوان نمی‌کنند و به پرسش روشنی پاسخ نمی‌دهند؛ به‌ویژه در نمایشگرهای کوچک.",
          role: "طراح و توسعه‌دهندهٔ پوستهٔ React، هوک اختصاصی useD3 و نُه رندرکنندهٔ نمودار D3 بودم.",
          solution:
            "هر مطالعهٔ موردی مسیر و نمودار D3 اختصاصی خود را دارد و داخل پوسته‌ای مشترک با متن انگلیسی و آلمانی، حالت روشن و تاریک و هوک useD3 اجرا می‌شود؛ هوک یادشده رسم SVG را با React هماهنگ نگه می‌دارد.",
          outcome:
            "نُه نوع نمودار پرسش‌هایشان را در دسکتاپ و موبایل خوانا نشان می‌دهند و هر مطالعهٔ تازه می‌تواند به‌صورت مسیر جداگانه بیاید، بدون تغییر دادن مطالعه‌های قبلی.",
        },
      },
    },
  },
};
