<script lang="ts">
  import { fade } from 'svelte/transition';
  import { getProps, LEGAL_ANCHORS, type Lang } from '../../../lib/i18n';
  import { tick, onMount } from 'svelte';
  import { logDev } from '../../../lib/contact/dev-log';
  import {
    CONTACT_LIMITS,
    CONTACT_FIELD_NAMES,
    formatRateLimitDuration,
    isContactFieldName,
    type ContactFieldErrorCode,
    type ContactFieldErrors,
    type ContactFieldName,
  } from '../../../lib/contact/form-contract';
  import ContactFields from './ContactFields.svelte';
  import ContactTurnstile from './ContactTurnstile.svelte';
  import { getLanguageStore } from '../../../lib/lang-context';

  const lang = getLanguageStore();
  export let turnstileSiteKey = '';

  const defaultContact = getProps('en', 'contact');
  let heading = defaultContact.heading;
  let paragraph = defaultContact.paragraph;
  let form = defaultContact.form;
  let currentLang: Lang = 'en';
  let privacyHref = `/legal#${LEGAL_ANCHORS.en.privacy}`;

  $: currentLang = $lang;
  $: privacyHref = `/legal#${LEGAL_ANCHORS[$lang].privacy}`;

  $: {
    const content = getProps(currentLang, 'contact');
    heading = content.heading;
    paragraph = content.paragraph;
    form = content.form;
  }

  let submitted = false;
  let errorMessage = '';
  let fieldErrors: ContactFieldErrors = {};
  let isLoading = false;
  let successEl: HTMLDivElement | null = null;
  let submissionId = '';
  let messageLength = 0;

  let turnstileToken = '';
  let turnstileComponent: {
    resetChallenge: () => void;
    failVerification: () => void;
  } | null = null;

  const FIELD_ORDER: readonly ContactFieldName[] = CONTACT_FIELD_NAMES;

  function createSubmissionId(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  let formWrapper: HTMLDivElement | null = null;
  let hasPulsed = false;

  function isFormField(el: Element | null): el is HTMLElement {
    if (!(el instanceof HTMLElement)) return false;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    if (el instanceof HTMLInputElement) {
      return !['hidden', 'button', 'submit', 'reset', 'image'].includes(el.type);
    }
    return el.isContentEditable;
  }

  function dismissContactFieldFocus(event: Event): void {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return;
    if (!formWrapper?.contains(active) || !isFormField(active)) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target === active || (target && active.contains(target))) return;
    // Tapping another field lets the browser move focus directly, keeping the
    // keyboard open for the next input. Any other tap resigns the field.
    if (isFormField(target)) return;
    active.blur();
  }

  function fieldErrorText(field: ContactFieldName): string {
    const code: ContactFieldErrorCode | undefined = fieldErrors[field];
    return code ? form.fieldErrors[code] : '';
  }

  function clearFieldError(field: ContactFieldName): void {
    if (!fieldErrors[field]) return;
    const next = { ...fieldErrors };
    delete next[field];
    fieldErrors = next;
  }

  function focusField(field: ContactFieldName): void {
    const el = formWrapper?.querySelector(`[name="${field}"]`);
    if (el instanceof HTMLElement) el.focus();
  }

  function focusFirstError(errors: ContactFieldErrors): void {
    for (const field of FIELD_ORDER) {
      if (errors[field]) {
        focusField(field);
        return;
      }
    }
  }

  function formValue(formEl: HTMLFormElement, name: string): string {
    const el = formEl.elements.namedItem(name);
    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement
    ) {
      return el.value.trim();
    }
    return '';
  }

  function validateForm(formEl: HTMLFormElement): ContactFieldErrors {
    const errors: ContactFieldErrors = {};

    const firstName = formValue(formEl, 'firstName');
    if (!firstName) errors.firstName = 'required';
    else if (firstName.length > CONTACT_LIMITS.firstName) errors.firstName = 'tooLong';

    const lastName = formValue(formEl, 'lastName');
    if (!lastName) errors.lastName = 'required';
    else if (lastName.length > CONTACT_LIMITS.lastName) errors.lastName = 'tooLong';

    const email = formValue(formEl, 'email');
    if (!email) errors.email = 'required';
    else if (email.length > CONTACT_LIMITS.email) errors.email = 'tooLong';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'invalidEmail';

    const phone = formValue(formEl, 'phone');
    if (phone.length > CONTACT_LIMITS.phone) errors.phone = 'tooLong';

    const company = formValue(formEl, 'company');
    if (company.length > CONTACT_LIMITS.company) errors.company = 'tooLong';

    const website = formValue(formEl, 'website');
    if (website.length > CONTACT_LIMITS.website) errors.website = 'tooLong';

    const reasonValue = formValue(formEl, 'reason');
    const reasons = ['recruitment', 'collaboration', 'speaking', 'interview', 'other'];
    if (!reasonValue || !reasons.includes(reasonValue)) {
      errors.reason = 'invalidReason';
    } else if (reasonValue === 'other') {
      const subject = formValue(formEl, 'subject');
      if (!subject) errors.subject = 'required';
      else if (subject.length > CONTACT_LIMITS.subject) errors.subject = 'tooLong';
    }

    const message = formValue(formEl, 'message');
    if (!message) errors.message = 'required';
    else if (message.length > CONTACT_LIMITS.message) errors.message = 'tooLong';

    const consent = formEl.elements.namedItem('consent');
    if (!(consent instanceof HTMLInputElement) || !consent.checked) {
      errors.consent = 'consentRequired';
    }

    return errors;
  }

  function handleFormInput(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement && target.name === 'message') {
      messageLength = target.value.length;
    }
    if (
      !(target instanceof HTMLInputElement) &&
      !(target instanceof HTMLTextAreaElement) &&
      !(target instanceof HTMLSelectElement)
    ) {
      return;
    }
    const field = target.name === 'subject' ? 'subject' : target.name;
    if (isContactFieldName(field)) clearFieldError(field);
  }


  async function readJsonObject(res: Response): Promise<Record<string, unknown> | null> {
    try {
      const value: unknown = await res.json();
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      return null;
    }
    return null;
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    const formEl = e.target as HTMLFormElement;

    for (const el of Array.from(formEl.elements) as Array<HTMLInputElement | HTMLTextAreaElement | Element>) {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        el.value = el.value.trim();
      }
    }
    const messageEl = formEl.elements.namedItem('message');
    if (messageEl instanceof HTMLTextAreaElement) messageLength = messageEl.value.length;

    const clientErrors = validateForm(formEl);
    if (Object.keys(clientErrors).length > 0) {
      fieldErrors = clientErrors;
      errorMessage = '';
      focusFirstError(clientErrors);
      return;
    }
    fieldErrors = {};

    if (!turnstileToken) {
      errorMessage = form.verificationRequired;
      return;
    }
    errorMessage = '';
    isLoading = true;

    const formData = new FormData(formEl);
    const formDataObj = Object.fromEntries(formData) as Record<string, unknown>;
    const loggableFormData = { ...formDataObj };
    delete loggableFormData['cf-turnstile-response'];
    delete loggableFormData.contactGuard;
    logDev('[ContactForm] Submitting data', loggableFormData);

    const start = performance.now();

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        body: formData,
        headers: { Accept: 'application/json' }
      });

      const duration = Math.round(performance.now() - start);

      if (res.ok) {
        logDev('[ContactForm] Submission successful', loggableFormData, duration);
        submitted = true;
        formEl.reset();
        messageLength = 0;
        fieldErrors = {};
        errorMessage = '';
        submissionId = createSubmissionId();
        await tick();
        successEl?.focus();
      } else if (res.status === 429) {
        const payload = await readJsonObject(res);
        const retryAfter = Number(payload?.retryAfter ?? res.headers.get('retry-after') ?? 0);
        errorMessage = retryAfter > 0 ? formatRateLimitDuration(retryAfter, form) : form.rateLimit;
        logDev('[ContactForm] Rate limit hit', loggableFormData, duration);
      } else if (res.status === 400) {
        const payload = await readJsonObject(res);
        const errors = payload?.errors;
        if (errors && typeof errors === 'object' && !Array.isArray(errors)) {
          fieldErrors = errors as ContactFieldErrors;
          errorMessage = '';
          focusFirstError(fieldErrors);
        } else {
          errorMessage = typeof payload?.message === 'string' ? payload.message : form.invalid;
        }
        logDev('[ContactForm] Validation failed', loggableFormData, duration);
      } else if (res.status === 403) {
        logDev('[ContactForm] Verification failed', loggableFormData, duration);
        errorMessage = '';
        turnstileComponent?.failVerification();
      } else {
        const msg = await res.text();
        logDev('[ContactForm] Server returned error', { ...loggableFormData, serverMsg: msg }, duration);
        errorMessage = msg || form.error;
      }
    } catch (err: unknown) {
      const duration = Math.round(performance.now() - start);
      logDev('[ContactForm] Submit failed', { ...loggableFormData, error: String(err) }, duration);
      errorMessage = form.error;
    } finally {
      isLoading = false;
      if (!submitted) turnstileComponent?.resetChallenge();
    }
  }

  function handleTurnstileToken(value: string): void {
    turnstileToken = value;
  }

  function handleTurnstileRetry(): void {
    errorMessage = '';
  }

  onMount(() => {
    if (!submissionId) submissionId = createSubmissionId();
    const messageEl = formWrapper?.querySelector('textarea[name="message"]');
    messageLength = messageEl instanceof HTMLTextAreaElement ? messageEl.value.length : 0;
    window.addEventListener('pointerdown', dismissContactFieldFocus, true);
    window.addEventListener('click', dismissContactFieldFocus, true);
    let observer: IntersectionObserver | undefined;
    if (formWrapper) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!hasPulsed && entry.isIntersecting && entry.intersectionRatio >= 0.8) {
              formWrapper?.classList.add('animate-pulse-once');
              hasPulsed = true;
            }
          }
        },
        { threshold: .88 }
      );
      observer.observe(formWrapper);
    }
    return () => {
      observer?.disconnect();
      window.removeEventListener('pointerdown', dismissContactFieldFocus, true);
      window.removeEventListener('click', dismissContactFieldFocus, true);
    };
  });
