// eslint.config.js
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import sveltePlugin from "eslint-plugin-svelte";
import svelteParser from "svelte-eslint-parser";
import * as astroParser from "astro-eslint-parser";
import astroPlugin from "eslint-plugin-astro";
import globals from "globals";
import unusedImports from "eslint-plugin-unused-imports";

export default [
  {
    // worker-configuration.d.ts is emitted by `wrangler types`; linting it only
    // produces noise from directives the generator copies in.
    ignores: [
      "node_modules/**",
      "dist/**",
      ".astro/**",
      "**/.wrangler/**",
      "worker-configuration.d.ts",
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    // Node scripts and the root config files only: an .mjs file has no ambient
    // globals, so `console`, `URL` and friends would otherwise trip no-undef.
    // Browser-side .js must not get node globals, or a stray `process` lints clean.
    files: ["*.{js,mjs,cjs}", "scripts/**/*.{js,mjs}", ".local/**/*.{js,mjs}"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },

  {
    files: ["**/*.svelte"],
    languageOptions: {
      parser: svelteParser,
      parserOptions: {
        parser: tseslint.parser,
        // Svelte type checking belongs to svelte-check. Attaching parserOptions.project
        // here would make ESLint require .svelte files in a TypeScript project that
        // TypeScript cannot include, producing parsing diagnostics in the editor.
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      svelte: sveltePlugin,
    },
    rules: {
      ...sveltePlugin.configs.recommended.rules,
      // Reactive declarations overwrite these defaults before the template
      // reads them, which the core rule mistakes for a dead assignment.
      "no-useless-assignment": "off",
    },
  },

  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: "./tsconfig.json",
      },
    },
    plugins: {
      "unused-imports": unusedImports,
    },
    rules: {
      "unused-imports/no-unused-imports": "error",
    },
  },

  {
    files: ["**/*.astro"],
    languageOptions: {
      parser: astroParser,
      parserOptions: {
        parser: tseslint.parser,
        project: null,
      },
    },
    plugins: { astro: astroPlugin },
    rules: {
      ...astroPlugin.configs.recommended.rules,
    },
  },
];
