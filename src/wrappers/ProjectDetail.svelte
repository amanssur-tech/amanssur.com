<script lang="ts">
  import { getContext } from 'svelte';
  import { renderProse } from '../lib/markdown';
  import type { CollectionEntry } from 'astro:content';
  import { getProps, type Lang } from '../lib/i18n';
  import type { Writable } from 'svelte/store';
  import { getProjectMeta } from '../content/projects';
  import { SIZES, dimensionsFor, srcsetFor } from '../lib/responsive';

  type EntryWithDe = CollectionEntry<'projects'> & { bodyDe?: string };
  export let projectEntry: EntryWithDe | null = null;

  const lang = getContext('lang') as Writable<Lang>;
  let workCopy = getProps('en', 'work');
  $: workCopy = getProps($lang, 'work');


  const entryMeta = projectEntry ? getProjectMeta(projectEntry.id) : undefined;

  $: title = entryMeta ? entryMeta.copy[$lang].title : '';
  $: description = entryMeta ? entryMeta.copy[$lang].description : '';
  $: features = entryMeta ? entryMeta.copy[$lang].features : [];
  $: tech = entryMeta?.tech ?? [];
  $: bodyHtml = projectEntry
    ? renderProse($lang === 'de' && projectEntry.bodyDe ? projectEntry.bodyDe : projectEntry.body, {
        sizes: SIZES.caseStudy,
      })
    : '';
  const fallbackImage = '/images/og-banner.jpg';
  const heroImage = entryMeta?.heroImage || fallbackImage;

  // WebP is what every browser gets; the JPEG beside it is only the fallback for
  // browsers that predate WebP (and the file social crawlers share). AVIF is gone
  // from the project: it bought little over WebP and doubled every asset.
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

  $: lightImage = buildImageSet(heroImage);
  $: heroDims = dimensionsFor(lightImage.webp) ?? dimensionsFor(lightImage.jpg);
</script>

<section class="detail-surface pb-24 pt-16">
  <div class="mx-auto flex max-w-5xl flex-col gap-8 px-6">
    <a href="/projects" class="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-gray-600 transition hover:text-gray-900 dark:text-gray-300 dark:hover:text-white">
      {workCopy.detail.back}
    </a>

    {#if projectEntry}
      <div class="rounded-3xl border border-black/10 bg-white/90 p-8 shadow-xl shadow-black/5 dark:border-white/10 dark:bg-zinc-900/70 dark:shadow-black/60">
        <p class="text-sm font-semibold uppercase tracking-[0.3em] text-gray-600 dark:text-gray-400">{workCopy.detail.label}</p>
        <h1 class="mt-4 text-4xl font-bold text-gray-900 dark:text-white">{title}</h1>
        <p class="mt-4 text-lg text-gray-700 dark:text-gray-200">{description}</p>

        <div class="mt-10 grid gap-8 lg:grid-cols-[2fr,1fr]">
          <div>
            <div class="overflow-hidden rounded-3xl border border-black/10 bg-slate-100 shadow-inner shadow-black/5 dark:border-white/10 dark:bg-zinc-800/70">
              <picture>
                <source
                  srcset={srcsetFor(lightImage.webp) ?? lightImage.webp}
                  sizes={SIZES.projectHero}
                  type="image/webp"
                />
                <img
                  src={lightImage.jpg}
                  alt={`${title} hero`}
                  width={heroDims?.width}
                  height={heroDims?.height}
                  loading="lazy"
                  decoding="async"
                  sizes={SIZES.projectHero}
                  class="w-full object-cover"
                />
              </picture>
            </div>
          </div>
          <div class="space-y-6 rounded-3xl border border-black/5 bg-white/80 p-6 shadow-lg dark:border-white/10 dark:bg-zinc-900/80">
            {#if features.length}
              <div>
                <p class="text-xs font-semibold uppercase tracking-[0.3em] text-gray-500 dark:text-gray-400">{workCopy.detail.features}</p>
                <ul class="mt-3 space-y-2 text-gray-700 dark:text-gray-200">
                  {#each features as item}
                    <li class="flex gap-2 text-sm">
                      <span aria-hidden="true">•</span>
                      <span>{item}</span>
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}

            {#if tech.length}
              <div>
                <p class="text-xs font-semibold uppercase tracking-[0.3em] text-gray-500 dark:text-gray-400">{workCopy.detail.tech}</p>
                <div class="mt-3 flex flex-wrap gap-2">
                  {#each tech as stack}
                    <span class="rounded-full border border-black/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-gray-700 dark:border-white/20 dark:text-gray-100">
                      {stack}
                    </span>
                  {/each}
                </div>
              </div>
            {/if}

            <div class="flex flex-col gap-3">
              {#if entryMeta && !entryMeta.hideLiveUrl}
                <a
                  href={entryMeta.liveUrl}
                  target="_blank"
                  rel="noopener"
                  class="inline-flex items-center justify-center gap-2 rounded-2xl bg-black px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-black/20 transition hover:-translate-y-0.5 hover:bg-black/90 dark:bg-white dark:text-black dark:shadow-white/20"
                >
                  {entryMeta.liveLabel?.[$lang] ?? workCopy.detail.live}
                </a>
              {/if}
              {#if entryMeta && !entryMeta.hideRepoUrl}
                <a
                  href={entryMeta.repoUrl}
                  target="_blank"
                  rel="noopener"
                  class="inline-flex items-center justify-center gap-2 rounded-2xl border border-black/10 px-4 py-3 text-sm font-semibold text-gray-900 transition hover:-translate-y-0.5 hover:bg-gray-50 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
                >
                  {workCopy.detail.repo}
                </a>
              {/if}
            </div>
          </div>
        </div>
      </div>

      {#if bodyHtml}
        <article class="prose mx-auto mt-0 max-w-4xl space-y-6 text-[1.1rem] text-left text-gray-800 dark:text-gray-200 lg:hyphens-none">
          {@html bodyHtml}
        </article>
      {/if}
    {:else}
      <p class="text-base text-gray-600 dark:text-gray-300">{workCopy.empty}</p>
    {/if}
  </div>
</section>

