<script lang="ts">
  import { getContext } from 'svelte';
  import type { Lang } from '../../lib/i18n';
  import type { LocalizedHtml } from '../../lib/legal-html';
  import type { Writable } from 'svelte/store';

  export let contentHtml: LocalizedHtml;
  const lang = getContext('lang') as Writable<Lang>;

  let introHtml = contentHtml.en;

  $: introHtml = contentHtml[$lang];
</script>

<div class="disclaimer-wrapper">
  <div class="disclaimer-container">
    <div class="disclaimer-content">
    {@html introHtml}
    </div>
  </div>
</div>
