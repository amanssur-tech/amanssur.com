<!-- src/layouts/Root.svelte -->
<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { setContext } from 'svelte';
  import { writable, type Writable } from 'svelte/store';
  import Shell from './Shell.svelte';
  import type { Lang } from '../lib/i18n';
  import { detectLangFromNavigator, getLangCookie, setLangCookie } from '../lib/lang';
  import type { CollectionEntry } from 'astro:content';
  import type { ArticleSummary, ProjectSummary } from '../lib/summaries';

  export let lang: Lang = 'en';
  export let page: string = 'home';
  export let projects: ProjectSummary[] = [];
  export let projectEntry: CollectionEntry<'projects'> | null = null;
  export let articles: ArticleSummary[] = [];
  export let articleEntry: CollectionEntry<'articles'> | null = null;

  const langStore: Writable<Lang> = writable(lang);

  // Make lang available to everything before any child renders
  setContext('lang', langStore);
  setContext('page', page);
  setContext('projects', projects);
  setContext('projectEntry', projectEntry);
  setContext('articles', articles);
  setContext('articleEntry', articleEntry);

  if (typeof document !== 'undefined') {
    const unsubscribe = langStore.subscribe((value) => {
      document.documentElement.lang = value;
    });
    onDestroy(unsubscribe);
  }

  onMount(() => {
    const cookieLang = getLangCookie();
    if (cookieLang) {
      langStore.set(cookieLang);
      return;
    }

    const browserLang = detectLangFromNavigator();
    setLangCookie(browserLang);
    langStore.set(browserLang);
  });

  // Auto-register all page wrappers in ../wrappers
  const modules = import.meta.glob('../wrappers/*.svelte', { eager: true });

  const PAGES: Record<string, typeof Shell> = {};
  for (const path in modules) {
    const key = path.split('/').pop()!.replace('.svelte', '');
    PAGES[key.toLowerCase()] = (modules[path] as { default: typeof Shell }).default;
  }

  // Resolve the component by the serializable key; fall back to 'home'
  $: PageComp = (PAGES[page.toLowerCase()] ?? PAGES['home']) as typeof Shell;
</script>

<Shell>
  <svelte:component this={PageComp} {projects} {projectEntry} {articles} {articleEntry} />
</Shell>
