<script lang="ts">
  import { onDestroy } from 'svelte';
  import { writable, type Writable } from 'svelte/store';
  import NavBar from '../components/layout/NavBar.svelte';
  import Footer from '../components/layout/Footer.svelte';
  import BackToTop from '../components/ui/BackToTop.svelte';
  import { getProps, localeDir, type Lang } from '../lib/i18n';
  import { setLanguageStore } from '../lib/i18n/lang-context';
  import { applyPageMetadata } from '../lib/page-metadata';
  import { applyLocalizedStructuredData } from '../lib/structured-data-sync';

  export let lang: Lang = 'en';

  const langStore: Writable<Lang> = writable(lang);

  setLanguageStore(langStore);

  if (typeof document !== 'undefined') {
    const unsubscribe = langStore.subscribe((value) => {
      document.documentElement.lang = value;
      document.documentElement.dir = localeDir(value);
      applyPageMetadata(value);
      applyLocalizedStructuredData(value);
      const skipLink = document.getElementById('skip-to-content');
      if (skipLink) skipLink.textContent = getProps(value, 'ui').skipToContent;
    });
    onDestroy(unsubscribe);
  }

  // The server already resolved the language from the cookie or
  // Accept-Language. Do not re-run detection on mount: doing so would replace
  // the server language with navigator.language and cause a visible flip.
</script>

<div class="min-h-screen">
  <NavBar />
  <main
    id="main-content"
    tabindex="-1"
    class="*:last:after:block *:last:after:h-16 scroll-mt-24 focus:outline-none"
  >
    <slot />
  </main>
  <Footer />
  <BackToTop />
</div>
