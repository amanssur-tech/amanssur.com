import { renderPlain } from "./markdown";
import type { Lang } from "./i18n";
import CV_EN from "../content/cv/en.md?raw";
import CV_DE from "../content/cv/de.md?raw";
import CV_FA from "../content/cv/fa-AF.md?raw";

// Server-side only. The Astro page renders every language variant once and
// passes them to the CV island, so the markdown renderer never enters the
// client bundle.

const CV_SOURCES: Record<Lang, string> = {
  en: CV_EN as string,
  de: CV_DE as string,
  "fa-AF": CV_FA as string,
};

export type CvHtml = {
  introHtml: string;
  leftHtml: string;
  rightHtml: string;
};

// Icon map for replacing bolded labels with icons
const iconMap: Record<string, string> = {
  "**Location:**": "/icons/location.svg",
  "**Standort:**": "/icons/location.svg",
  "**Email:**": "/icons/email.svg",
  "**E-Mail:**": "/icons/email.svg",
  "**Phone:**": "/icons/phone.svg",
  "**Telefon:**": "/icons/phone.svg",
  "**Website:**": "/icons/website.svg",
  "**LinkedIn:**": "/icons/linkedin.svg",
  "**GitHub:**": "/icons/github.svg",
  "**موقعیت:**": "/icons/location.svg",
  "**ایمیل:**": "/icons/email.svg",
  "**تلیفون:**": "/icons/phone.svg",
  "**ویب‌سایت:**": "/icons/website.svg",
};

export function buildCvHtml(language: Lang): CvHtml {
  let mdRaw: string = CV_SOURCES[language];

  for (const [label, iconPath] of Object.entries(iconMap)) {
    const labelRegex = new RegExp(
      label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "g",
    );
    mdRaw = mdRaw.replace(
      labelRegex,
      `<img src="${iconPath}" alt="${label.replace(/\*\*/g, "").replace(":", "")}" class="cv-icon" />`,
    );
  }

  const introParts: string[] = [];
  const leftParts: string[] = [];
  const rightParts: string[] = [];
  let current: "intro" | "left" | "right" = "intro";

  let buffer: string[] = [];

  const flush = () => {
    if (buffer.length === 0) return;
    const html = renderPlain(buffer.join("\n"));
    if (current === "intro") introParts.push(html);
    else if (current === "left") leftParts.push(html);
    else rightParts.push(html);
    buffer = [];
  };

  for (const line of mdRaw.split("\n")) {
    const trimmed = line.trim().toLowerCase();
    if (trimmed === "<!-- col:left -->") {
      flush();
      current = "left";
      continue;
    }
    if (trimmed === "<!-- col:right -->") {
      flush();
      current = "right";
      continue;
    }
    buffer.push(line);
  }
  flush();

  return {
    introHtml: introParts.join("\n"),
    leftHtml: leftParts.join("\n"),
    rightHtml: rightParts.join("\n"),
  };
}
