<script lang="ts">
  import { getProps, type Lang } from '../lib/i18n';
  import type { ProjectMeta } from '../content/projects/metadata';
  import { getProjectMeta } from '../lib/content/projects';
  import type { RelatedArticleSummary } from '../lib/summaries';
  import { SIZES, dimensionsFor, srcsetFor } from '../lib/responsive';
  import SectionNavigator from '../components/ui/SectionNavigator.svelte';
  import { getLanguageStore } from '../lib/i18n/lang-context';

  export let projectMeta: ProjectMeta | undefined = undefined;
  export let bodyHtmlByLang: Record<Lang, string> = { en: '', de: '', 'fa-AF': '' };
  export let relatedProjectSlugs: string[] = [];
  export let relatedArticles: RelatedArticleSummary[] = [];

  const lang = getLanguageStore();
  let workCopy = getProps('en', 'work');
  let ui = getProps('en', 'ui');
  $: workCopy = getProps($lang, 'work');
  $: ui = getProps($lang, 'ui');


  const entryMeta = projectMeta;

  $: title = entryMeta ? entryMeta.copy[$lang].title : '';
  $: description = entryMeta ? entryMeta.copy[$lang].description : '';
  $: summary = entryMeta ? entryMeta.copy[$lang].summary : null;
  $: relatedProjects = relatedProjectSlugs.flatMap((relatedSlug) => {
    const meta = getProjectMeta(relatedSlug);
    if (!meta?.published) return [];
    const copy = meta.copy[$lang];
    return [
      { slug: relatedSlug, title: copy.title, description: copy.relatedDescription },
    ];
  });
  $: tech = entryMeta?.tech ?? [];
  $: bodyHtml = bodyHtmlByLang[$lang] || bodyHtmlByLang.en;
  const fallbackImage = '/images/og-banner.jpg';
  const heroImage = entryMeta?.heroImage || fallbackImage;

  // WebP is the default; the JPEG beside it is the fallback for older browsers
  // and link previews.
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
  <SectionNavigator contentSelector="article.prose" />
  <div class="mx-auto flex max-w-5xl flex-col gap-8 px-6 lg:px-14 xl:px-6">
    <a href="/projects" class="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-gray-600 transition hover:text-gray-900 dark:text-gray-300 dark:hover:text-white">
      {workCopy.detail.back}
    </a>

    {#if entryMeta}
      <div class="rounded-3xl border border-black/10 bg-white/90 p-8 shadow-xl shadow-black/5 dark:border-white/10 dark:bg-zinc-900/70 dark:shadow-black/60">
        <p class="text-sm font-semibold uppercase tracking-[0.3em] text-gray-600 dark:text-gray-400">{workCopy.detail.label}</p>
        <h1 class="mt-4 text-4xl font-bold text-gray-900 dark:text-white">{title}</h1>
        <p class="mt-4 text-lg text-gray-700 dark:text-gray-200 hyphens-none">{description}</p>

        <div
          class="mt-8 overflow-hidden rounded-3xl border border-black/10 bg-slate-100 shadow-inner shadow-black/5 dark:border-white/10 dark:bg-zinc-800/70"
        >
          <picture>
            <source
              srcset={srcsetFor(lightImage.webp) ?? lightImage.webp}
              sizes={SIZES.projectHero}
              type="image/webp"
            />
            <img
              src={lightImage.jpg}
              alt={`${title} ${ui.heroImage}`}
              width={heroDims?.width}
              height={heroDims?.height}
              loading="lazy"
              decoding="async"
              sizes={SIZES.projectHero}
              class="w-full object-cover"
            />
          </picture>
        </div>

        {#if summary}
          <section
            class="mt-6 rounded-2xl border border-black/10 bg-slate-50/80 p-5 dark:border-white/10 dark:bg-zinc-800/50 sm:p-6"
            aria-labelledby="executive-summary-heading"
          >
            <h2
              id="executive-summary-heading"
              class="text-xs font-semibold uppercase tracking-[0.2em] text-gray-600 dark:text-gray-400"
            >
              {workCopy.detail.summary}
            </h2>
            <dl class="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <dt class="text-sm font-semibold text-gray-900 dark:text-white">{workCopy.detail.challenge}</dt>
                <dd class="mt-1 text-sm leading-relaxed text-gray-700 dark:text-gray-300 hyphens-none">{summary.challenge}</dd>
              </div>
              <div>
                <dt class="text-sm font-semibold text-gray-900 dark:text-white">{workCopy.detail.role}</dt>
                <dd class="mt-1 text-sm leading-relaxed text-gray-700 dark:text-gray-300 hyphens-none">{summary.role}</dd>
              </div>
              <div>
                <dt class="text-sm font-semibold text-gray-900 dark:text-white">{workCopy.detail.solution}</dt>
                <dd class="mt-1 text-sm leading-relaxed text-gray-700 dark:text-gray-300 hyphens-none">{summary.solution}</dd>
              </div>
              <div>
                <dt class="text-sm font-semibold text-gray-900 dark:text-white">{workCopy.detail.outcome}</dt>
                <dd class="mt-1 text-sm leading-relaxed text-gray-700 dark:text-gray-300 hyphens-none">{summary.outcome}</dd>
              </div>
            </dl>

            {#if tech.length}
              <div class="mt-6 border-t border-black/10 pt-5 dark:border-white/10">
                <p class="text-xs font-semibold uppercase tracking-[0.3em] text-gray-500 dark:text-gray-400">
                  {workCopy.detail.tech}
                </p>
                <div class="mt-3 flex flex-wrap gap-2">
                  {#each tech as stack}
                    <span class="rounded-full border border-black/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-gray-700 dark:border-white/20 dark:text-gray-100">
                      {stack}
                    </span>
                  {/each}
                </div>
              </div>
            {/if}
          </section>
        {/if}

        {#if entryMeta && (!entryMeta.hideLiveUrl || !entryMeta.hideRepoUrl)}
          <div class="mt-6 flex flex-col gap-3 sm:flex-row">
            {#if !entryMeta.hideLiveUrl}
              <a
                href={entryMeta.liveUrl}
                target="_blank"
                rel="noopener"
                class="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-black px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-black/20 transition hover:-translate-y-0.5 hover:bg-black/90 dark:bg-white dark:text-black dark:shadow-white/20"
              >
                {entryMeta.liveLabel?.[$lang] ?? workCopy.detail.live}
              </a>
            {/if}
            {#if !entryMeta.hideRepoUrl}
              <a
                href={entryMeta.repoUrl}
                target="_blank"
                rel="noopener"
                class="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-black/10 px-4 py-3 text-sm font-semibold text-gray-900 transition hover:-translate-y-0.5 hover:bg-gray-50 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
              >
                {workCopy.detail.repo}
              </a>
            {/if}
          </div>
        {/if}
      </div>

      {#if bodyHtml}
        <article class="prose mx-auto mt-0 max-w-4xl space-y-6 text-[1.1rem] text-start text-gray-800 dark:text-gray-200 lg:hyphens-none">
          {@html bodyHtml}
        </article>
      {/if}

      {#if relatedProjects.length || relatedArticles.length}
        <aside
          class="rounded-3xl border border-black/10 bg-white/90 p-6 shadow-xl shadow-black/5 dark:border-white/10 dark:bg-zinc-900/70 dark:shadow-black/60 sm:p-8"
          aria-labelledby="related-work-heading"
        >
          <h2 id="related-work-heading" class="text-2xl font-bold text-gray-900 dark:text-white">
            {workCopy.detail.related}
          </h2>

          {#if relatedProjects.length}
            <h3 class="mt-6 text-xs font-semibold uppercase tracking-[0.3em] text-gray-600 dark:text-gray-400">
              {workCopy.detail.relatedProjects}
            </h3>
            <div class="mt-4 grid gap-4 sm:grid-cols-2">
              {#each relatedProjects as item (item.slug)}
                <a
                  href={`/projects/${item.slug}`}
                  class="group relative block rounded-2xl border border-black/10 bg-white/80 p-5 pe-12 text-start transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-900 dark:border-white/10 dark:bg-zinc-900/80 dark:focus-visible:outline-white"
                >
                  <span
                    aria-hidden="true"
                    class="pointer-events-none absolute end-5 top-5 text-gray-500 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-gray-900 motion-reduce:transition-none dark:text-gray-400 dark:group-hover:text-white rtl:group-hover:-translate-x-0.5 rtl:-scale-x-100"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  </span>
                  <span class="block text-lg font-semibold text-gray-900 group-hover:underline dark:text-white">
                    {item.title}
                  </span>
                  <span class="mt-2 block line-clamp-2 text-sm leading-relaxed text-gray-600 dark:text-gray-300 hyphens-none">
                    {item.description}
                  </span>
                </a>
              {/each}
            </div>
          {/if}

          {#if relatedArticles.length}
            <h3 class="mt-6 text-xs font-semibold uppercase tracking-[0.3em] text-gray-600 dark:text-gray-400">
              {workCopy.detail.relatedArticles}
            </h3>
            <div class="mt-4 grid gap-4">
              {#each relatedArticles as article (article.slug)}
                <a
                  href={`/articles/${article.slug}`}
                  class="group relative block rounded-2xl border border-black/10 bg-white/80 p-5 pe-12 text-start transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-900 dark:border-white/10 dark:bg-zinc-900/80 dark:focus-visible:outline-white"
                >
                  <span
                    aria-hidden="true"
                    class="pointer-events-none absolute end-5 top-5 text-gray-500 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-gray-900 motion-reduce:transition-none dark:text-gray-400 dark:group-hover:text-white rtl:group-hover:-translate-x-0.5 rtl:-scale-x-100"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  </span>
                  <span
                    class="block text-lg font-semibold text-gray-900 group-hover:underline dark:text-white"
                    dir="auto"
                    lang={article.lang}
                  >
                    {article.title}
                  </span>
                  <span
                    class="mt-2 block line-clamp-2 text-sm leading-relaxed text-gray-600 dark:text-gray-300 hyphens-none"
                    dir="auto"
                    lang={article.lang}
                  >
                    {article.description}
                  </span>
                </a>
              {/each}
            </div>
          {/if}
        </aside>
      {/if}
    {:else}
      <p class="text-base text-gray-600 dark:text-gray-300">{workCopy.empty}</p>
    {/if}
  </div>
</section>

