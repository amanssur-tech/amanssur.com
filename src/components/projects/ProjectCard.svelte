<script lang="ts">
  import { getContext } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { SIZES, srcsetFor } from '../../lib/responsive';
  import { getProps, type Lang } from '../../lib/i18n';

  export let slug: string;
  export let title: string;
  export let description: string;
  export let heroImage: string;
  export let tech: string[] = [];

  const lang = getContext('lang') as Writable<Lang>;
  let ui = getProps('en', 'ui');
  $: ui = getProps($lang, 'ui');

  const fallbackImage = '/images/og-banner.jpg';
  const imageSrc = heroImage?.length ? heroImage : fallbackImage;

  // WebP with a JPEG fallback for older browsers and link previews.
  const buildImageSet = (src: string) => {
    const match = src.match(/\.(avif|webp|jpe?g)$/i);
    if (!match) {
      return { webp: src, jpg: src };
    }
    const base = src.slice(0, -match[0].length);
    return {
      webp: `${base}.webp`,
      jpg: `${base}.jpg`,
    };
  };

  const light = buildImageSet(imageSrc);
</script>

<a
  href={`/projects/${slug}`}
  class="group block rounded-3xl border border-black/10 bg-white/90 p-4 text-start shadow-lg shadow-black/5 transition hover:-translate-y-1 hover:shadow-xl dark:border-white/10 dark:bg-zinc-900/70 dark:shadow-black/60"
  aria-label={`${ui.viewProject} ${title}`}
>
  <div class="relative overflow-hidden rounded-2xl bg-linear-to-br from-slate-100 to-white dark:from-zinc-800 dark:to-zinc-900">
    <picture>
      <source
        srcset={srcsetFor(light.webp) ?? light.webp}
        sizes={SIZES.cardOverview}
        type="image/webp"
      />
      <img
        src={light.jpg}
        alt={`${title} ${ui.imagePreview}`}
        loading="lazy"
        decoding="async"
        sizes={SIZES.cardOverview}
        class="aspect-video w-full object-cover transition duration-700 group-hover:scale-[1.02]"
      />
    </picture>
    <div class="pointer-events-none absolute inset-0 bg-linear-to-tr from-black/0 via-black/0 to-black/10 opacity-0 transition group-hover:opacity-100 dark:from-black/0 dark:via-black/20 dark:to-black/40"></div>
  </div>

  <div class="mt-5 space-y-3">
    <h3 class="text-xl font-semibold text-gray-900 dark:text-white">{title}</h3>
    <p class="text-base text-gray-600 line-clamp-3 dark:text-gray-300">{description}</p>

    {#if tech.length}
      <div class="mt-4 flex flex-wrap gap-2">
        {#each tech.slice(0, 5) as item}
          <span class="rounded-full border border-black/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-gray-700 dark:border-white/20 dark:text-gray-200">
            {item}
          </span>
        {/each}
      </div>
    {/if}
  </div>
</a>
