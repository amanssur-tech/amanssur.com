<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import Legal from '../../wrappers/Legal.svelte';
  import type { Lang } from '../../lib/i18n';

  export let lang: Lang = 'en';
  export let page = 'legal';
</script>

<RootBase {lang} {page}>
  <Legal />
</RootBase>
