<script lang="ts">
  import { dimensionsFor, srcsetFor } from '../../lib/responsive';
  import { getProps } from '../../lib/i18n';
  import { getContext } from 'svelte';
  import type { Lang } from '../../lib/i18n';
  import type { Writable } from 'svelte/store';

  const lang = getContext('lang') as Writable<Lang>;

  let hero = getProps('en', 'hero');
  const heroDims = dimensionsFor('/images/hero-photo.webp');

  $: hero = getProps($lang, 'hero');
</script>

<section class="hero min-h-screen flex flex-col items-center justify-center py-24 px-6 text-center hyphens-none">
  
  <div class="mx-auto max-w-4xl grid grid-cols-1 md:grid-cols-[1fr_auto] gap-0 items-center md:-translate-y-10">
    
    <div class="text-center">
      <h1 class="hero-heading text-5xl sm:text-6xl font-bold mb-6">{hero.heading}</h1>
      <p class="text-2xl max-w-2xl mx-auto md:mx-0">{hero.subheading}</p>
      <div class="mt-8 flex justify-center">
        <a href="#contact" role="button" class="px-6 py-3 rounded-xl font-semibold transition-colors shadow-lg hover:shadow-xl shadow-gray-700/30 bg-black text-white hover:bg-black/80 active:bg-black/70 dark:bg-gray-700 dark:hover:bg-gray-600 dark:active:bg-gray-700/80">
          {hero.cta}
        </a>
      </div>
    </div>

    <div class="flex justify-center md:justify-end">
      <img
        src="/images/hero-photo.webp"
        srcset={srcsetFor('/images/hero-photo.webp') ?? undefined}
        sizes="320px"
        width={heroDims?.width}
        height={heroDims?.height}
        alt="Amanullah Manssur"
        class="hero-photo w-[320px] h-auto transform md:-translate-y-6 drop-shadow-[0_10px_15px_rgba(0,0,0,0.25)] dark:opacity-85 dark:drop-shadow-[0_10px_15px_rgba(255,255,255,0.25)]"
        loading="eager"
        fetchpriority="high"
        decoding="async"
      />
    </div>
  </div>
</section>

<style>
  /* Query container for the heading's fluid size; the grid and copy column keep
     their existing measurements. */
  .hero {
    container-type: inline-size;
  }

  /* The Persian greeting is longer than the English/German headings. Scale only
     that heading to the width its column actually has so it stays on one line
     from the stacked breakpoint upward; mobile keeps its existing wrap. The
     two-column grid reserves 20rem for the portrait and caps at 56rem; 0.096 is
     the measured width-to-font ratio with a few percent of slack. */
  @media (min-width: 40rem) {
    :global(html[lang="fa-AF"]) .hero-heading {
      font-size: min(3.75rem, calc(100cqw * 0.096));
    }
  }

  @media (min-width: 48rem) {
    :global(html[lang="fa-AF"]) .hero-heading {
      font-size: min(3.75rem, calc((min(56rem, 100cqw) - 20rem) * 0.096));
    }
  }

  /* The portrait is cropped by its own frame at the bottom (torso) and on the
     left (upper arm). Fade all three edges into the page so none ends in a
     hard cut. The mask only carries alpha, so a single rule serves light and
     dark. The offsets are proportional to the frame; the bottom offset uses
     calc so it survives a resize. */
  .hero-photo {
    -webkit-mask-image:
      linear-gradient(to bottom, rgba(0, 0, 0, 1) calc(100% - 48px), rgba(0, 0, 0, 0) 100%),
      linear-gradient(to right, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 1) 10%),
      linear-gradient(to left, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 1) 5%);
    -webkit-mask-repeat: no-repeat;
    -webkit-mask-size: 100% 100%;
    -webkit-mask-composite: source-in;
    mask-image:
      linear-gradient(to bottom, rgba(0, 0, 0, 1) calc(100% - 48px), rgba(0, 0, 0, 0) 100%),
      linear-gradient(to right, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 1) 10%),
      linear-gradient(to left, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 1) 5%);
    mask-repeat: no-repeat;
    mask-size: 100% 100%;
    mask-composite: intersect;
  }
</style>
