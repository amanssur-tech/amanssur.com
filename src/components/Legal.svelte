<script lang="ts">
  import SectionNavigator from './ui/SectionNavigator.svelte';
  import { getProps, LEGAL_ANCHORS } from '../lib/i18n';
  import type { LocalizedHtml } from '../lib/legal-html';
  import { getLanguageStore } from '../lib/i18n/lang-context';

  export let disclaimerHtml: LocalizedHtml;
  export let privacyHtml: LocalizedHtml;

  const lang = getLanguageStore();
  let impressum = getProps('en', 'impressum');
  let disclaimerIntro = disclaimerHtml.en;
  let privacyIntro = privacyHtml.en;
  let privacyID = LEGAL_ANCHORS.en.privacy;

  $: {
    const activeLang = $lang;
    impressum = getProps(activeLang, 'impressum');
    disclaimerIntro = disclaimerHtml[activeLang];
    privacyIntro = privacyHtml[activeLang];
    privacyID = LEGAL_ANCHORS[activeLang].privacy;
  }
</script>

<div class="relative mx-auto">
  <SectionNavigator contentSelector=".legal-container" />
  <div class="legal-container relative max-w-4xl mx-auto px-6 text-base leading-7 text-gray-700 dark:text-gray-300">
    <h1>{impressum.title}</h1>

    <div class="scroll-mt-20">
      <div class="impressum-container">
        <h2 id="impressum" tabindex="-1">{impressum.heading}</h2>

        <section>
          <strong>{impressum.responsible}</strong>
          <p>
            Amanullah Manssur<br />
            Richard-Bertram-Str. 60<br />
            50321 Brühl, Germany
          </p>
          <p class="mb-[0.3rem]">
            {impressum.email}: 
            impressum@amanssur.com
          </p>
          <p class="m-0 leading-[1.4] text-[80%]">
          <em>
              {impressum.note}
              <a class="nav-hover underline" href={impressum.form.href}>{impressum.form.name}</a>{impressum.noteAfter}.)
          </em></p>
        </section>
      </div>
    </div>

    <div class="disclaimer-wrapper">
      <div class="disclaimer-container">
        <div class="disclaimer-content">
        {@html disclaimerIntro}
        </div>
      </div>
    </div>

    <div class="scroll-mt-20" id={privacyID}>
      <div class="privacy-container ">
        <div class="privacy-content">
        {@html privacyIntro}
        </div>
      </div>
    </div>
  </div>
</div>
