<script lang="ts">
  import { onDestroy, setContext } from 'svelte';
  import { writable, type Writable } from 'svelte/store';
  import Shell from './Shell.svelte';
  import { localeDir, type Lang } from '../lib/i18n';
  import { setLanguageStore } from '../lib/lang-context';

  export let lang: Lang = 'en';
  export let page: string = 'home';

  const langStore: Writable<Lang> = writable(lang);

  setLanguageStore(langStore);
  setContext('page', page);

  if (typeof document !== 'undefined') {
    const unsubscribe = langStore.subscribe((value) => {
      document.documentElement.lang = value;
      document.documentElement.dir = localeDir(value);
    });
    onDestroy(unsubscribe);
  }

  // The server already resolved the language from the cookie or
  // Accept-Language. Do not re-run detection on mount: doing so would replace
  // the server language with navigator.language and cause a visible flip.
</script>

<Shell>
  <slot />
</Shell>
