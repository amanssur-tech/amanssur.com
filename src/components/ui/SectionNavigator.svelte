<script lang="ts">
  import { getContext, onMount } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { getProps, type Lang } from '../../lib/i18n';
  import { headingSlug, uniqueHeadingId } from '../../lib/heading-id';

  export let contentSelector: string;
  export let headingSelector = 'h2';
  export let minSections = 4;

  type Heading = { id: string; label: string };

  const lang = getContext('lang') as Writable<Lang>;
  let label = getProps('en', 'sectionNav').label;
  $: label = getProps($lang, 'sectionNav').label;

  let headings: Heading[] = [];
  let activeId: string | null = null;
  let show = false;
  let preferSelectedHash = false;
  $: show = headings.length >= minSections;

  let mobileOpen = false;
  let mobileRoot: HTMLDivElement | undefined;
  let mobileButton: HTMLButtonElement | undefined;

  let contentRoot: HTMLElement | null = null;
  let contentObserver: MutationObserver | null = null;
  let findObserver: MutationObserver | null = null;
  let refreshFrame: number | null = null;
  let scrollFrame: number | null = null;

  function collapseWhitespace(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
  }

  function refreshHeadings(): void {
    const root =
      contentRoot ??
      (typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>(contentSelector)
        : null);
    if (!root) {
      contentRoot = null;
      headings = [];
      return;
    }
    contentRoot = root;

    const nodes = Array.from(root.querySelectorAll<HTMLElement>(headingSelector));
    const used = new Set<string>();
    for (const element of document.querySelectorAll<HTMLElement>('[id]')) {
      if (!nodes.includes(element) && element.id) used.add(element.id);
    }

    const next: Heading[] = [];
    for (const element of nodes) {
      const text = collapseWhitespace(element.textContent ?? '');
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

    if (
      next.length !== headings.length ||
      next.some((heading, index) => {
        const previous = headings[index];
        return previous?.id !== heading.id || previous.label !== heading.label;
      })
    ) {
      headings = next;
    }
    if (!headings.some((heading) => heading.id === activeId)) {
      activeId = headings[0]?.id ?? null;
    }
    updateActive();
  }

  function scheduleRefresh(): void {
    if (typeof window === 'undefined' || refreshFrame !== null) return;
    refreshFrame = window.requestAnimationFrame(() => {
      refreshFrame = null;
      refreshHeadings();
    });
  }

  function sectionIdFromHash(): string | null {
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
    if (typeof window === 'undefined' || headings.length === 0) return;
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
        if (hashId && bounds && bounds.bottom > 0 && bounds.top < window.innerHeight) {
          current = hashId;
        }
      }
    }
    if (current !== activeId) activeId = current;
  }

  function scheduleUpdate(): void {
    if (typeof window === 'undefined' || scrollFrame !== null) return;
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

  function handleWindowClick(event: MouseEvent): void {
    if (!mobileOpen) return;
    const target = event.target as Node | null;
    if (mobileRoot && target && mobileRoot.contains(target)) return;
    mobileOpen = false;
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !mobileOpen) return;
    event.preventDefault();
    mobileOpen = false;
    mobileButton?.focus();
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
    if (event.type === 'keydown') {
      const key = (event as KeyboardEvent).key;
      if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(key)) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      ) {
        return;
      }
      if (key === ' ' && target?.closest?.('button')) return;
      if (target?.getAttribute('role') === 'option') return;
    }
    preferSelectedHash = false;
    scheduleUpdate();
  }

  function handleJump(event: MouseEvent, id: string): void {
    activeId = id;
    preferSelectedHash = true;
    mobileOpen = false;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    event.preventDefault();
    const target = document.getElementById(id);
    if (!target) return;
    history.pushState(null, '', `#${id}`);
    const root = document.documentElement;
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    target.scrollIntoView({ block: 'start' });
    root.style.scrollBehavior = previous;
  }

  onMount(() => {
    contentRoot = document.querySelector<HTMLElement>(contentSelector);
    refreshHeadings();
    preferSelectedHash = sectionIdFromHash() !== null;
    if (contentRoot) {
      attachContentObserver(contentRoot);
    } else {
      findObserver = new MutationObserver(() => {
        const found = document.querySelector<HTMLElement>(contentSelector);
        if (!found) return;
        findObserver?.disconnect();
        findObserver = null;
        contentRoot = found;
        refreshHeadings();
        attachContentObserver(found);
      });
      findObserver.observe(document.body, { childList: true, subtree: true });
    }

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', handleWindowResize, { passive: true });
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('wheel', handleUserScrollInput, { passive: true });
    window.addEventListener('touchmove', handleUserScrollInput, { passive: true });
    window.addEventListener('keydown', handleUserScrollInput);
    scheduleUpdate();

    return () => {
      contentObserver?.disconnect();
      findObserver?.disconnect();
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('wheel', handleUserScrollInput);
      window.removeEventListener('touchmove', handleUserScrollInput);
      window.removeEventListener('keydown', handleUserScrollInput);
      if (refreshFrame !== null) window.cancelAnimationFrame(refreshFrame);
      if (scrollFrame !== null) window.cancelAnimationFrame(scrollFrame);
    };
  });
