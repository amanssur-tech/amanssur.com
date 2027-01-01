<script lang="ts">
  import { srcsetFor } from '../lib/responsive';
  import { getProps } from '../lib/i18n';
  import type { Lang } from '../lib/i18n';
  import type { CvHtml } from '../lib/cv-html';
  import { getLanguageStore } from '../lib/i18n/lang-context';

  export let cvHtml: Record<Lang, CvHtml>;
  const lang = getLanguageStore();
  const defaultCv = getProps('en', 'cv');
  let cvContent = defaultCv;
  let ui = getProps('en', 'ui');
  $: cvContent = getProps($lang, 'cv');
  $: ui = getProps($lang, 'ui');

  let introHtml = '';
  let leftHtml = '';
  let rightHtml = '';

  $: ({ introHtml, leftHtml, rightHtml } = cvHtml[$lang]);

  let showPhoto = false;
  let readingView = false;

  if (typeof window !== 'undefined') {
    try {
      showPhoto = localStorage.getItem('cv:showPhoto') === '1';
    } catch {
      // Blocked storage must not stop the CV island from hydrating; the page
      // falls back to the default photo setting for this visit.
    }
  }
  function togglePhoto() {
    showPhoto = !showPhoto;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('cv:showPhoto', showPhoto ? '1' : '0');
      } catch {
        // A quota or blocked write only loses persistence; the current view
        // still reflects the toggle and the CV/PDF controls remain usable.
      }
    }
  }
  function toggleReadingView() {
    readingView = !readingView;
  }
  $: cvFile = showPhoto ? cvContent.fileWithPhoto : cvContent.fileNoPhoto;
  $: cvHref = `/docs/${cvFile}`;

</script>

<div class="cv-controls mt-8 flex w-full flex-wrap justify-center items-center gap-3 sm:gap-6 print:hidden">
  <button
    type="button"
    on:click={togglePhoto}
    aria-pressed={showPhoto}
    class="inline-flex items-center px-4 py-2 gap-2 rounded-lg text-sm font-medium 
    shadow-sm dark:hover:shadow-white/40 transition-colors bg-white text-black hover:bg-gray-100 active:bg-white/70 dark:bg-gray-200 dark:hover:bg-gray-50 dark:active:bg-white"
    title={ui.showPhotoTitle}
  >
  <span class="grid place-items-center h-4 w-4 rounded-full border border-current">
    <span
      class="h-2 w-2 rounded-full transition-transform origin-center"
      class:bg-current={showPhoto}     
      class:opacity-100={showPhoto}    
      class:opacity-0={!showPhoto}
    ></span>
  </span>
  <span>{showPhoto ? cvContent.photoSelected : cvContent.photoUnselected}</span>
  </button>

  <button
    type="button"
    on:click={toggleReadingView}
    aria-pressed={readingView}
    aria-controls="cv-reading-view"
    data-cv-reading-toggle
    class="md:hidden inline-flex items-center px-4 py-2 gap-2 rounded-lg text-sm font-medium
    shadow-sm dark:hover:shadow-white/40 transition-colors bg-white text-black hover:bg-gray-100 active:bg-white/70 dark:bg-gray-200 dark:hover:bg-gray-50 dark:active:bg-white"
    title={cvContent.readingView}
  >
    <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
    <span>{cvContent.readingView}</span>
  </button>

  <a
    href={cvHref}
    download={cvFile}
    class="inline-flex items-center px-4 py-2 gap-2 rounded-lg text-sm font-medium 
    shadow-sm dark:hover:shadow-white/10 transition-colors bg-black text-white hover:bg-black/75 active:bg-black/65 dark:bg-gray-700 dark:hover:bg-gray-600 dark:active:bg-gray-700/80"
    aria-label={`${cvContent.download} PDF`}
    title={cvContent.download}
  >
    <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 15l4-4h-3V4h-2v7H8l4 4z"/><path d="M5 19h14v2H5z"/>
    </svg>
    <span>{cvContent.download}</span>
  </a>
</div>

<div class={`cv-scale-wrapper${readingView ? ' max-md:hidden' : ''}`}>
  <div class="cv-container">
    <div class="cv-inner">
      {#if showPhoto}
        <img
          src="/images/cv/cv-photo.webp"
          srcset={srcsetFor('/images/cv/cv-photo.webp') ?? undefined}
          sizes="274px"
          alt="Amanullah Manssur"
          class="cv-photo"
          loading="lazy"
          decoding="async"
        />
      {/if}

      <div class="cv-fonts">
        <div class="cv-intro">
          <div class="cv-intro-text">
            {@html introHtml}
          </div>
        </div>

        <div class="cv-grid">
          <section class="cv-right">
            {@html leftHtml}
          </section>

          <aside class="cv-left">
            {@html rightHtml}
          </aside>
        </div>
      </div>
    </div>
  </div>
</div>

<div id="cv-reading-view" class={`cv-reading ${readingView ? 'block md:hidden' : 'hidden'} print:hidden`}>
  <div class="cv-reading-card">
    {#if showPhoto}
      <img
        src="/images/cv/cv-photo.webp"
        srcset={srcsetFor('/images/cv/cv-photo.webp') ?? undefined}
        sizes="96px"
        alt="Amanullah Manssur"
        class="cv-reading-photo"
        loading="lazy"
        decoding="async"
      />
    {/if}
    <div class="cv-fonts cv-reading-fonts">
      <div class="cv-reading-intro">{@html introHtml}</div>
      <section class="cv-reading-main">{@html leftHtml}</section>
      <aside class="cv-reading-aside">{@html rightHtml}</aside>
    </div>
  </div>
</div>
