<script lang="ts">
  import { getContext } from 'svelte';
  import type { CollectionEntry } from 'astro:content';
  import { getProps, type Lang } from '../lib/i18n';
  import type { Writable } from 'svelte/store';
  import ProjectCard from '../components/projects/ProjectCard.svelte';
  import { getProjectMeta, projectKey } from '../content/projects';

  export let projects: CollectionEntry<'projects'>[] = [];
  const lang = getContext('lang') as Writable<Lang>;

  let workCopy = getProps('en', 'work');
  let projectCopy = getProps('en', 'projects');
  $: workCopy = getProps($lang, 'work');
  $: projectCopy = getProps($lang, 'projects');

  $: cards = projects.flatMap((project) => {
    const meta = getProjectMeta(project.id);
    if (!meta?.published) return [];
    const copy = meta.copy[$lang];
    return [{
      slug: projectKey(project),
      title: copy.title,
      description: copy.description,
      heroImage: meta.heroImage,
      tech: meta.tech,
    }];
  });
</script>

<section class="bg-linear-to-b from-white via-slate-50 to-gray-100 pb-24 pt-16 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950">
  <div class="mx-auto max-w-6xl px-6 text-center">
    <h1 class="mt-[18px] text-4xl font-bold text-gray-900 dark:text-white">{workCopy.heading}</h1>
    <p class="mx-auto mt-4 max-w-3xl text-lg text-gray-700 dark:text-gray-300 lg:hyphens-none">
      {workCopy.paragraph}
    </p>

    {#if cards.length}
      <div class="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {#each cards as card (card.slug)}
          <ProjectCard {...card} />
        {/each}
      </div>
    {:else}
      <p class="mt-12 text-base text-gray-600 dark:text-gray-300">{workCopy.empty}</p>
    {/if}

    <p class="mt-12 text-base italic text-gray-700 dark:text-gray-300">
      {projectCopy.github}
      <a
        href="https://github.com/amanssur-tech"
        target="_blank"
        rel="noopener"
        class="inline-flex items-center gap-1 underline nav-hover"
      >
        GitHub
      </a>.
    </p>
  </div>
</section>
