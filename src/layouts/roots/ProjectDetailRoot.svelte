<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import ProjectDetail from '../../wrappers/ProjectDetail.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { CollectionEntry } from 'astro:content';
  import type { ProjectMeta } from '../../content/projects/metadata';

  export let lang: Lang = 'en';
  export let projectEntry: CollectionEntry<'projects'> | null = null;
  export let projectMeta: ProjectMeta | undefined = undefined;
  export let bodyHtmlByLang: Record<Lang, string> = { en: '', de: '', 'fa-AF': '' };
</script>

<RootBase {lang}>
  <ProjectDetail {projectEntry} {projectMeta} {bodyHtmlByLang} />
</RootBase>
