<script lang="ts">
  import { onMount } from 'svelte';
  import { getProps } from '../../lib/i18n';
  import {
    createSectionNavigation,
    type SectionHeading,
  } from '../../lib/section-navigation';
  import { getLanguageStore } from '../../lib/i18n/lang-context';

  export let contentSelector: string;
  export let headingSelector = 'h2';
  export let minSections = 4;

  const lang = getLanguageStore();
  let label = getProps('en', 'sectionNav').label;
  $: label = getProps($lang, 'sectionNav').label;

  let headings: SectionHeading[] = [];
  let activeId: string | null = null;
  let show = false;
  $: show = headings.length >= minSections;

  let mobileOpen = false;
  let mobileRoot: HTMLDivElement | undefined;
  let mobileButton: HTMLButtonElement | undefined;
  let openedByHover = false;
  let hoverCloseTimer: number | undefined;
  // Let the pointer cross the gap between the button and its panel.
  const HOVER_CLOSE_DELAY_MS = 200;

  let navigation: ReturnType<typeof createSectionNavigation> | null = null;

  function clearHoverClose(): void {
    if (hoverCloseTimer !== undefined) {
      window.clearTimeout(hoverCloseTimer);
      hoverCloseTimer = undefined;
    }
  }

  function closeMobile(): void {
    clearHoverClose();
    mobileOpen = false;
    openedByHover = false;
  }

  function handleMobilePointerEnter(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    clearHoverClose();
    if (!mobileOpen) {
      mobileOpen = true;
      openedByHover = true;
    }
  }

  function handleMobilePointerLeave(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || !mobileOpen || !openedByHover) return;
    clearHoverClose();
    hoverCloseTimer = window.setTimeout(() => {
      hoverCloseTimer = undefined;
      if (!openedByHover) return;
      if (mobileRoot?.contains(document.activeElement)) {
        return;
      }
      mobileOpen = false;
      openedByHover = false;
    }, HOVER_CLOSE_DELAY_MS);
  }

  function handleToggleClick(): void {
    clearHoverClose();
    if (mobileOpen && openedByHover) {
      // A click after hover-open pins the panel instead of closing it.
      openedByHover = false;
      return;
    }
    mobileOpen = !mobileOpen;
    openedByHover = false;
  }

  function handleWindowClick(event: MouseEvent): void {
    if (!mobileOpen) return;
    const target = event.target as Node | null;
    if (mobileRoot && target && mobileRoot.contains(target)) return;
    closeMobile();
  }

  function handleWindowPointerDown(event: PointerEvent): void {
    if (!mobileOpen) return;
    const target = event.target instanceof Node ? event.target : null;
    if (!target || !mobileRoot?.contains(target)) closeMobile();
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !mobileOpen) return;
    event.preventDefault();
    closeMobile();
    mobileButton?.focus();
  }

  function handleJump(id: string): void {
    navigation?.select(id);
    closeMobile();
    // Native anchor navigation owns the fragment, scroll and focus; the html
    // class chooses smooth scrolling only when motion is allowed.
  }

  onMount(() => {
    navigation = createSectionNavigation({
      contentSelector,
      headingSelector,
      onHeadingsChange: (next) => {
        headings = next;
      },
      onActiveChange: (next) => {
        activeId = next;
      },
    });
    navigation.start();
    return () => {
      clearHoverClose();
      navigation?.stop();
      navigation = null;
    };
  });
