<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import NotFound from '../../wrappers/404.svelte';
  import type { Lang } from '../../lib/i18n';

  export let lang: Lang = 'en';
  export let page = '404';
</script>

<RootBase {lang} {page}>
  <NotFound />
</RootBase>
