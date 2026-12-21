<script lang="ts">
  import { srcsetFor, SIZES } from '../../lib/responsive';
  export let slug: string;
  export let title: string;
  export let description: string;
  export let language: string;
  export let dateISO: string;
  export let dateLabel: string;
  export let minutes: number;
  export let readTime: string;
  export let ariaLabel: string;
  export let langCode: string;
  export let tags: string[] = [];
  // Optional wide cover band across the top of the card.
  export let cover: string | undefined = undefined;
</script>

<a
  href={`/articles/${slug}`}
  class="group flex h-full flex-col overflow-hidden rounded-3xl border border-black/10 bg-white/90 text-start shadow-lg shadow-black/5 transition hover:-translate-y-1 hover:shadow-xl dark:border-white/10 dark:bg-zinc-900/70 dark:shadow-black/60"
  aria-label={ariaLabel}
>
  {#if cover}
    <div class="aspect-24/10 w-full shrink-0 overflow-hidden bg-zinc-100 dark:bg-zinc-800">
      <img
        src={cover}
        srcset={srcsetFor(cover) ?? undefined}
        sizes={SIZES.cardOverview}
        alt=""
        loading="lazy"
        decoding="async"
        class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none motion-reduce:transition-none"
      />
    </div>
  {/if}

  <div class="flex h-full flex-col p-6">
    <div class="flex min-h-[26px] flex-wrap items-center gap-x-3 gap-y-2 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">
      {#if language}
        <span class="rounded-full border border-black/10 px-2.5 py-1 dark:border-white/20">{language}</span>
      {/if}
      <span>{minutes} {readTime}</span>
      <span aria-hidden="true">·</span>
      <time datetime={dateISO}>{dateLabel}</time>
    </div>

    <h3 class="mt-4 text-xl font-semibold text-gray-900 group-hover:underline dark:text-white" dir="auto" lang={langCode || undefined}>{title}</h3>
    <p class="mt-3 text-base text-gray-600 line-clamp-3 dark:text-gray-300" dir="auto" lang={langCode || undefined}>{description}</p>

    {#if tags.length}
      <div class="mt-auto flex flex-wrap gap-2 pt-5">
        {#each tags.slice(0, 4) as tag}
          <span
            class="rounded-full border border-black/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-gray-700 dark:border-white/20 dark:text-gray-200"
            dir="auto"
            lang={langCode || undefined}
          >
            {tag}
          </span>
        {/each}
      </div>
    {/if}
  </div>
</a>
