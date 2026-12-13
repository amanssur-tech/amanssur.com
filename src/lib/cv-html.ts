import { renderPlain } from './markdown';
import type { Lang } from './i18n';
import CV_EN from '../content/cv.md?raw';
import CV_DE from '../content/cv-de.md?raw';

// Server-side only. The Astro page renders both language variants once and
// passes them to the CV island, so the markdown renderer never enters the
// client bundle.

export type CvHtml = {
  introHtml: string;
  leftHtml: string;
  rightHtml: string;
};

// Icon map for replacing bolded labels with icons
const iconMap: Record<string, string> = {
  '**Location:**': '/icons/location.svg',
  '**Email:**': '/icons/email.svg',
  '**Phone:**': '/icons/phone.svg',
  '**Website:**': '/icons/website.svg',
  '**LinkedIn:**': '/icons/linkedin.svg',
  '**GitHub:**': '/icons/github.svg',
};

export function buildCvHtml(language: Lang): CvHtml {
  let mdRaw: string = language === 'de' ? (CV_DE as string) : (CV_EN as string);

  for (const [label, iconPath] of Object.entries(iconMap)) {
    const labelRegex = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    mdRaw = mdRaw.replace(
      labelRegex,
      `<img src="${iconPath}" alt="${label.replace(/\*\*/g, '').replace(':', '')}" class="cv-icon" />`
    );
  }

  const introParts: string[] = [];
  const leftParts: string[] = [];
  const rightParts: string[] = [];
  let current: 'intro' | 'left' | 'right' = 'intro';

  let buffer: string[] = [];

  const flush = () => {
    if (buffer.length === 0) return;
    const html = renderPlain(buffer.join('\n'));
    if (current === 'intro') introParts.push(html);
    else if (current === 'left') leftParts.push(html);
    else rightParts.push(html);
    buffer = [];
  };

  for (const line of mdRaw.split('\n')) {
    const trimmed = line.trim().toLowerCase();
    if (trimmed === '<!-- col:left -->') {
      flush();
      current = 'left';
      continue;
    }
    if (trimmed === '<!-- col:right -->') {
      flush();
      current = 'right';
      continue;
    }
    buffer.push(line);
  }
  flush();

  return {
    introHtml: introParts.join('\n'),
    leftHtml: leftParts.join('\n'),
    rightHtml: rightParts.join('\n'),
  };
}
