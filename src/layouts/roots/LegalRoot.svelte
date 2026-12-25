<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import Legal from '../../components/Legal.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { LocalizedHtml } from '../../lib/legal-html';

  export let lang: Lang = 'en';
  export let disclaimerHtml: LocalizedHtml;
  export let privacyHtml: LocalizedHtml;
</script>

<RootBase {lang}>
  <Legal {disclaimerHtml} {privacyHtml} />
</RootBase>
