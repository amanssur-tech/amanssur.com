<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import CV from '../../wrappers/CV.svelte';
  import type { Lang } from '../../lib/i18n';

  export let lang: Lang = 'en';
  export let page = 'cv';
</script>

<RootBase {lang} {page}>
  <CV />
</RootBase>
