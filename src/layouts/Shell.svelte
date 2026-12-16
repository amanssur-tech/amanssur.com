<script lang="ts">
  import NavBar from '../components/layout/NavBar.svelte';
  import Footer from '../components/layout/Footer.svelte';
  import BackToTop from '../components/ui/BackToTop.svelte';
</script>

<div class="min-h-screen">
  <NavBar />
  <main class="*:last:after:block *:last:after:h-16">
    <slot />
  </main>
  <Footer />
  <BackToTop />
</div>