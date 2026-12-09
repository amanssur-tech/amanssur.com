<script lang="ts">
  import { getContext } from 'svelte';
  import { renderAnchored } from '../../lib/markdown';
  import type { Lang } from '../../lib/i18n';
  import type { Writable } from 'svelte/store';

  const lang = getContext('lang') as Writable<Lang>;
  import Legal_EN from '../../content/legal.md?raw';
  import Legal_DE from '../../content/legal-de.md?raw';

  let introHtml = renderAnchored(Legal_EN as string);

  $: {
    const mdRaw: string = $lang === 'de' ? (Legal_DE as string) : (Legal_EN as string);
    introHtml = renderAnchored(mdRaw);
  }
</script>

<div class="disclaimer-wrapper">
  <div class="disclaimer-container">
    <div class="disclaimer-content">
    {@html introHtml}
    </div>
  </div>
</div>
