<script lang="ts">
  import { getContext } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { getProps, localeDir, type Lang } from '../../lib/i18n';
  import { setLangCookie } from '../../lib/lang';
  export let extraClasses: string = "";

  const lang = getContext('lang') as Writable<Lang>;
  let current: Lang = 'en';
  let buttonTitle = getProps('en', 'ui').changeLanguage;
  let listLabel = getProps('en', 'ui').language;

  $: current = $lang;
  $: buttonTitle = getProps($lang, 'ui').changeLanguage;
  $: listLabel = getProps($lang, 'ui').language;

  // Menu order follows this list; add new languages here. Option names stay in
  // each language's own words, while the compact label matches the existing
  // EN/DE convention.
  const LANGS: { code: Lang; label: string; title: string }[] = [
    { code: 'en', label: 'EN', title: 'English' },
    { code: 'de', label: 'DE', title: 'Deutsch' },
    { code: 'fa-AF', label: 'FA', title: 'فارسی' },
  ];

  let open = false;
  let buttonEl: HTMLButtonElement;
  let rootEl: HTMLDivElement;

  function handleWindowClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (!target.closest?.('[data-langtoggle-root]')) open = false;
  }

  function handleWindowPointerDown(e: PointerEvent) {
    if (!open) return;
    const target = e.target instanceof Node ? e.target : null;
    if (!target || !rootEl?.contains(target)) open = false;
  }

  function handleFocusOut(e: FocusEvent) {
    if (!open) return;
    const next = e.relatedTarget as Node | null;
    // Safari does not focus buttons on pointer click: pressing the toggle again
    // or an option blurs to null before click fires. Closing here would remove
    // the option under the pointer. Outside clicks close via handleWindowClick,
    // and real focus moves carry the destination element as relatedTarget.
    if (!next) return;
    if (rootEl?.contains(next)) return;
    open = false;
  }

  function handleWindowBlur() {
    if (open) open = false;
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (!rootEl?.contains(document.activeElement)) return;

    // Only this toggle's own options: the page can carry a second instance (mobile
    // menu), and a document-wide query would mix both lists together.
    const items = rootEl
      ? Array.from(rootEl.querySelectorAll<HTMLButtonElement>(':scope > ul [role="option"]'))
      : [];
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);

    if (e.key === 'Escape') {
      e.preventDefault();
      open = false;
      buttonEl?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const targetIndex = currentIndex < 0 ? 0 : Math.min(currentIndex + 1, items.length - 1);
      if (targetIndex !== currentIndex) items[targetIndex]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const targetIndex = currentIndex < 0 ? items.length - 1 : Math.max(currentIndex - 1, 0);
      if (targetIndex !== currentIndex) items[targetIndex]?.focus();
    }
  }

  function handleButtonClick() {
    open = !open;
    if (open) buttonEl?.focus();
  }

  function selectLanguage(code: Lang) {
    if (code !== current) lang.set(code);
    setLangCookie(code);
    open = false;
    buttonEl?.focus();
  }
</script>

<div class="relative inline-block text-sm " data-langtoggle-root bind:this={rootEl} on:focusout={handleFocusOut}>
  <!-- The compact code is Latin in every locale; keep the control LTR in the site sans face. -->
  <button
    type="button"
    dir="ltr"
    class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-neutral-300 px-2.5 py-1.5
           hover:bg-neutral-50 transition-colors dark:border-neutral-700 dark:hover:bg-neutral-900 nav-hover {extraClasses}"
    aria-haspopup="listbox"
    aria-expanded={open}
    on:click={handleButtonClick}
    title={buttonTitle}
    bind:this={buttonEl}
  >
    <svg
      class="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" />
    </svg>

    <span class="font-sans font-medium" lang="en">{LANGS.find(l => l.code === current)?.label ?? current.toUpperCase()}</span>

    <svg
      class="h-3.5 w-3.5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  </button>

  {#if open}
    <ul
      class="absolute inset-e-0 z-50 mt-1.5 min-w-[6.3rem] rounded-md border border-neutral-200 bg-white
             shadow-md dark:border-neutral-700 dark:bg-black "
      role="listbox"
      aria-label={listLabel}
    >
      {#each LANGS as l}
        <li>
          <!-- Each option keeps its own language direction and face, independent of the page. -->
          <button
            type="button"
            dir={localeDir(l.code)}
            lang={l.code}
            class="flex w-full items-center justify-between px-3 py-2 hover:bg-neutral-50
                   dark:hover:bg-neutral-900 text-start"
            role="option"
            aria-selected={l.code === current}
            on:click={() => selectLanguage(l.code)}
          >
            <span class="font-medium {l.code === 'fa-AF' ? 'lang-name-fa' : 'font-sans'}">{l.title}</span>
            {#if l.code === current}
              <svg
                class="h-4 w-4 opacity-80"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M20 6L9 17l-5-5" />
              </svg>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<svelte:window 
  on:pointerdown={handleWindowPointerDown}
  on:click={handleWindowClick} 
  on:keydown={handleKeyDown} 
  on:blur={handleWindowBlur}
/>

<style>
  /* Production lowers :dir(rtl) to :lang(), so each option sets its own face
     instead of inheriting whatever the page language applies. */
  .lang-name-fa {
    font-family: "Vazirmatn", system-ui, sans-serif;
  }
</style>
