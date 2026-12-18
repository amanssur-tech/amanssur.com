<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import Home from '../../wrappers/Home.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { ArticleSummary, ProjectSummary } from '../../lib/summaries';

  export let lang: Lang = 'en';
  export let page = 'home';
  export let projects: ProjectSummary[] = [];
  export let articles: ArticleSummary[] = [];
  export let turnstileSiteKey = '';
</script>

<RootBase {lang} {page}>
  <Home {projects} {articles} {turnstileSiteKey} />
</RootBase>
