<script lang="ts">
  import Hero from '../components/home/Hero.svelte';
  import About from '../components/home/About.svelte';
  import ContactForm from '../components/home/contact/ContactForm.svelte';
  import SelectedWork from '@/components/home/SelectedWork.svelte';
  import type { ArticleSummary, ProjectSummary } from '@/lib/summaries';

  export let projects: ProjectSummary[] = [];
  export let articles: ArticleSummary[] = [];
  export let turnstileSiteKey = '';
</script>

<Hero />
<About />
<SelectedWork {projects} {articles} />
<ContactForm {turnstileSiteKey} />
