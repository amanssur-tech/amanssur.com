<script lang="ts">
  import { getContext } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { getProps, localeDir, type Lang } from '../lib/i18n';
  import SectionNavigator from '../components/ui/SectionNavigator.svelte';
  import {
    formatArticleDate,
    type ArticleEntry,
  } from '../lib/articles';

  export let articleEntry: ArticleEntry | null = null;
  export let articleHtml: string = '';
  export let minutes: number = 0;
  const lang = getContext('lang') as Writable<Lang>;

  let copy = getProps('en', 'articles');
  $: copy = getProps($lang, 'articles');

  // Articles are never translated: the body renders as written, whatever the
  // UI language is.

  $: data = articleEntry?.data;
  $: dateISO = data ? data.publishedAt.toISOString() : '';
  $: dateLabel = data ? formatArticleDate(data.publishedAt, $lang) : '';
  $: updatedLabel = data?.updatedAt ? formatArticleDate(data.updatedAt, $lang) : '';
</script>

<section class="detail-surface pb-24 pt-9 sm:pt-11">
  <SectionNavigator contentSelector="article.prose" />
  <div class="mx-auto max-w-5xl px-6">
    <div class="mx-auto max-w-2xl" dir={localeDir($lang)}>
      <a href="/articles" class="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-gray-600 transition hover:text-gray-900 dark:text-gray-300 dark:hover:text-white">
        {copy.detail.back}
      </a>

      {#if articleEntry && data}
        <header class="mt-6 sm:mt-8" dir="auto" lang={data.lang}>
          <h1 class="text-[2.56rem] font-bold leading-[1.12] text-gray-900 hyphens-none dark:text-white">{data.title}</h1>
          {#if data.description}
            <p class="mt-4 text-[1.36rem] leading-relaxed text-gray-600 dark:text-gray-300">
              {data.description}
            </p>
          {/if}
          <p class="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-600 dark:text-gray-400" lang={$lang}>
            <span dir={localeDir($lang)}>{minutes} {copy.readTimeLong}</span>
            <span aria-hidden="true">·</span>
            <time datetime={dateISO} dir={localeDir($lang)}>{dateLabel}</time>
            {#if updatedLabel}
              <span aria-hidden="true">·</span>
              <span dir={localeDir($lang)}>{copy.updatedOn} {updatedLabel}</span>
            {/if}
          </p>
        </header>

        <div class="mt-6 border-t border-black/10 dark:border-white/10"></div>

        {#if articleHtml}
          <article class="prose prose-article mt-6 space-y-6 text-start text-gray-800 dark:text-gray-200 lg:hyphens-none" dir="auto" lang={data.lang}>
            {@html articleHtml}
          </article>
        {/if}
      {:else}
        <p class="mt-8 text-base text-gray-600 dark:text-gray-300">{copy.empty}</p>
      {/if}
    </div>
  </div>
</section>
