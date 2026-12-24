<script lang="ts">
  import { fade } from 'svelte/transition';
  import { getProps, LEGAL_ANCHORS, type Lang } from '../../lib/i18n';
  import { getContext, tick, onMount } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { logDev } from '../../lib/contact/dev-log';
  import {
    CONTACT_LIMITS,
    CONTACT_FIELD_NAMES,
    MESSAGE_COUNTER_THRESHOLD,
    formatRateLimitDuration,
    isContactFieldName,
    type ContactFieldErrorCode,
    type ContactFieldErrors,
    type ContactFieldName,
  } from '../../lib/contact/form-contract';

  const lang = getContext('lang') as Writable<Lang>;
  export let turnstileSiteKey = '';

  type TurnstileWidgetOptions = {
    sitekey: string;
    action: string;
    theme: 'auto' | 'light' | 'dark';
    'response-field': boolean;
    callback: (token: string) => void;
    'expired-callback': () => void;
    'error-callback': () => void;
  };

  type TurnstileApi = {
    render: (container: HTMLElement, options: TurnstileWidgetOptions) => string;
    reset: (widgetId?: string) => void;
    remove?: (widgetId: string) => void;
  };

  const turnstileWindow = () => window as Window & { turnstile?: TurnstileApi };
  const turnstileScriptId = 'cf-turnstile-script';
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
  let reason = '';
  let submissionId = '';
  let messageLength = 0;
  let turnstileContainer: HTMLDivElement | null = null;
  let turnstileWidgetId: string | null = null;
  let turnstileToken = '';
  let turnstileScriptError = false;
  let turnstileVerificationError = false;
  let turnstileMountRequested = false;

  const FIELD_ORDER: readonly ContactFieldName[] = CONTACT_FIELD_NAMES;

  function loadTurnstileScript(): Promise<TurnstileApi> {
    const current = turnstileWindow().turnstile;
    if (current) return Promise.resolve(current);

    return new Promise((resolve, reject) => {
      const existing = document.getElementById(turnstileScriptId) as HTMLScriptElement | null;
      if (existing?.dataset.state === 'error') {
        reject(new Error('Turnstile unavailable'));
        return;
      }
      if (existing?.dataset.state === 'loaded') {
        const api = turnstileWindow().turnstile;
        if (api) resolve(api);
        else reject(new Error('Turnstile unavailable'));
        return;
      }

      const script = existing ?? document.createElement('script');
      if (!existing) {
        script.id = turnstileScriptId;
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.state = 'loading';
        document.head.appendChild(script);
      }

      const cleanup = () => {
        script.removeEventListener('load', onLoad);
        script.removeEventListener('error', onError);
      };
      const onLoad = () => {
        cleanup();
        script.dataset.state = 'loaded';
        const api = turnstileWindow().turnstile;
        if (api) resolve(api);
        else reject(new Error('Turnstile unavailable'));
      };
      const onError = () => {
        cleanup();
        script.dataset.state = 'error';
        reject(new Error('Turnstile failed to load'));
      };
      script.addEventListener('load', onLoad);
      script.addEventListener('error', onError);
    });
  }

  function teardownTurnstile(): void {
    turnstileToken = '';
    if (turnstileWidgetId) {
      try {
        turnstileWindow().turnstile?.remove?.(turnstileWidgetId);
      } catch {
        // The widget may already be gone when its container unmounted.
      }
      turnstileWidgetId = null;
    }
  }

  async function mountTurnstile(): Promise<void> {
    if (!turnstileSiteKey || !turnstileContainer) return;
    try {
      const api = await loadTurnstileScript();
      if (!turnstileContainer) return;
      turnstileWidgetId = api.render(turnstileContainer, {
        sitekey: turnstileSiteKey,
        action: 'contact',
        theme: 'auto',
        'response-field': false,
        callback: (token) => {
          turnstileToken = token;
          turnstileVerificationError = false;
        },
        'expired-callback': () => {
          turnstileToken = '';
        },
        'error-callback': () => {
          turnstileToken = '';
          turnstileVerificationError = true;
          teardownTurnstile();
        },
      });
    } catch {
      turnstileScriptError = true;
    }
  }

  function ensureTurnstileMounted(): Promise<void> {
    if (!turnstileSiteKey || turnstileMountRequested) return Promise.resolve();
    if (!turnstileContainer) {
      return tick().then(() => {
        if (!turnstileContainer || turnstileMountRequested) return;
        turnstileMountRequested = true;
        return mountTurnstile();
      });
    }
    turnstileMountRequested = true;
    return mountTurnstile();
  }

  async function retryTurnstile(): Promise<void> {
    turnstileVerificationError = false;
    turnstileScriptError = false;
    errorMessage = '';
    teardownTurnstile();
    const existing = document.getElementById(turnstileScriptId) as HTMLScriptElement | null;
    if (existing?.dataset.state === 'error') existing.remove();
    await tick();
    turnstileMountRequested = true;
    await mountTurnstile();
  }

  function resetTurnstile(): void {
    turnstileToken = '';
    if (turnstileWidgetId) turnstileWindow().turnstile?.reset(turnstileWidgetId);
  }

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

  function formatCount(value: number): string {
    return new Intl.NumberFormat(currentLang === 'fa-AF' ? 'fa-AF' : currentLang).format(value);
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
        turnstileVerificationError = true;
        turnstileToken = '';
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
      if (!submitted) {
        if (turnstileVerificationError) teardownTurnstile();
        else resetTurnstile();
      }
    }
  }

  onMount(() => {
    if (!submissionId) submissionId = createSubmissionId();
    const messageEl = formWrapper?.querySelector('textarea[name="message"]');
    messageLength = messageEl instanceof HTMLTextAreaElement ? messageEl.value.length : 0;
    window.addEventListener('pointerdown', dismissContactFieldFocus, true);
    window.addEventListener('click', dismissContactFieldFocus, true);
    let observer: IntersectionObserver | undefined;
    let turnstileObserver: IntersectionObserver | undefined;
    let turnstileFallbackTimer: number | undefined;
    const mountTurnstileNow = () => {
      void ensureTurnstileMounted();
    };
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
      formWrapper.addEventListener('pointerdown', mountTurnstileNow, { passive: true, once: true });
      formWrapper.addEventListener('focusin', mountTurnstileNow, { once: true });
      if (turnstileSiteKey && typeof IntersectionObserver !== 'undefined') {
        turnstileObserver = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) {
                turnstileObserver?.disconnect();
                turnstileObserver = undefined;
                mountTurnstileNow();
                break;
              }
            }
          },
          { rootMargin: '200px' }
        );
        turnstileObserver.observe(formWrapper);
      }
    }
    if (turnstileSiteKey) {
      if (!turnstileObserver) mountTurnstileNow();
      else turnstileFallbackTimer = window.setTimeout(mountTurnstileNow, 800);
    }
    return () => {
      observer?.disconnect();
      turnstileObserver?.disconnect();
      if (turnstileFallbackTimer !== undefined) window.clearTimeout(turnstileFallbackTimer);
      formWrapper?.removeEventListener('pointerdown', mountTurnstileNow);
      formWrapper?.removeEventListener('focusin', mountTurnstileNow);
      window.removeEventListener('pointerdown', dismissContactFieldFocus, true);
      window.removeEventListener('click', dismissContactFieldFocus, true);
      teardownTurnstile();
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
              class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500"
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
              class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500"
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
              class="w-full px-3 pt-5 pb-1 rounded placeholder:text-transparent aria-invalid:ring-2 aria-invalid:ring-red-500"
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
              <option value="recruitment">{form.reasonRecruitment}</option>
              <option value="collaboration">{form.reasonCollaboration}</option>
              <option value="speaking">{form.reasonEvent}</option>
              <option value="interview">{form.reasonInterview}</option>
              <option value="other">{form.reasonOther}</option>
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
            <p id="message-counter" class="contact-field-counter text-xs tabular-nums text-gray-500 dark:text-gray-400">{formatCount(messageLength)} / {formatCount(CONTACT_LIMITS.message)}</p>
          {/if}
        </div>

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

        <input
          type="hidden"
          name="cf-turnstile-response"
          value={turnstileToken}
        />
        {#if turnstileSiteKey && !turnstileScriptError && !turnstileVerificationError}
          <div class="flex justify-center" bind:this={turnstileContainer}></div>
        {:else if turnstileSiteKey}
          <div id="turnstile-error" class="flex flex-col items-center gap-2 text-sm text-red-500" role="alert">
            {#if !errorMessage}<p>{form.verificationFailed}</p>{/if}
            <button
              type="button"
              on:click={retryTurnstile}
              class="px-3 py-1.5 rounded-lg border border-gray-400/60 text-gray-700 hover:bg-gray-100 dark:border-zinc-600 dark:text-gray-200 dark:hover:bg-zinc-800 transition-colors"
            >
              {form.retryVerification}
            </button>
          </div>
        {:else}
          <p id="turnstile-error" class="text-sm text-red-500" role="status">
            {form.verificationFailed}
          </p>
        {/if}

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
