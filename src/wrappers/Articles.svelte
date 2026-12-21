<script lang="ts">
  import { getContext } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { getProps, type Lang } from '../lib/i18n';
  import ArticleCard from '../components/articles/ArticleCard.svelte';
  import { formatArticleDate, languageName } from '../lib/articles';
  import type { ArticleSummary } from '../lib/summaries';

  export let articles: ArticleSummary[] = [];
  const lang = getContext('lang') as Writable<Lang>;

  let copy = getProps('en', 'articles');
  // `prs`, `fa` and every `fa-*` region name the same authored Persian prose, so
  // badge/filter grouping must not treat them as different languages.
  const languageKey = (code: string) => {
    const normalized = code.trim().toLowerCase();
    return normalized === 'prs' || normalized === 'fa' || normalized.startsWith('fa-')
      ? 'fa'
      : normalized;
  };
  $: copy = getProps($lang, 'articles');
  $: cards = articles.map((entry) => ({
    slug: entry.slug,
    title: entry.title,
    description: entry.description,
    // shown only when the article is not in the current interface language
    language: languageKey(entry.lang) === languageKey($lang) ? '' : languageName(entry.lang, $lang),
    // raw code, used by the filter; the label above stays the localised name
    code: languageKey(entry.lang),
    dateISO: entry.publishedAt,
    dateLabel: formatArticleDate(new Date(entry.publishedAt), $lang, 'short'),
    minutes: entry.minutes,
    readTime: copy.readTime,
    ariaLabel: `${copy.readArticle}: ${entry.title}`,
    // BCP-47 code of the article itself, for lang on the title and description
    langCode: entry.lang,
    tags: entry.tags,
    cover: entry.cover,
  }));

  // Chips only for languages that actually have a published article: English
  // and German first, anything else alphabetically after them.
  const PREFERRED = ['en', 'de'];

  $: languages = (() => {
    const rank = (code: string) => {
      const index = PREFERRED.indexOf(code);
      return index === -1 ? PREFERRED.length : index;
    };

    return [...new Set(cards.map((card) => card.code))]
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
      .map((code) => ({ code, label: languageName(code, $lang) }));
  })();

  let active = 'all';

  $: visible = active === 'all' ? cards : cards.filter((card) => card.code === active);

  // if a language loses its last article while selected, fall back to All
  $: if (active !== 'all' && !cards.some((card) => card.code === active)) active = 'all';

  const chip =
    'rounded-full border px-4 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-900 dark:focus-visible:outline-white';
  const chipOn =
    'border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-zinc-900';
  const chipOff =
    'border-black/15 text-gray-700 hover:border-black/35 hover:text-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white/35 dark:hover:text-white';
</script>

<section class="bg-linear-to-b from-white via-slate-50 to-gray-100 pb-24 pt-16 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950">
  <div class="mx-auto max-w-6xl px-6 text-center">
    <h1 class="mt-[18px] text-4xl font-bold text-gray-900 dark:text-white">{copy.heading}</h1>
    <p class="mx-auto mt-4 max-w-3xl text-lg text-gray-700 dark:text-gray-300 lg:hyphens-none">
      {copy.paragraph}
    </p>

    {#if cards.length}
      <div
        class="mt-10 flex flex-wrap items-center justify-center gap-2"
        role="group"
        aria-label={copy.filterLabel}
      >
        <button
          type="button"
          class={`${chip} ${active === 'all' ? chipOn : chipOff}`}
          aria-pressed={active === 'all'}
          on:click={() => (active = 'all')}
        >
          {copy.allLanguages}
        </button>

        {#each languages as item (item.code)}
          <button
            type="button"
            class={`${chip} ${active === item.code ? chipOn : chipOff}`}
            aria-pressed={active === item.code}
            on:click={() => (active = item.code)}
          >
            {item.label}
          </button>
        {/each}
      </div>

      <div class="mt-8 grid gap-6 text-start md:grid-cols-2 lg:grid-cols-3">
        {#each visible as card (card.slug)}
          <ArticleCard {...card} />
        {/each}
      </div>
    {:else}
      <p class="mt-12 text-base text-gray-600 dark:text-gray-300">{copy.empty}</p>
    {/if}

    <p class="mt-12 text-base italic text-gray-700 dark:text-gray-300">
      {copy.medium}
      <a
        href="https://medium.com/@amanssur"
        target="_blank"
        rel="noopener"
        class="inline-flex items-center gap-1 underline nav-hover"
      >
        Medium
      </a>{copy.mediumSuffix}.
    </p>
  </div>
</section>
