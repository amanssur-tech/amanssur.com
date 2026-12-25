import type { Lang } from "./lib/i18n";
import type { Runtime } from "@astrojs/cloudflare";

declare global {
  namespace App {
    interface Locals extends Runtime {
      // Middleware resolves it for every page request before rendering.
      lang: Lang;
    }
  }
}
