<script lang="ts">
  import { getContext, onMount, onDestroy } from 'svelte';
  import { getProps, type Lang } from '../../lib/i18n';
  import type { Writable } from 'svelte/store';
  import LanguageToggle from '../ui/LanguageToggle.svelte';

  const lang = getContext('lang') as Writable<Lang>;

  let sitename = '';
  let links: { name: string; href: string }[] = [];
  let homeLabel = getProps('en', 'ui').home;
  let menuToggleLabel = getProps('en', 'ui').toggleMenu;

  $: {
    const nav = getProps($lang, 'navlinks');
    const ui = getProps($lang, 'ui');
    sitename = nav.sitename;
    links = [nav.about, nav.projects, nav.articles, nav.cv, nav.contact];
    homeLabel = ui.home;
    menuToggleLabel = ui.toggleMenu;
  }

  let menuOpen = false;
  let menuButton: HTMLButtonElement | undefined;
  let mobileMenu: HTMLUListElement | undefined;
  let desktopQuery: MediaQueryList | null = null;

  // A tap outside must dismiss without activating the page underneath. Keep
  // the click guard only long enough for the browser's synthesized click.
  const OUTSIDE_TAP_GUARD_MS = 700;
  let suppressOutsideClick = false;
  let suppressClickTimer: number | undefined;

  function isInsideMenu(target: EventTarget | null): boolean {
    return (
      target instanceof Node &&
      Boolean(mobileMenu?.contains(target) || menuButton?.contains(target))
    );
  }

  function clearOutsideClickGuard(): void {
    suppressOutsideClick = false;
    if (suppressClickTimer !== undefined) {
      window.clearTimeout(suppressClickTimer);
      suppressClickTimer = undefined;
    }
  }

  function toggleMenu() {
    menuOpen = !menuOpen;
  }

  function handleWindowPointerDown(event: PointerEvent): void {
    if (event.isPrimary === false) return;
    // A new gesture invalidates any left-over click guard from a previous tap.
    clearOutsideClickGuard();
    if (!menuOpen || isInsideMenu(event.target)) return;
    event.preventDefault();
    // Mobile browsers may not synthesize click for taps on non-interactive
    // page content; pointerdown is the reliable outside-tap signal.
    menuOpen = false;
    suppressOutsideClick = true;
    suppressClickTimer = window.setTimeout(clearOutsideClickGuard, OUTSIDE_TAP_GUARD_MS);
  }

  function handleWindowClick(event: MouseEvent): void {
    if (suppressOutsideClick) {
      clearOutsideClickGuard();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!menuOpen) return;
    if (isInsideMenu(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    menuOpen = false;
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    clearOutsideClickGuard();
    if (event.key !== 'Escape' || !menuOpen || event.defaultPrevented) return;
    // An open language listbox inside the menu handles Escape first.
    const picker = mobileMenu?.querySelector('[data-langtoggle-root]');
    if (picker?.querySelector('[role="listbox"]') && picker.contains(document.activeElement)) return;
    event.preventDefault();
    menuOpen = false;
    menuButton?.focus();
  }

  function handleDesktopChange(event: MediaQueryListEvent): void {
    if (event.matches) menuOpen = false;
  }

  /* Which nav item is "you are here". Four routes answer from the URL; the home
     page has no item for the hero, so it answers from what is under the middle
     of the viewport instead — nothing at the top, About once that section fills
     the screen, Contact at the bottom. */
  let active: string | null = null;

  function keyFor(href: string): string {
    return href.startsWith('/#') ? href.slice(2) : (href.replace(/^\//, '').split('/')[0] ?? '');
  }

  function keyFromPath(): string | null {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/projects') return 'projects';
    if (path === '/articles') return 'articles';
    if (path === '/cv') return 'cv';
    return null;
  }

  let spyTargets: { key: string; el: HTMLElement }[] = [];

  function update() {
    const fromPath = keyFromPath();
    if (fromPath || !spyTargets.length) {
      if (active !== fromPath) active = fromPath;
      return;
    }
    const line = window.scrollY + window.innerHeight * 0.35;
    let next: string | null = null;
    for (const t of spyTargets) {
      if (t.el.getBoundingClientRect().top + window.scrollY <= line) next = t.key;
    }
    if (active !== next) active = next;
  }

  onMount(() => {
    spyTargets = ['about', 'contact']
      .map((key) => ({ key, el: document.getElementById(key) }))
      .filter((t): t is { key: string; el: HTMLElement } => t.el !== null);
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('pointerdown', handleWindowPointerDown, true);
    window.addEventListener('click', handleWindowClick, true);
    window.addEventListener('keydown', handleWindowKeydown);
    desktopQuery = window.matchMedia('(min-width: 48rem)');
    desktopQuery.addEventListener('change', handleDesktopChange);
  });

  onDestroy(() => {
    if (typeof window === 'undefined') return;
    clearOutsideClickGuard();
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    window.removeEventListener('pointerdown', handleWindowPointerDown, true);
    window.removeEventListener('click', handleWindowClick, true);
    window.removeEventListener('keydown', handleWindowKeydown);
    desktopQuery?.removeEventListener('change', handleDesktopChange);
    desktopQuery = null;
  });
</script>

<!-- A floating card instead of a full-width strip: still sticky, but inset from
     the top and set to the content column's width, so whatever scrolls past
     stays visible on either side of it.

     The surface is frosted glass rather than a background sampled per section.
     Sampling meant the bar had to know which colour sat behind it, page by page;
     that only ever worked on the home page, where three fixed bands made the
     colours predictable. -->
<nav
  class="sticky top-3 z-50 mx-auto w-[calc(100%-2rem)] max-w-[74rem]"
>
  <!-- The frosted surface lives on this inner card, not on <nav>. A backdrop
       filter on <nav> would become the backdrop root for the dropdown, and the
       dropdown would then have nothing of the page to blur. -->
  <div
    class="rounded-xl border border-gray-200/70
           bg-white/72 shadow-[0_1.5px_5px_-1.5px_rgba(15,23,42,0.055),0_6px_24px_-5px_rgba(15,23,42,0.09)] backdrop-blur-md backdrop-saturate-150
           dark:border-zinc-700/50 dark:bg-zinc-900/72 dark:shadow-[0_8px_15px_-7px_rgba(255,255,255,0.08),0_5px_20px_-5px_rgba(0,0,0,0.25)]"
  >
  <div class="mx-auto flex items-center justify-between px-4 sm:px-6 py-2.5">
    <a
      href="/"
      class="flex items-center gap-3 font-medium text-lg md:text-xl nav-hover"
      rel="home"
      aria-label="{sitename} — {homeLabel}"
    >
    <picture class="shrink-0">
      <source srcset="/favicons/AM-Logo-white.svg" media="(prefers-color-scheme: dark)" />
        <img
          src="/favicons/AM-Logo.svg"
          alt=""
          class="h-8 w-8 md:h-9 md:w-9 nav-hover"
        />
    </picture>
      <span class="hidden sm:inline">{sitename}</span>
    </a>
    <ul class="hidden md:flex items-center gap-4 lg:gap-6 text-base font-medium">
      {#each links as link}
        <li>
          <a
            href={link.href}
            class="relative transition-colors nav-hover"
            class:font-semibold={active === keyFor(link.href)}
            aria-current={active === keyFor(link.href) ? 'page' : undefined}
          >
            <!-- Always in the DOM and faded by opacity, so the fill eases in and out
                 instead of popping. Left at 0 it costs nothing visually. -->
            <span
              class="pointer-events-none absolute -inset-x-2.5 -inset-y-1.5 rounded-[9px]
                     bg-gray-900/5 transition-opacity duration-200 ease-in-out
                     dark:bg-white/7"
              style:opacity={active === keyFor(link.href) ? '1' : '0'}
              aria-hidden="true"
            ></span>
            <span class="relative">{link.name}</span>
          </a>
        </li>
      {/each}
      <li><LanguageToggle /></li>
    </ul>
    <button
      type="button"
      class="md:hidden flex size-11 items-center justify-center rounded-lg
         focus-visible:outline-2
         focus-visible:outline-offset-2"
      on:click={toggleMenu}
      aria-label={menuToggleLabel}
      aria-expanded={menuOpen}
      aria-controls={menuOpen ? 'mobile-nav-menu' : undefined}
      bind:this={menuButton}
    >
    {#if menuOpen}
      <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="size-6 nav-hover">
  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
</svg>
    {:else}
      <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="size-6 nav-hover">
  <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25H12" />
</svg>

    {/if}
    </button>
  </div>
  </div>

    {#if menuOpen}
      <!-- Frosted like the pill. It is a sibling of the card, not a child, so
           this backdrop-filter actually samples the page behind it. -->
      <ul
        id="mobile-nav-menu"
        bind:this={mobileMenu}
        class="absolute inset-s-0 top-[calc(100%+0.5rem)] w-full rounded-xl border border-gray-200/70 bg-white/72 p-2
               backdrop-blur-md backdrop-saturate-150
               shadow-[0_1.5px_5px_-1.5px_rgba(15,23,42,0.055),0_6px_24px_-5px_rgba(15,23,42,0.09)]
               dark:shadow-[0_8px_15px_-7px_rgba(255,255,255,0.08),0_5px_20px_-5px_rgba(0,0,0,0.25)]
              dark:border-zinc-700/50 dark:bg-zinc-900/72 md:hidden"
      >
        {#each links as link}
          {@const isActive = active === keyFor(link.href)}
          <li>
            <a
              href={link.href}
              class="relative block rounded-xl px-2 sm:px-4 py-2.5 text-base transition-colors nav-hover
                     {isActive ? 'font-semibold' : 'font-medium'}"
              aria-current={isActive ? 'page' : undefined}
              on:click={() => (menuOpen = false)}
            >
              <span
                class="pointer-events-none absolute inset-0 rounded-xl bg-gray-900/5
                       transition-opacity duration-200 ease-in-out dark:bg-white/7"
                style:opacity={isActive ? '1' : '0'}
                aria-hidden="true"
              ></span>
              <span class="relative">{link.name}</span>
            </a>
          </li>
        {/each}
        <li class="mt-1 border-t border-gray-200/70 px-2 sm:px-4 pt-2 dark:border-zinc-700/50">
          <LanguageToggle extraClasses="text-base" />
        </li>
      </ul>
    {/if}
</nav>
