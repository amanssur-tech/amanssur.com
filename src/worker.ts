// Worker entrypoint: keeps Astro's Cloudflare handler while exporting the
// contact Durable Object used for shared mail and abuse-prevention state.
import { handle } from "@astrojs/cloudflare/handler";
import { ContactState } from "./lib/contact/state";

export { ContactState };

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handle(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
