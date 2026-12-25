<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import NotFound from '../../wrappers/404.svelte';
  import type { Lang } from '../../lib/i18n';

  export let lang: Lang = 'en';
</script>

<RootBase {lang}>
  <NotFound />
</RootBase>
