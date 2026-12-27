<script lang="ts">
  import {
    CONTACT_LIMITS,
    CONTACT_REASONS,
    MESSAGE_COUNTER_THRESHOLD,
    type ContactFieldErrorCode,
    type ContactFieldErrors,
    type ContactFieldName,
    type ContactReason,
  } from '../../../lib/contact/form-contract';
  import type { Lang, TranslationSchema } from '../../../lib/i18n';

  const reasonLabelKeys: Record<ContactReason, keyof TranslationSchema['contact']['form']> = {
    recruitment: 'reasonRecruitment',
    collaboration: 'reasonCollaboration',
    speaking: 'reasonEvent',
    interview: 'reasonInterview',
    other: 'reasonOther',
  };

  export let form: TranslationSchema['contact']['form'];
  export let fieldErrors: ContactFieldErrors;
  export let messageLength: number;
  export let lang: Lang;

  let reason = '';

  function fieldErrorText(field: ContactFieldName): string {
    const code: ContactFieldErrorCode | undefined = fieldErrors[field];
    return code ? form.fieldErrors[code] : '';
  }

  function formatCount(value: number): string {
    return new Intl.NumberFormat(lang === 'fa-AF' ? 'fa-AF' : lang).format(value);
  }
</script>

<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
  <div class="contact-field relative text-start">
    <label for="firstName" class="contact-field-label text-gray-500 dark:text-gray-400">{form.firstName}</label>
    <input
      id="firstName"
      name="firstName"
      autocomplete="given-name"
      autocapitalize="words"
      maxlength={CONTACT_LIMITS.firstName}
      type="text"
      placeholder={form.firstName}
      class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500"
      aria-invalid={fieldErrors.firstName ? 'true' : undefined}
      aria-describedby={fieldErrors.firstName ? 'firstName-error' : undefined}
      required
    />
    {#if fieldErrors.firstName}
      <p id="firstName-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('firstName')}</p>
    {/if}
  </div>
  <div class="contact-field relative text-start">
    <label for="lastName" class="contact-field-label text-gray-500 dark:text-gray-400">{form.lastName}</label>
    <input
      id="lastName"
      name="lastName"
      autocomplete="family-name"
      autocapitalize="words"
      maxlength={CONTACT_LIMITS.lastName}
      type="text"
      placeholder={form.lastName}
      class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500"
      aria-invalid={fieldErrors.lastName ? 'true' : undefined}
      aria-describedby={fieldErrors.lastName ? 'lastName-error' : undefined}
      required
    />
    {#if fieldErrors.lastName}
      <p id="lastName-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('lastName')}</p>
    {/if}
  </div>
</div>

<!-- Technical values stay dir="ltr"; the Dari placeholder follows the form's RTL reading direction. -->
<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
  <div class="contact-field relative text-start">
    <label for="email" class="contact-field-label text-gray-500 dark:text-gray-400">{form.email}</label>
    <input
      id="email"
      name="email"
      autocomplete="email"
      type="email"
      dir="ltr"
      maxlength={CONTACT_LIMITS.email}
      placeholder={form.email}
      class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500 {lang === 'fa-AF' ? 'placeholder:text-right placeholder:[unicode-bidi:plaintext]' : ''}"
      aria-invalid={fieldErrors.email ? 'true' : undefined}
      aria-describedby={fieldErrors.email ? 'email-error' : undefined}
      required
    />
    {#if fieldErrors.email}
      <p id="email-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('email')}</p>
    {/if}
  </div>
  <div class="contact-field relative text-start">
    <label for="phone" class="contact-field-label text-gray-500 dark:text-gray-400">{form.phone}</label>
    <input
      id="phone"
      name="phone"
      autocomplete="tel"
      dir="ltr"
      maxlength={CONTACT_LIMITS.phone}
      type="tel"
      inputmode="tel"
      placeholder={form.phone}
      class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500 {lang === 'fa-AF' ? 'placeholder:text-right placeholder:[unicode-bidi:plaintext]' : ''}"
      aria-invalid={fieldErrors.phone ? 'true' : undefined}
      aria-describedby={fieldErrors.phone ? 'phone-error' : undefined}
    />
    {#if fieldErrors.phone}
      <p id="phone-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('phone')}</p>
    {/if}
  </div>
</div>

<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
  <div class="contact-field relative text-start">
    <label for="company" class="contact-field-label text-gray-500 dark:text-gray-400">{form.company}</label>
    <input
      id="company"
      name="company"
      autocomplete="organization"
      maxlength={CONTACT_LIMITS.company}
      type="text"
      placeholder={form.company}
      class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500"
      aria-invalid={fieldErrors.company ? 'true' : undefined}
      aria-describedby={fieldErrors.company ? 'company-error' : undefined}
    />
    {#if fieldErrors.company}
      <p id="company-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('company')}</p>
    {/if}
  </div>
  <div class="contact-field relative text-start">
    <label for="website" class="contact-field-label text-gray-500 dark:text-gray-400">{form.website}</label>
    <input
      id="website"
      name="website"
      autocomplete="url"
      dir="ltr"
      maxlength={CONTACT_LIMITS.website}
      type="url"
      inputmode="url"
      placeholder={form.website}
      class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500 {lang === 'fa-AF' ? 'placeholder:text-right placeholder:[unicode-bidi:plaintext]' : ''}"
      aria-invalid={fieldErrors.website ? 'true' : undefined}
      aria-describedby={fieldErrors.website ? 'website-error' : undefined}
      on:blur={(e) => {
        let v = e.currentTarget.value.trim();
        if (v && !/^https?:\/\//i.test(v)) {
          e.currentTarget.value = 'https://' + v;
        }
      }}
    />
    {#if fieldErrors.website}
      <p id="website-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('website')}</p>
    {/if}
  </div>
</div>

<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
  <div class="contact-field contact-field-select relative text-start {reason ? 'contact-field-select-raised' : ''}">
    <label for="reason" class="contact-field-label text-gray-500 dark:text-gray-400 {reason ? 'contact-field-label-raised' : ''}">{form.reason}</label>
    <select
      id="reason"
      name="reason"
      bind:value={reason}
      class="w-full px-3 rounded bg-white text-gray-800 dark:bg-black/60 dark:text-gray-200 aria-invalid:ring-2 aria-invalid:ring-red-500"
      aria-invalid={fieldErrors.reason ? 'true' : undefined}
      aria-describedby={fieldErrors.reason ? 'reason-error' : undefined}
      required
    >
      <option value="" disabled selected hidden>{'\u00A0'}</option>
      {#each CONTACT_REASONS as value}
        <option value={value}>{form[reasonLabelKeys[value]]}</option>
      {/each}
    </select>
    <svg
      class="pointer-events-none absolute inset-e-3 text-gray-500 dark:text-gray-400"
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
    {#if fieldErrors.reason}
      <p id="reason-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('reason')}</p>
    {/if}
  </div>
  {#if reason === 'other'}
    <div class="contact-field relative text-start">
      <label for="subject" class="contact-field-label text-gray-500 dark:text-gray-400">{form.subject}</label>
      <input
        id="subject"
        name="subject"
        autocomplete="off"
        maxlength={CONTACT_LIMITS.subject}
        type="text"
        placeholder={form.subject}
        class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500"
        aria-invalid={fieldErrors.subject ? 'true' : undefined}
        aria-describedby={fieldErrors.subject ? 'subject-error' : undefined}
        required
      />
      {#if fieldErrors.subject}
        <p id="subject-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('subject')}</p>
      {/if}
    </div>
  {:else}
    <noscript>
      <div class="contact-field relative text-start">
        <label for="subject" class="contact-field-label text-gray-500 dark:text-gray-400">{form.subject}</label>
        <input
          id="subject"
          name="subject"
          autocomplete="off"
          maxlength={CONTACT_LIMITS.subject}
          type="text"
          placeholder={form.subject}
          class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent"
        />
      </div>
    </noscript>
  {/if}
</div>

<div class="contact-field relative text-start">
  <label for="message" class="contact-field-label text-gray-500 dark:text-gray-400">{form.message}</label>
  <textarea
    id="message"
    name="message"
    autocomplete="on"
    spellcheck="true"
    maxlength={CONTACT_LIMITS.message}
    placeholder={form.message}
    class="w-full px-3 pt-5 pb-1 rounded bg-white text-gray-800 dark:bg-black/60 dark:text-gray-200 placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500"
    aria-invalid={fieldErrors.message ? 'true' : undefined}
    aria-describedby={fieldErrors.message ? 'message-error' : messageLength >= MESSAGE_COUNTER_THRESHOLD ? 'message-counter' : undefined}
    rows="4"
    required
  ></textarea>
  {#if fieldErrors.message}
    <p id="message-error" class="mt-1 text-start text-xs text-red-500">{fieldErrorText('message')}</p>
  {/if}
  {#if messageLength >= MESSAGE_COUNTER_THRESHOLD}
    <p id="message-counter" class="absolute top-full inset-e-0 leading-4 text-xs tabular-nums text-gray-500 dark:text-gray-400">{formatCount(messageLength)} / {formatCount(CONTACT_LIMITS.message)}</p>
  {/if}
</div>
