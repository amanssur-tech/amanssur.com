<script lang="ts">
  import type { CollectionEntry } from 'astro:content';
  import { getContext } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { getProps, type Lang } from '../../lib/i18n';
  import { getProjectMeta } from '../../content/projects';
  import { articleKey } from '../../lib/articles';
  import { featured } from '../../content/featured';
  import { SIZES, srcsetFor } from '../../lib/responsive';

  export let projects: CollectionEntry<'projects'>[] = [];
  export let articles: CollectionEntry<'articles'>[] = [];

  const lang = getContext('lang') as Writable<Lang>;

  let copy = getProps('en', 'selectedWork');
  $: copy = getProps($lang, 'selectedWork');

  type Card = {
    key: string;
    href: string;
    label: string;
    title: string;
    description: string;
    image: string | undefined;
  };

  // collection ids keep their extension ("case-intake-automation.md")
  const projectSlug = (id: string) => id.replace(/\.md$/, '');

  // resolve the hand-picked list against the collections; anything missing is
  // dropped rather than rendered as an empty card
  $: cards = featured.flatMap((item): Card[] => {
    if (item.type === 'project') {
      const project = projects.find((entry) => projectSlug(entry.id) === item.slug);
      const meta = project ? getProjectMeta(project.id) : undefined;
      if (!project || !meta?.published) return [];

      const text = meta.copy[$lang] ?? meta.copy.en;
      return [
        {
          key: `project-${item.slug}`,
          href: `/projects/${item.slug}`,
          label: copy.project,
          title: text.title,
          description: text.description,
          image: meta.heroImage,
        },
      ];
    }

    const article = articles.find(
      (entry) => articleKey(entry) === item.slug && entry.data.published,
    );
    if (!article) return [];

    return [
      {
        key: `article-${item.slug}`,
        href: `/articles/${item.slug}`,
        label: copy.article,
        title: article.data.title,
        description: article.data.description,
        image: article.data.cover,
      },
    ];
  });
</script>

<div class="bg-linear-to-b from-slate-100 to-white dark:from-gray-950 dark:to-zinc-900">
  <section class="mx-auto max-w-6xl rounded-t-3xl px-6 py-22 text-center" id="projects">
    <h2 class="text-4xl font-bold text-gray-900 dark:text-white">{copy.heading}</h2>
    <p class="mx-auto mt-4 max-w-3xl text-lg text-gray-700 dark:text-gray-300">{copy.paragraph}</p>

    {#if cards.length}
      <div class="mt-10 grid gap-6 text-start sm:grid-cols-2 lg:grid-cols-3">
        {#each cards as card (card.key)}
          <a
            href={card.href}
            class="group flex h-full flex-col overflow-hidden rounded-3xl border border-black/10 bg-white/90 shadow-lg shadow-black/5 transition hover:-translate-y-1 hover:shadow-xl dark:border-white/10 dark:bg-zinc-900/70 dark:shadow-black/60"
            aria-label={card.title}
          >
            <div class="aspect-[16/10] w-full shrink-0 overflow-hidden bg-zinc-100 dark:bg-zinc-800">
              {#if card.image}
                <img
                  src={card.image}
                  srcset={srcsetFor(card.image) ?? undefined}
                  sizes={SIZES.cardRow}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none motion-reduce:transition-none"
                />
              {/if}
            </div>

            <div class="flex h-full flex-col p-6">
              <p class="text-xs font-semibold uppercase tracking-[0.25em] text-gray-500 dark:text-gray-400">
                {card.label}
              </p>
              <h3 class="mt-3 text-xl font-semibold text-gray-900 group-hover:underline dark:text-white">
                {card.title}
              </h3>
              <p class="mt-3 line-clamp-3 text-base text-gray-600 dark:text-gray-300">{card.description}</p>
            </div>
          </a>
        {/each}
      </div>
    {:else}
      <p class="mt-8 text-base text-gray-600 dark:text-gray-300">{copy.empty}</p>
    {/if}

    <div class="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-8">
      <a href="/projects" class="inline-flex items-center gap-2 text-base font-semibold text-gray-900 transition-colors hover:text-sky-950/80 dark:text-white dark:hover:text-sky-100/80">
        {copy.allProjects}
        <span aria-hidden="true">↗</span>
      </a>
      <a href="/articles" class="inline-flex items-center gap-2 text-base font-semibold text-gray-900 transition-colors hover:text-sky-950/80 dark:text-white dark:hover:text-sky-100/80">
        {copy.allArticles}
        <span aria-hidden="true">↗</span>
      </a>
    </div>
  </section>
</div>
