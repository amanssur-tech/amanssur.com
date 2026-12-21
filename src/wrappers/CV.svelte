<script lang="ts">
  import { srcsetFor } from '../lib/responsive';
  import { getContext } from 'svelte';
  import { getProps } from '../lib/i18n';
  import type { Lang } from '../lib/i18n';
  import type { Writable } from 'svelte/store';
  import type { CvHtml } from '../lib/cv-html';

  export let cvHtml: Record<Lang, CvHtml>;
  const lang = getContext('lang') as Writable<Lang>;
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

  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('cv:showPhoto');
    if (saved) showPhoto = saved === '1';
  }
  function togglePhoto() {
    showPhoto = !showPhoto;
    if (typeof window !== 'undefined') {
      localStorage.setItem('cv:showPhoto', showPhoto ? '1' : '0');
    }
  }
  $: cvFile = showPhoto ? cvContent.fileWithPhoto : cvContent.fileNoPhoto;
  $: cvHref = `/docs/${cvFile}`;

</script>

<div class="cv-controls mt-8 flex w-full justify-center items-center gap-6 print:hidden">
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

<div class="cv-scale-wrapper">
  <div class="cv-container">
    <div class="cv-inner">
      {#if showPhoto}
        <img
          src="/images/cv-photo.webp"
          srcset={srcsetFor('/images/cv-photo.webp') ?? undefined}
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
