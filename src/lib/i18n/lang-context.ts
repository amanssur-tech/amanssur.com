import { getContext, setContext } from "svelte";
import type { Writable } from "svelte/store";
import type { Lang } from "./index";

export type LanguageStore = Writable<Lang>;

// Keep the context key in one place; the string preserves compatibility with
// any existing provider/consumer pair while the helper carries the type.
const LANG_CONTEXT = "lang";

export function setLanguageStore(store: LanguageStore): void {
  setContext(LANG_CONTEXT, store);
}

export function getLanguageStore(): LanguageStore {
  return getContext<LanguageStore>(LANG_CONTEXT);
}