</script>
{#if show}
  <nav
    class="section-nav section-nav-desktop group/nav fixed top-1/2 inset-e-4 z-30 hidden -translate-y-1/2 lg:block lg:hover-none:hidden xl:hover-none:block"
    aria-label={label}
  >
    <ul class="m-0 flex list-none flex-col items-end gap-1 p-0">
      {#each headings as heading (heading.id)}
        <li>
          <a
            href={`#${heading.id}`}
            class="section-nav-link group/link flex min-h-[0.9rem] items-center justify-end no-underline"
            class:is-active={activeId === heading.id}
            aria-current={activeId === heading.id ? 'location' : undefined}
            on:click={() => handleJump(heading.id)}
          >
            <span
              class="section-nav-label me-0 max-w-0 truncate rounded-[0.25rem] px-0 py-0.5 text-xs leading-tight opacity-0 backdrop-blur-[6px] text-shadow-[0_0_1px_rgba(255,255,255,0.95),0_0_3px_rgba(255,255,255,0.7)] dark:text-shadow-[0_0_1px_rgba(24,24,27,0.95),0_0_3px_rgba(24,24,27,0.7)] [transition:max-width_180ms_ease,margin-inline-end_180ms_ease,padding_180ms_ease,opacity_140ms_ease] group-hover/nav:me-2 group-hover/nav:max-w-[15rem] group-hover/nav:px-[0.4rem] group-hover/nav:opacity-100 group-focus-within/nav:me-2 group-focus-within/nav:max-w-[15rem] group-focus-within/nav:px-[0.4rem] group-focus-within/nav:opacity-100 motion-reduce:transition-none xl:hover-none:me-2 xl:hover-none:max-w-[12rem] xl:hover-none:px-[0.4rem] xl:hover-none:opacity-100 {activeId === heading.id ? 'font-semibold text-zinc-900 dark:text-white' : 'text-zinc-600 dark:text-zinc-300'}"
            >
              {heading.label}
            </span>
            <span
              class="section-nav-marker block shrink-0 rounded-full [transition:width_160ms_ease,height_160ms_ease,background-color_160ms_ease] motion-reduce:transition-none {activeId === heading.id ? 'h-0.5 w-6 bg-zinc-900 dark:bg-white' : 'h-px w-3 bg-zinc-700/30 group-hover/link:w-5 group-hover/link:bg-zinc-700/65 group-focus-visible/link:w-5 group-focus-visible/link:bg-zinc-700/65 dark:bg-white/30 dark:group-hover/link:bg-white/65 dark:group-focus-visible/link:bg-white/65'}"
              aria-hidden="true"
            ></span>
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <div
    class="section-nav section-nav-mobile fixed bottom-5 inset-s-4 z-45 lg:hidden lg:hover-none:block xl:hover-none:hidden"
    bind:this={mobileRoot}
  >
    <button
      type="button"
      class="section-nav-toggle rounded-full border border-zinc-700/20 bg-white/90 px-[0.7rem] py-[0.35rem] text-xs font-semibold leading-[1.2] text-zinc-700 shadow-[0_1px_4px_rgba(15,23,42,0.08)] backdrop-blur-[8px] aria-expanded:border-zinc-700/35 aria-expanded:text-zinc-900 dark:border-white/20 dark:bg-zinc-900/90 dark:text-zinc-200 dark:shadow-[0_1px_4px_rgba(0,0,0,0.25)] dark:aria-expanded:border-white/35 dark:aria-expanded:text-white"
      aria-expanded={mobileOpen}
      aria-controls={mobileOpen ? 'section-nav-mobile-panel' : undefined}
      bind:this={mobileButton}
      on:pointerenter={handleMobilePointerEnter}
      on:pointerleave={handleMobilePointerLeave}
      on:click={handleToggleClick}
    >
      {label}
    </button>
    {#if mobileOpen}
      <nav
        id="section-nav-mobile-panel"
        class="section-nav-panel absolute bottom-[calc(100%+0.5rem)] inset-s-0 max-h-[min(65vh,24rem)] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto rounded-[0.6rem] border border-zinc-700/18 bg-white/96 p-[0.35rem] shadow-[0_10px_28px_rgba(15,23,42,0.14)] backdrop-blur-[12px] dark:border-white/18 dark:bg-zinc-900/96 dark:shadow-[0_10px_28px_rgba(0,0,0,0.35)]"
        aria-label={label}
        on:pointerenter={handleMobilePointerEnter}
        on:pointerleave={handleMobilePointerLeave}
      >
        <ul class="m-0 flex list-none flex-col gap-0.5 p-0">
          {#each headings as heading (heading.id)}
            <li>
              <a
                href={`#${heading.id}`}
                class="block rounded-[0.35rem] px-[0.55rem] py-[0.4rem] text-[0.8125rem] leading-[1.35] text-zinc-600 no-underline hover:bg-zinc-900/6 hover:text-zinc-900 focus-visible:bg-zinc-900/6 focus-visible:text-zinc-900 aria-[current=location]:bg-zinc-900/7 aria-[current=location]:font-semibold aria-[current=location]:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white dark:focus-visible:bg-white/10 dark:focus-visible:text-white dark:aria-[current=location]:bg-white/12 dark:aria-[current=location]:text-white"
                aria-current={activeId === heading.id ? 'location' : undefined}
                on:click={() => handleJump(heading.id)}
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

<svelte:window on:pointerdown={handleWindowPointerDown} on:click={handleWindowClick} on:keydown={handleWindowKeydown} />
