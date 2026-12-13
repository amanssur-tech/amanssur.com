<script lang="ts">
  import RootBase from '../RootBase.svelte';
  import CV from '../../wrappers/CV.svelte';
  import type { Lang } from '../../lib/i18n';
  import type { CvHtml } from '../../lib/cv-html';

  export let lang: Lang = 'en';
  export let page = 'cv';
  export let cvHtml: Record<Lang, CvHtml>;
</script>

<RootBase {lang} {page}>
  <CV {cvHtml} />
</RootBase>