</script>

{#if show}
  <nav class="section-nav section-nav-desktop" aria-label={label}>
    <ul>
      {#each headings as heading (heading.id)}
        <li>
          <a
            href={`#${heading.id}`}
            class="section-nav-link"
            class:is-active={activeId === heading.id}
            aria-current={activeId === heading.id ? 'location' : undefined}
            on:click={(event) => handleJump(event, heading.id)}
          >
            <span class="section-nav-label">{heading.label}</span>
            <span class="section-nav-marker" aria-hidden="true"></span>
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="section-nav section-nav-mobile" bind:this={mobileRoot}>
    <button
      type="button"
      class="section-nav-toggle"
      aria-expanded={mobileOpen}
      aria-controls={mobileOpen ? 'section-nav-mobile-panel' : undefined}
      bind:this={mobileButton}
      on:click={() => (mobileOpen = !mobileOpen)}
    >
      {label}
    </button>
    {#if mobileOpen}
      <nav id="section-nav-mobile-panel" class="section-nav-panel" aria-label={label}>
        <ul>
          {#each headings as heading (heading.id)}
            <li>
              <a
                href={`#${heading.id}`}
                aria-current={activeId === heading.id ? 'location' : undefined}
                on:click={(event) => handleJump(event, heading.id)}
              >
                {heading.label}
              </a>
            </li>
          {/each}
        </ul>
      </nav>
    {/if}
  </div>
{/if}

<svelte:window on:click={handleWindowClick} on:keydown={handleWindowKeydown} />

<style>
  .section-nav-desktop {
    display: none;
  }

  .section-nav-mobile {
    position: fixed;
    bottom: 1.25rem;
    inset-inline-start: 1rem;
    z-index: 45;
  }

  .section-nav-toggle {
    border: 1px solid rgba(63, 63, 70, 0.2);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.9);
    padding: 0.35rem 0.7rem;
    color: rgb(63, 63, 70);
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.2;
    box-shadow: 0 1px 4px rgba(15, 23, 42, 0.08);
    backdrop-filter: blur(8px);
  }

  .section-nav-toggle[aria-expanded='true'] {
    color: rgb(24, 24, 27);
    border-color: rgba(63, 63, 70, 0.35);
  }

  .section-nav-panel {
    position: absolute;
    bottom: calc(100% + 0.5rem);
    inset-inline-start: 0;
    width: min(18rem, calc(100vw - 2rem));
    max-height: min(65vh, 24rem);
    overflow-y: auto;
    border: 1px solid rgba(63, 63, 70, 0.18);
    border-radius: 0.6rem;
    background: rgba(255, 255, 255, 0.96);
    padding: 0.35rem;
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14);
    backdrop-filter: blur(12px);
  }

  .section-nav-panel ul {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .section-nav-panel a {
    display: block;
    border-radius: 0.35rem;
    padding: 0.4rem 0.55rem;
    color: rgb(82, 82, 91);
    font-size: 0.8125rem;
    line-height: 1.35;
    text-decoration: none;
  }

  .section-nav-panel a:hover,
  .section-nav-panel a:focus-visible {
    background: rgba(24, 24, 27, 0.06);
    color: rgb(24, 24, 27);
  }

  .section-nav-panel a[aria-current='location'] {
    background: rgba(24, 24, 27, 0.07);
    color: rgb(24, 24, 27);
    font-weight: 600;
  }

  @media (min-width: 80rem) {
    .section-nav-mobile {
      display: none;
    }

    .section-nav-desktop {
      position: fixed;
      top: 50%;
      inset-inline-end: 1rem;
      z-index: 30;
      display: block;
      transform: translateY(-50%);
    }

    .section-nav-desktop ul {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 0.25rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .section-nav-link {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      min-height: 0.9rem;
      text-decoration: none;
    }

    .section-nav-label {
      max-width: 0;
      margin-inline-end: 0;
      padding-block: 0.125rem;
      padding-inline: 0;
      overflow: hidden;
      border-radius: 0.25rem;
      color: rgb(82, 82, 91);
      font-size: 0.75rem;
      line-height: 1.25;
      opacity: 0;
      text-overflow: ellipsis;
      white-space: nowrap;
      transition: max-width 180ms ease, margin-inline-end 180ms ease, padding 180ms ease, opacity 140ms ease;
    }

    .section-nav-desktop:hover .section-nav-label,
    .section-nav-desktop:focus-within .section-nav-label {
      max-width: 15rem;
      margin-inline-end: 0.5rem;
      padding-inline: 0.4rem;
      opacity: 1;
    }

    .section-nav-link.is-active .section-nav-label {
      color: rgb(24, 24, 27);
      font-weight: 600;
    }

    .section-nav-marker {
      display: block;
      flex: 0 0 auto;
      width: 0.75rem;
      height: 1px;
      border-radius: 999px;
      background-color: rgba(63, 63, 70, 0.3);
      transition: width 160ms ease, height 160ms ease, background-color 160ms ease;
    }

    .section-nav-link:hover .section-nav-marker,
    .section-nav-link:focus-visible .section-nav-marker {
      width: 1.25rem;
      background-color: rgba(63, 63, 70, 0.65);
    }

    .section-nav-link.is-active .section-nav-marker {
      width: 1.5rem;
      height: 2px;
      background-color: rgb(24, 24, 27);
    }
  }

  @media (min-width: 80rem) and (hover: none) {
    .section-nav-label {
      max-width: 12rem;
      margin-inline-end: 0.5rem;
      padding-inline: 0.4rem;
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .section-nav-toggle,
    .section-nav-panel,
    .section-nav-label,
    .section-nav-marker {
      transition: none;
    }
  }

  @media (prefers-color-scheme: dark) {
    .section-nav-toggle {
      border-color: rgba(255, 255, 255, 0.2);
      background: rgba(24, 24, 27, 0.9);
      color: rgb(228, 228, 231);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
    }

    .section-nav-toggle[aria-expanded='true'] {
      color: rgb(255, 255, 255);
      border-color: rgba(255, 255, 255, 0.35);
    }

    .section-nav-panel {
      border-color: rgba(255, 255, 255, 0.18);
      background: rgba(24, 24, 27, 0.96);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
    }

    .section-nav-panel a {
      color: rgb(212, 212, 216);
    }

    .section-nav-panel a:hover,
    .section-nav-panel a:focus-visible {
      background: rgba(255, 255, 255, 0.1);
      color: rgb(255, 255, 255);
    }

    .section-nav-panel a[aria-current='location'] {
      background: rgba(255, 255, 255, 0.12);
      color: rgb(255, 255, 255);
    }

    .section-nav-label {
      color: rgb(212, 212, 216);
    }

    .section-nav-link.is-active .section-nav-label {
      color: rgb(255, 255, 255);
    }

    .section-nav-marker {
      background-color: rgba(255, 255, 255, 0.3);
    }

    .section-nav-link:hover .section-nav-marker,
    .section-nav-link:focus-visible .section-nav-marker {
      background-color: rgba(255, 255, 255, 0.65);
    }

    .section-nav-link.is-active .section-nav-marker {
      background-color: rgb(255, 255, 255);
    }
  }
</style>
