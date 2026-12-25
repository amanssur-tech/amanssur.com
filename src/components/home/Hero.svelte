<script lang="ts">
  import { dimensionsFor, srcsetFor } from '../../lib/responsive';
  import { getProps } from '../../lib/i18n';
  import { getLanguageStore } from '../../lib/i18n/lang-context';


  const lang = getLanguageStore();

  let hero = getProps('en', 'hero');
  const heroDims = dimensionsFor('/images/home/hero-photo.webp');

  $: hero = getProps($lang, 'hero');
</script>

<section class="@container hero min-h-screen flex flex-col items-center justify-center py-24 px-6 text-center hyphens-none">
  
  <div class="mx-auto max-w-4xl grid grid-cols-1 md:grid-cols-[1fr_auto] gap-0 items-center md:-translate-y-10">
    
    <div class="text-center">
      <!-- The Dari greeting is longer, so scale only its heading to the measured
           0.096 width-to-font ratio (portrait reserves 20rem, grid caps at 56rem). -->
      <h1 class="hero-heading text-5xl font-bold mb-6 {$lang === 'fa-AF' ? 'sm:text-[min(3.75rem,calc(100cqw*0.096))] md:text-[min(3.75rem,calc((min(56rem,100cqw)-20rem)*0.096))]' : 'sm:text-6xl'}">{hero.heading}</h1>
      <p class="text-2xl max-w-2xl mx-auto md:mx-0">{hero.subheading}</p>
      <div class="mt-8 flex justify-center">
        <a href="#contact" role="button" class="px-6 py-3 rounded-xl font-semibold transition-colors shadow-lg hover:shadow-xl shadow-gray-700/30 bg-black text-white hover:bg-black/80 active:bg-black/70 dark:bg-gray-700 dark:hover:bg-gray-600 dark:active:bg-gray-700/80">
          {hero.cta}
        </a>
      </div>
    </div>

    <div class="flex justify-center md:justify-end">
      <!-- Fade the three cropped edges. Tailwind's mask utilities emit the WebKit-prefixed
           declarations; keep the standard composite important so it wins where both exist. -->
      <img
        src="/images/home/hero-photo.webp"
        srcset={srcsetFor('/images/home/hero-photo.webp') ?? undefined}
        sizes="320px"
        width={heroDims?.width}
        height={heroDims?.height}
        alt="Amanullah Manssur"
        class="hero-photo w-[320px] h-auto transform md:-translate-y-6 drop-shadow-[0_10px_15px_rgba(0,0,0,0.25)] dark:opacity-85 dark:drop-shadow-[0_10px_15px_rgba(255,255,255,0.25)] mask-[linear-gradient(to_bottom,rgba(0,0,0,1)_calc(100%-48px),rgba(0,0,0,0)_100%),linear-gradient(to_right,rgba(0,0,0,0)_0%,rgba(0,0,0,1)_10%),linear-gradient(to_left,rgba(0,0,0,0)_0%,rgba(0,0,0,1)_5%)] mask-no-repeat mask-size-[100%_100%] mask-intersect!"
        loading="eager"
        fetchpriority="high"
        decoding="async"
      />
    </div>
  </div>
</section>
