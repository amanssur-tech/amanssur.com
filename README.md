# amanssur.com

Personal website, portfolio, and contact hub of **Amanullah Manssur**.

## ✨ Overview

amanssur.com is my central place on the web where I present myself as an **IT solutions consultant**, show selected projects, and make it easy for businesses and recruiters to contact me.

## 📸 Preview

<img width="1920" height="1080" alt="Website Preview" src="https://github.com/user-attachments/assets/6a3bd5dc-6555-4dbe-92ea-9d86a741ff24" />

## 🌍 Who is this site for?

- Businesses that need **web, cloud, or automation solutions**
- Recruiters who want to quickly **scan my profile and CV**
- People who are curious about my **tech stack, projects, and workflows**

## 🧱 Tech stack

Non fluffy version, just the essentials:

- **Astro**: Handles routing, layouts, HTML, and meta data.
- **Svelte**: Powers interactive bits like forms and UI components.
- **Tailwind CSS**: Utility first styling for fast, consistent layouts.
- **Cloudflare Workers**: hosts the rendered pages, static assets and the contact endpoint; the only publish path (Workers Builds from Git).
- **Local worker harnesses**: scripts under `/workers` for local testing, not part of the deploy.

## 💡 Key features

- **Bilingual site (EN / DE)** with clean URLs and language aware navigation.
- **Portfolio and CV section** that highlights my background, skills, and experience.
- **Downloadable CV** in multiple variants, optimized for sharing and printing.
- **Contact form** with validation and a human friendly design.
- **Service and automation scripts** under `/workers` for local mail handling.

_(Some of these features are work in progress, the repository evolves together with my CV and portfolio.)_

## 📂 Repository structure

- **`/public`**: Static assets
  - Images, favicons, fonts
  - CV PDFs and other downloadable documents
- **`/src`**: Main application code
  - **`pages`**: Route level pages (Home, CV, Legal, etc.)
  - **`components`**: Reusable UI parts (navigation, footer, contact form, etc.)
  - **`wrappers`**: Layout and page wrappers
  - **`lib`**: Shared utilities such as translations and validation helpers
- **`/workers`**: Local worker harnesses and integration scripts, never shipped with the site

### Worker harnesses

`pnpm dev:worker` runs `workers/mail-queue.ts` through `workers/wrangler.jsonc`, which supplies a
throwaway `MAIL_QUEUE` KV binding. `retry-pending` and `push:notion` are Node
scripts and read their credentials from the shell environment. `use AI` is opt-in via
`USE_AI=true`. Nothing here publishes the site; Cloudflare Workers builds from the Git repository.

## 🧷 Toolchain pins

- **Node `24.24.0`** in `.nvmrc`; this is the file the Workers Builds image reads. `engines` in
  `package.json` documents the same line.
- **pnpm `12.29.0`** in `packageManager`; Workers Builds installs it through Corepack.

**Revisit by December 2027.** Node 24 gets security fixes until 30 Apr 2028; pnpm 12 has no
announced end of support. Then move Node to 26 (or 28, if LTS) once the Workers Builds image
ships it. Node 25 and later no longer bundle Corepack, which is how Workers Builds honours
`packageManager`, and pnpm to 13 once it is stable. Tracked as `I074` in `.local/scheduled.md`.

## 🚀 Local development

```bash
# install dependencies
pnpm install

# start dev server
pnpm run dev

# build for production
pnpm run build

# preview the built site in the Workers runtime
pnpm run preview
```

## 🎨 Brand and assets

All logos, icons, photos, and branding elements in this repository were created by **Amanullah Manssur**.

They are **not** open for reuse. You may not copy, redistribute, or reuse them in other projects without my explicit permission, even if you fork this repository.

## 🔗 Live site

The live version of this project is available at:

👉 **<https://amanssur.com>**

## 📬 Contact

The easiest way to reach me is through the contact form on the site:

👉 **<https://amanssur.com/#contact>**

You can also find my other links and contact channels directly on the homepage.
