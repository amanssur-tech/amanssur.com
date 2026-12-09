<script lang="ts">
  import Hero from '../components/home/Hero.svelte';
  import About from '../components/home/About.svelte';
  import ContactForm from '../components/home/ContactForm.svelte';
  import SelectedWork from '@/components/home/SelectedWork.svelte';
  import type { CollectionEntry } from 'astro:content';

  export let projects: CollectionEntry<'projects'>[] = [];
  export let articles: CollectionEntry<'articles'>[] = [];
</script>

<Hero />
<About />
<SelectedWork {projects} {articles} />
<ContactForm />
