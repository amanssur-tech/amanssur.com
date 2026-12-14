<script lang="ts">
  import type { ArticleSummary, ProjectSummary } from '../../lib/summaries';
  import { getContext } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { getProps, type Lang } from '../../lib/i18n';
  import { getProjectMeta } from '../../content/projects';
  import { featured } from '../../content/featured';
  import { SIZES, srcsetFor } from '../../lib/responsive';

  export let projects: ProjectSummary[] = [];
  export let articles: ArticleSummary[] = [];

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

  // Cards are hidden only after JavaScript mounts, so a no-JS visitor always
  // gets the full row. Opacity and an upward shift are animated with WAAPI
  // rather than a class so the anchor's Tailwind transition stays available
  // for the hover lift.
  function reveal(node: HTMLElement, index: number) {
    const distance = 24;
    const duration = 900;
    const stagger = 200;
    const threshold = 0.4;
    const visibilitySafetyFactor = 0.85;

    if (
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    let revealed = false;
    let animation: Animation | null = null;
    let observer: IntersectionObserver | undefined;
    let effectiveThreshold = threshold;
    let resizeHandler: (() => void) | undefined;

    // Tailwind's `transition` includes opacity and transform, so assigning
    // either inline would animate the card into its hidden state on mount.
    // Suppress that one style change, then restore the class-driven transition.
    const withoutTransition = (apply: () => void) => {
      const previousTransition = node.style.transition;
      node.style.transition = 'none';
      apply();
      void node.offsetWidth;
      node.style.transition = previousTransition;
    };

    const setVisible = () => withoutTransition(() => {
      node.style.opacity = '1';
      node.style.transform = '';
    });

    withoutTransition(() => {
      node.style.opacity = '0';
      node.style.transform = `translateY(${distance}px)`;
    });

    const show = (animate: boolean) => {
      if (revealed) return;
      revealed = true;
      observer?.disconnect();
      if (resizeHandler) {
        window.removeEventListener('resize', resizeHandler);
        resizeHandler = undefined;
      }

      if (!animate || typeof node.animate !== 'function') {
        setVisible();
        return;
      }

      // The grid reflows, so stagger by column: cards sharing a row keep one
      // beat, while a one-column layout starts every card together.
      const columns = window.matchMedia('(min-width: 64rem)').matches
        ? 3
        : window.matchMedia('(min-width: 40rem)').matches
          ? 2
          : 1;

      animation = node.animate(
        [
          { opacity: 0, transform: `translateY(${distance}px)` },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        {
          duration,
          delay: (index % columns) * stagger,
          easing: 'ease-in-out',
          fill: 'both',
        },
      );
      animation.onfinish = () => {
        setVisible();
        animation?.cancel();
        animation = null;
      };
    };

    const onFocus = () => {
      if (!revealed) show(false);
      animation?.cancel();
      animation = null;
      setVisible();
    };
    node.addEventListener('focusin', onFocus);

    // Very tall cards may never reach the fixed visibility threshold.
    // Dynamically clamp the threshold to ensure the reveal remains
    // reachable, including after viewport resizing.
    const observe = () => {
      observer?.disconnect();
      const maxVisibleRatio = Math.min(1, window.innerHeight / node.offsetHeight);
      effectiveThreshold = Math.min(
        threshold,
        maxVisibleRatio * visibilitySafetyFactor,
      );

      observer = new IntersectionObserver(
        (entries) => {
          if (
            entries.some(
              (entry) =>
                entry.isIntersecting && entry.intersectionRatio >= effectiveThreshold,
            )
          ) {
            show(true);
          }
        },
        { threshold: effectiveThreshold },
      );
      observer.observe(node);
    };

    resizeHandler = () => {
      if (!revealed) observe();
    };
    window.addEventListener('resize', resizeHandler);
    observe();

    return {
      destroy() {
        observer?.disconnect();
        if (resizeHandler) window.removeEventListener('resize', resizeHandler);
        node.removeEventListener('focusin', onFocus);
        animation?.cancel();
        node.style.opacity = '';
        node.style.transform = '';
      },
    };
  }

  // resolve the hand-picked list against the collections; anything missing is
  // dropped rather than rendered as an empty card
  $: cards = featured.flatMap((item): Card[] => {
    if (item.type === 'project') {
      const project = projects.find((entry) => entry.slug === item.slug);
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
      (entry) => entry.slug === item.slug && entry.published,
    );
    if (!article) return [];

    return [
      {
        key: `article-${item.slug}`,
        href: `/articles/${item.slug}`,
        label: copy.article,
        title: article.title,
        description: article.description,
        image: article.cover,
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
        {#each cards as card, i (card.key)}
          <a
            href={card.href}
            use:reveal={i}
            class="group flex h-full flex-col overflow-hidden rounded-3xl border border-black/10 bg-white/90 shadow-lg shadow-black/5 transition motion-safe:hover:-translate-y-1 hover:shadow-xl motion-reduce:transition-none dark:border-white/10 dark:bg-zinc-900/70 dark:shadow-black/60"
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
                  class="h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03] motion-reduce:transition-none"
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
