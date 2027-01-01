import { type Lang } from "./i18n/locale";
import {
  LOCALIZED_STRUCTURED_DATA_IDS,
  LOCALIZED_STRUCTURED_DATA_SCRIPT_ID,
} from "./structured-data-ids";

const LOCALIZED_IDS = new Set<string>(
  Object.values(LOCALIZED_STRUCTURED_DATA_IDS),
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Swaps the server-rendered localized JSON-LD nodes to another language using
 * the inert variants emitted by StructuredData.astro. Every replacement is
 * validated before any script changes, and failures leave the existing graph
 * intact so metadata can never interrupt the language switch.
 */
export function applyLocalizedStructuredData(lang: Lang): void {
  try {
    if (typeof document === "undefined") return;
    const source = document.getElementById(LOCALIZED_STRUCTURED_DATA_SCRIPT_ID);
    if (!source?.textContent) return;

    const payload: unknown = JSON.parse(source.textContent);
    if (!isRecord(payload)) return;
    const variants = payload[lang];
    if (!isRecord(variants)) return;
    const entries = Object.entries(variants);
    if (!entries.length) return;

    const scripts = Array.from(
      document.querySelectorAll<HTMLScriptElement>(
        'script[type="application/ld+json"]',
      ),
    ).filter((script) => script.id !== "" && LOCALIZED_IDS.has(script.id));
    const expectedIds = new Set(scripts.map((script) => script.id));
    if (expectedIds.size !== scripts.length) return;
    if (entries.length !== expectedIds.size) return;

    const plans: Array<{ script: HTMLScriptElement; text: string }> = [];
    for (const [id, data] of entries) {
      if (!expectedIds.has(id) || !isRecord(data)) return;
      if (
        typeof data["@context"] !== "string" ||
        typeof data["@type"] !== "string"
      ) {
        return;
      }
      const script = scripts.find((candidate) => candidate.id === id);
      if (!script) return;

      let current: unknown;
      try {
        current = JSON.parse(script.textContent ?? "");
      } catch {
        return;
      }
      if (!isRecord(current) || current["@type"] !== data["@type"]) return;

      plans.push({ script, text: JSON.stringify(data) });
    }
    if (plans.length !== scripts.length) return;

    for (const { script, text } of plans) script.textContent = text;
  } catch {
    // Structured data is ancillary; keep the original graph when the payload
    // is missing, malformed or incompatible.
  }
}
