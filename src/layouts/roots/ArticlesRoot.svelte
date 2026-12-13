<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import Articles from '../../wrappers/Articles.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { ArticleSummary } from '../../lib/summaries';

  export let lang: Lang = 'en';
  export let page = 'articles';
  export let articles: ArticleSummary[] = [];
</script>

<RootBase {lang} {page}>
  <Articles {articles} />
</RootBase>
