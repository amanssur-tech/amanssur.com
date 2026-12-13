<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import ProjectDetail from '../../wrappers/ProjectDetail.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { CollectionEntry } from 'astro:content';

  export let lang: Lang = 'en';
  export let page = 'projectdetail';
  export let projectEntry: CollectionEntry<'projects'> | null = null;
  export let bodyHtmlEn: string = '';
  export let bodyHtmlDe: string = '';
</script>

<RootBase {lang} {page}>
  <ProjectDetail {projectEntry} {bodyHtmlEn} {bodyHtmlDe} />
</RootBase>
