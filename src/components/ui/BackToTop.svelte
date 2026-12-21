<script lang="ts">
  import { onMount } from 'svelte';
  import { fly } from 'svelte/transition';
  import { getContext } from 'svelte';
  import { getProps, type Lang } from '../../lib/i18n';
  import type { Writable } from 'svelte/store';
  const lang = getContext('lang') as Writable<Lang>;
  let bttID = getProps('en', 'ui').backToTop;
  $: bttID = getProps($lang, 'ui').backToTop;

  let visible = false;
  let ticking = false;

  const THRESHOLD = 300;

  function handleScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY || document.documentElement.scrollTop;
      visible = y > THRESHOLD;
      ticking = false;
    });
  }

  function toTop() {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }

  onMount(() => {
    // Passive so scroll work stays off the main thread.
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  });
</script>

{#if visible}
  <!-- The accessible name lives in a real span instead of aria-label/title:
       blocker filter lists hide generic "Back to top" buttons by matching those
       attributes. -->
  <button type="button" on:click={toTop} transition:fly={{ y: 10, duration: 200, opacity: 0 }}
  class="fixed bottom-7 [inset-inline-end:1.75rem] z-50 h-9 w-9 dark:h-8 dark:w-8 flex items-center justify-center rounded-full
         bg-black text-white hover:bg-black/80 active:bg-black/70 dark:bg-gray-700 dark:hover:bg-gray-600 dark:active:bg-gray-700/80
         transition-transform duration-200 hover:scale-110 active:scale-95 "
  >
  <span class="sr-only">{bttID}</span>
  <svg
  xmlns="http://www.w3.org/2000/svg"
  viewBox="0 0 24 24"
  fill="none"
  class="h-7 w-7"
  aria-hidden="true"
  focusable="false"
>
  <path
    d="M6 15l6-6 6 6"
    stroke="currentColor"
    stroke-width="3"
    stroke-linecap="butt"
    stroke-linejoin="miter"
    vector-effect="non-scaling-stroke"
  />
</svg>
</button>
{/if}
