<script lang="ts">
  import Impressum from '../components/legal/Impressum.svelte';
  import Disclaimer from '../components/legal/Disclaimer.svelte';
  import Privacy from '../components/legal/Privacy.svelte';
  import SectionNavigator from '../components/ui/SectionNavigator.svelte';

  import { getContext } from 'svelte';
  import { getProps } from '../lib/i18n';
  import type { Lang } from '../lib/i18n';
  import type { LocalizedHtml } from '../lib/legal-html';
  import type { Writable } from 'svelte/store';

  export let disclaimerHtml: LocalizedHtml;
  export let privacyHtml: LocalizedHtml;

  const lang = getContext('lang') as Writable<Lang>;
  let title = getProps('en', 'impressum').title;

  $: title = getProps($lang, 'impressum').title;
</script>

<div class="relative mx-auto">
  <SectionNavigator contentSelector=".legal-container" />
  <div class="legal-container relative max-w-4xl mx-auto px-6 text-base leading-7 text-gray-700 dark:text-gray-300">
    <h1>{title}</h1>
    <Impressum />
    <Disclaimer contentHtml={disclaimerHtml} />
    <Privacy contentHtml={privacyHtml} />
  </div>
</div>
