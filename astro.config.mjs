// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import svelte from "@astrojs/svelte";
import mdx from "@astrojs/mdx";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// https://astro.build/config
export default defineConfig({
  output: "server",
  // The site keeps no server-side session; the Cloudflare adapter provisions a
  // session KV namespace whenever the option is omitted or unset.
  session: false,
  // The default JSX whitespace stripping drops the space between inline
  // elements; the HTML-aware mode preserves the rendered spacing.
  compressHTML: true,
  adapter: cloudflare({
    imageService: "cloudflare",
  }),
  integrations: [svelte(), mdx()],
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
        "@/lib": path.resolve(__dirname, "./src/lib"),
      },
    },
    build: {
      // Lightning CSS drops vendor prefixes unless the supported browser floor
      // is declared.
      cssTarget: [
        "chrome111",
        "edge111",
        "firefox114",
        "safari16.4",
        "ios16.4",
      ],
    },
    server: {
      host: true,
      allowedHosts: ["theola-unmappable-yousef.ngrok-free.dev"],
    },
  },
});
