<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import ArticleDetail from '../../wrappers/ArticleDetail.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { CollectionEntry } from 'astro:content';

  export let lang: Lang = 'en';
  export let page = 'articledetail';
  export let articleEntry: CollectionEntry<'articles'> | null = null;
  export let articleHtml: string = '';
  export let minutes: number = 0;
</script>

<RootBase {lang} {page}>
  <ArticleDetail {articleEntry} {articleHtml} {minutes} />
</RootBase>
