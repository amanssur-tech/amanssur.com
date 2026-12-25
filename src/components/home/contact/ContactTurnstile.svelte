<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { TranslationSchema } from '../../../lib/i18n';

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

  export let turnstileSiteKey = '';
  export let form: TranslationSchema['contact']['form'];
  export let errorMessage = '';
  export let observeTarget: HTMLElement | null = null;
  export let onTokenChange: (token: string) => void = () => {};
  export let onRetry: () => void = () => {};

  let token = '';
  let turnstileContainer: HTMLDivElement | null = null;
  let turnstileWidgetId: string | null = null;
  let turnstileScriptError = false;
  let turnstileVerificationError = false;
  let turnstileMountRequested = false;
  let mounted = false;
  let observedTarget: HTMLElement | null = null;
  let turnstileObserver: IntersectionObserver | undefined;
  let fallbackTimer: number | undefined;

  function setToken(value: string): void {
    token = value;
    onTokenChange(value);
  }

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
    setToken('');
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
        callback: (nextToken) => {
          setToken(nextToken);
          turnstileVerificationError = false;
        },
        'expired-callback': () => {
          setToken('');
        },
        'error-callback': () => {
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
    onRetry();
    turnstileVerificationError = false;
    turnstileScriptError = false;
    teardownTurnstile();
    const existing = document.getElementById(turnstileScriptId) as HTMLScriptElement | null;
    if (existing?.dataset.state === 'error') existing.remove();
    await tick();
    turnstileMountRequested = true;
    await mountTurnstile();
  }

  export function resetChallenge(): void {
    setToken('');
    if (turnstileWidgetId) turnstileWindow().turnstile?.reset(turnstileWidgetId);
  }

  export function failVerification(): void {
    turnstileVerificationError = true;
    teardownTurnstile();
  }

  const mountTurnstileNow = () => {
    void ensureTurnstileMounted();
  };

  function attachLazyTriggers(target: HTMLElement): void {
    target.addEventListener('pointerdown', mountTurnstileNow, { passive: true, once: true });
    target.addEventListener('focusin', mountTurnstileNow, { once: true });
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
      turnstileObserver.observe(target);
    }
    if (turnstileSiteKey) {
      if (!turnstileObserver) mountTurnstileNow();
      else fallbackTimer = window.setTimeout(mountTurnstileNow, 800);
    }
  }

  function detachLazyTriggers(target: HTMLElement): void {
    target.removeEventListener('pointerdown', mountTurnstileNow);
    target.removeEventListener('focusin', mountTurnstileNow);
    turnstileObserver?.disconnect();
    turnstileObserver = undefined;
    if (fallbackTimer !== undefined) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = undefined;
    }
  }

  $: if (mounted && observeTarget !== observedTarget) {
    if (observedTarget) detachLazyTriggers(observedTarget);
    observedTarget = observeTarget;
    if (observedTarget) attachLazyTriggers(observedTarget);
  }

  onMount(() => {
    mounted = true;
    return () => {
      mounted = false;
      if (observedTarget) {
        detachLazyTriggers(observedTarget);
        observedTarget = null;
      }
      teardownTurnstile();
    };
  });
</script>

<input type="hidden" name="cf-turnstile-response" value={token} />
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
