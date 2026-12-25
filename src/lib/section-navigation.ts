// Heading discovery and active-section tracking for the section navigator.
// Kept free of Svelte so the scroll and fragment behavior can be reasoned about
// and tested without rendering the navigation UI.

import { headingSlug, uniqueHeadingId } from "./heading-id";

export type SectionHeading = { id: string; label: string };

export type SectionNavigationOptions = {
  contentSelector: string;
  headingSelector?: string;
  onHeadingsChange?: (headings: SectionHeading[]) => void;
  onActiveChange?: (activeId: string | null) => void;
};

export type SectionNavigationController = {
  start: () => void;
  stop: () => void;
  select: (id: string) => void;
};

export function createSectionNavigation(
  options: SectionNavigationOptions,
): SectionNavigationController {
  const headingSelector = options.headingSelector ?? "h2";

  let headings: SectionHeading[] = [];
  let activeId: string | null = null;
  let preferSelectedHash = false;

  let contentRoot: HTMLElement | null = null;
  let contentObserver: MutationObserver | null = null;
  let findObserver: MutationObserver | null = null;
  let refreshFrame: number | null = null;
  let scrollFrame: number | null = null;
  let started = false;

  function emitHeadings(next: SectionHeading[]): void {
    headings = next;
    options.onHeadingsChange?.(next);
  }

  function setActive(next: string | null): void {
    if (next === activeId) return;
    activeId = next;
    options.onActiveChange?.(next);
  }

  function collapseWhitespace(value: string): string {
    return value.replace(/\s+/g, " ").trim();
  }

  function refreshHeadings(): void {
    const root =
      contentRoot ??
      (typeof document !== "undefined"
        ? document.querySelector<HTMLElement>(options.contentSelector)
        : null);
    if (!root) {
      contentRoot = null;
      emitHeadings([]);
      return;
    }
    contentRoot = root;

    const nodes = Array.from(
      root.querySelectorAll<HTMLElement>(headingSelector),
    );
    const used = new Set<string>();
    for (const element of document.querySelectorAll<HTMLElement>("[id]")) {
      if (!nodes.includes(element) && element.id) used.add(element.id);
    }

    const next: SectionHeading[] = [];
    for (const element of nodes) {
      const text = collapseWhitespace(element.textContent ?? "");
      if (!text) continue;
      let id = element.id;
      if (!id) {
        id = uniqueHeadingId(headingSlug(text), used);
        element.id = id;
      } else {
        used.add(id);
      }
      next.push({ id, label: text });
    }

    const changed =
      next.length !== headings.length ||
      next.some((heading, index) => {
        const previous = headings[index];
        return previous?.id !== heading.id || previous.label !== heading.label;
      });
    if (changed) emitHeadings(next);

    if (!headings.some((heading) => heading.id === activeId)) {
      setActive(headings[0]?.id ?? null);
    }
    updateActive();
  }

  function scheduleRefresh(): void {
    if (typeof window === "undefined" || refreshFrame !== null) return;
    refreshFrame = window.requestAnimationFrame(() => {
      refreshFrame = null;
      refreshHeadings();
    });
  }

  function sectionIdFromHash(): string | null {
    if (typeof window === "undefined") return null;
    const raw = window.location.hash.slice(1);
    if (!raw) return null;
    let id = raw;
    try {
      id = decodeURIComponent(raw);
    } catch {
      // Invalid escapes: keep the raw fragment.
    }
    return headings.find((heading) => heading.id === id)?.id ?? null;
  }

  function updateActive(): void {
    if (typeof window === "undefined" || headings.length === 0) return;
    const line = window.scrollY + window.innerHeight * 0.35;
    let current = headings[0]?.id ?? null;
    for (const heading of headings) {
      const element = document.getElementById(heading.id);
      if (!element) continue;
      const top = element.getBoundingClientRect().top + window.scrollY;
      if (top <= line) current = heading.id;
    }
    if (
      window.innerHeight + window.scrollY >=
      document.documentElement.scrollHeight - 2
    ) {
      current = headings[headings.length - 1]?.id ?? current;
      if (preferSelectedHash) {
        const hashId = sectionIdFromHash();
        const element = hashId ? document.getElementById(hashId) : null;
        const bounds = element?.getBoundingClientRect();
        if (
          hashId &&
          bounds &&
          bounds.bottom > 0 &&
          bounds.top < window.innerHeight
        ) {
          current = hashId;
        }
      }
    }
    setActive(current);
  }

  function scheduleUpdate(): void {
    if (typeof window === "undefined" || scrollFrame !== null) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = null;
      updateActive();
    });
  }

  function attachContentObserver(root: HTMLElement): void {
    contentObserver?.disconnect();
    contentObserver = new MutationObserver(scheduleRefresh);
    contentObserver.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  function handleWindowResize(): void {
    scheduleUpdate();
  }

  function handleHashChange(): void {
    preferSelectedHash = sectionIdFromHash() !== null;
    scheduleUpdate();
  }

  function handleUserScrollInput(event: Event): void {
    if (!preferSelectedHash) return;
    if (event.type === "keydown") {
      const key = (event as KeyboardEvent).key;
      if (
        ![
          "ArrowUp",
          "ArrowDown",
          "PageUp",
          "PageDown",
          "Home",
          "End",
          " ",
        ].includes(key)
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      if (key === " " && target?.closest?.("button")) return;
      if (target?.getAttribute("role") === "option") return;
    }
    preferSelectedHash = false;
    scheduleUpdate();
  }

  function start(): void {
    if (
      started ||
      typeof window === "undefined" ||
      typeof document === "undefined"
    )
      return;
    started = true;

    contentRoot = document.querySelector<HTMLElement>(options.contentSelector);
    refreshHeadings();
    preferSelectedHash = sectionIdFromHash() !== null;
    if (contentRoot) {
      attachContentObserver(contentRoot);
    } else {
      findObserver = new MutationObserver(() => {
        const found = document.querySelector<HTMLElement>(
          options.contentSelector,
        );
        if (!found) return;
        findObserver?.disconnect();
        findObserver = null;
        contentRoot = found;
        refreshHeadings();
        attachContentObserver(found);
      });
      findObserver.observe(document.body, { childList: true, subtree: true });
    }

    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", handleWindowResize, { passive: true });
    window.addEventListener("hashchange", handleHashChange);
    window.addEventListener("wheel", handleUserScrollInput, { passive: true });
    window.addEventListener("touchmove", handleUserScrollInput, {
      passive: true,
    });
    window.addEventListener("keydown", handleUserScrollInput);
    scheduleUpdate();
  }

  function stop(): void {
    if (!started) return;
    started = false;
    contentObserver?.disconnect();
    contentObserver = null;
    findObserver?.disconnect();
    findObserver = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", handleWindowResize);
      window.removeEventListener("hashchange", handleHashChange);
      window.removeEventListener("wheel", handleUserScrollInput);
      window.removeEventListener("touchmove", handleUserScrollInput);
      window.removeEventListener("keydown", handleUserScrollInput);
      if (refreshFrame !== null) window.cancelAnimationFrame(refreshFrame);
      if (scrollFrame !== null) window.cancelAnimationFrame(scrollFrame);
    }
    refreshFrame = null;
    scrollFrame = null;
  }

  function select(id: string): void {
    setActive(id);
    preferSelectedHash = true;
  }

  return { start, stop, select };
}
