<script lang="ts">
  import { onMount } from 'svelte';
  import { getProps } from '../../lib/i18n';
  import {
    createSectionNavigation,
    type SectionHeading,
  } from '../../lib/section-navigation';
  import { getLanguageStore } from '../../lib/lang-context';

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

  let navigation: ReturnType<typeof createSectionNavigation> | null = null;

  function handleWindowClick(event: MouseEvent): void {
    if (!mobileOpen) return;
    const target = event.target as Node | null;
    if (mobileRoot && target && mobileRoot.contains(target)) return;
    mobileOpen = false;
  }

  function handleWindowPointerDown(event: PointerEvent): void {
    if (!mobileOpen) return;
    const target = event.target instanceof Node ? event.target : null;
    if (!target || !mobileRoot?.contains(target)) mobileOpen = false;
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !mobileOpen) return;
    event.preventDefault();
    mobileOpen = false;
    mobileButton?.focus();
  }

  function handleJump(id: string): void {
    navigation?.select(id);
    mobileOpen = false;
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
      navigation?.stop();
      navigation = null;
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
            on:click={() => handleJump(heading.id)}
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
