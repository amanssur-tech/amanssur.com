<script lang="ts">
  import { getContext } from 'svelte';
  import type { Lang } from '../../lib/i18n';
  import type { LocalizedHtml } from '../../lib/legal-html';
  import type { Writable } from 'svelte/store';

  export let contentHtml: LocalizedHtml;
  const lang = getContext('lang') as Writable<Lang>;

  let introHtml = contentHtml.en;
  let privacyID = 'privacy';

  $: {
    const useGerman = $lang === 'de';
    introHtml = contentHtml[$lang];
    privacyID = useGerman ? 'datenschutz' : 'privacy';
  }
</script>

<div class="privacy-wrapper" id="{privacyID}">
  <div class="privacy-container ">
    <div class="privacy-content">
    {@html introHtml}
    </div>
  </div>
</div>