</script>

<section id="contact" class="py-20 px-4 sm:px-6 max-w-2xl mx-auto text-center">
  <h2 class="text-4xl font-bold mb-6">{heading}</h2>
  <p class="text-lg text-gray-700 dark:text-gray-300 mb-10">{paragraph}</p>

  <div bind:this={formWrapper} class="bg-slate-200 dark:bg-gray-900 p-4 sm:p-6 rounded-xl shadow-md dark:shadow-zinc-400/20 border border-gray-200 dark:border-zinc-700/25"
    style="animation-duration: .8s; animation-delay: 400ms;">
    {#if !submitted}
      {#if errorMessage}
        <p id="contact-error" class="text-red-500 font-medium mb-2" transition:fade aria-live="polite"> {errorMessage} </p>
      {/if}

      <form
        method="POST"
        action="/api/contact"
        on:submit={handleSubmit}
        on:input={handleFormInput}
        on:change={handleFormInput}
        novalidate
        class="space-y-4"
        transition:fade
        aria-describedby={errorMessage ? 'contact-error' : undefined}
        aria-busy={isLoading}
      >
        <ContactFields {form} {fieldErrors} {messageLength} lang={currentLang} />

        <input
          type="hidden"
          name="lang"
          value="{$lang}"
        />
        <input
          type="hidden"
          name="submissionId"
          value={submissionId}
        />
        <input
          type="text"
          name="contactGuard"
          tabindex="-1"
          autocomplete="off"
          class="hidden"
          aria-hidden="true"
        />

        <div class="text-start">
          <div class="flex items-center gap-2">
            <input
              id="consent"
              name="consent"
              type="checkbox"
              class="w-4 h-4 aria-invalid:ring-2 aria-invalid:ring-red-500"
              aria-invalid={fieldErrors.consent ? 'true' : undefined}
              aria-describedby={fieldErrors.consent ? 'consent-error' : undefined}
              required
            />
            <label for="consent" class="text-sm text-gray-600 dark:text-gray-400">
              {form.consent1}
              <a href={privacyHref} target="_blank" class="underline hover:text-gray-900 active:text-black focus-visible:text-gray-800 dark:hover:text-gray-200 dark:focus-visible:text-gray-200 hover:scale-101 focus-visible:scale-101 active:scale-99">
                {form.privacy}</a>
              {form.consent2}
            </label>
          </div>
          {#if fieldErrors.consent}
            <p id="consent-error" class="mt-1 text-xs text-red-500">{fieldErrorText('consent')}</p>
          {/if}
        </div>

        <ContactTurnstile
          bind:this={turnstileComponent}
          {turnstileSiteKey}
          {form}
          {errorMessage}
          observeTarget={formWrapper}
          onTokenChange={handleTurnstileToken}
          onRetry={handleTurnstileRetry}
        />

        <noscript>
          <p class="text-sm text-red-500" role="note">{form.enableJavaScript}</p>
        </noscript>

        <button type="submit" disabled={isLoading || !turnstileToken} aria-disabled={isLoading || !turnstileToken} class="px-6 py-3 rounded-xl font-medium transition-colors cursor-pointer
         shadow-md hover:shadow-lg shadow-gray-700/20 bg-black text-white hover:bg-black/80 active:bg-black/70 dark:bg-gray-700/80 dark:hover:bg-gray-600/80 dark:active:bg-gray-700/80">
        {isLoading ? form.sending : form.submit}
        </button>
      </form>
    {:else}
      <div
        class="text-center text-green-500 font-semibold text-xl"
        transition:fade
        aria-live="polite"
        tabindex="-1"
        bind:this={successEl}
      >
        {form.success}
      </div>
    {/if}
  </div>
</section>
