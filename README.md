# amanssur.com

[![Amanullah Manssur | Solutions Engineer | Enterprise SaaS, Data and Technical Pre-Sales](.github/assets/readme-banner.webp)](https://amanssur.com/)

The personal website and engineering portfolio of **Amanullah Manssur**, a Solutions Engineer working at the intersection of technical consulting, enterprise SaaS, software development and business systems integration.

Built to showcase practical work, share technical insights and make it easy to connect. The website itself is an engineering project, with an emphasis on maintainability, performance and a thoughtful user experience.

**[Visit the website](https://amanssur.com/)** · [Projects](https://amanssur.com/projects) · [Articles](https://amanssur.com/articles) · [CV](https://amanssur.com/cv) · [Contact](https://amanssur.com/#contact)

## What you'll find

| Section                                   | Description                                                                                                    |
| :---------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| [Projects](https://amanssur.com/projects) | Selected engineering projects and case studies covering software, integrations, data workflows and automation. |
| [Articles](https://amanssur.com/articles) | Technical writing on software, AI, engineering and related topics.                                             |
| [CV](https://amanssur.com/cv)             | Professional experience, skills and downloadable CVs in English, German and Persian, with and without a photo. |
| [Contact](https://amanssur.com/#contact)  | A purpose-built contact experience for professional opportunities, collaborations and inquiries.               |

## Engineering highlights

- **Server-rendered architecture:** Astro handles routing, metadata and HTML rendering, while Svelte powers page-level UI and client-side interactions.
- **Internationalization:** English, German and Persian navigation, interface, project and legal content, with right-to-left layout support. Articles retain their original publication language.
- **Responsive, adaptive design:** layouts for desktop and mobile, system-aware light and dark themes, and reduced-motion support.
- **Content-driven publishing:** Markdown collections and structured metadata power projects and articles. Markdown is rendered server-side before content reaches the browser.
- **Optimized media:** responsive image variants, modern WebP assets, appropriate loading priorities and self-hosted fonts.
- **Contact workflow:** server-side input validation, consent handling, abuse prevention, Turnstile verification, notification delivery and a visitor auto-reply. JavaScript is required for the security challenge and form submission.

## Technology stack

| Technology                                                                                                              | Role                                                     |
| :---------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| [Astro 7](https://astro.build/)                                                                                         | Application framework, routing and server-side rendering |
| [Svelte 5](https://svelte.dev/)                                                                                         | UI components, page roots and interactive behavior       |
| [TypeScript](https://www.typescriptlang.org/)                                                                           | Type-safe application and integration code               |
| [Tailwind CSS 4](https://tailwindcss.com/)                                                                              | Responsive styling and design system                     |
| [Markdown-it](https://github.com/markdown-it/markdown-it) · [Zod](https://zod.dev/)                                     | Markdown rendering and schema validation                 |
| [Cloudflare Workers](https://workers.cloudflare.com/) · [Wrangler](https://developers.cloudflare.com/workers/wrangler/) | Runtime, deployment and local Worker tooling             |

### Architecture

```mermaid
flowchart LR
    B[Browser] <--> W[Cloudflare Worker]
    W --> R[Astro routes / SSR]
    C[Markdown content and metadata] --> R
    R --> S[HTML and Svelte UI]
    W --> A[Contact endpoint]
    A --> M[Mail handling]
```

The application is deployed as an Astro server build on Cloudflare Workers. Page rendering and the contact API run in the Worker runtime. Static assets are served alongside the application, while Svelte hydrates page roots in the browser.

Content is validated at build time and rendered on the server; browser JavaScript is reserved for page-level interaction. Each route has one hydration root, so a page ships only the UI and data it needs. The contact form follows the same server-first boundary: input validation, abuse prevention and delivery stay in the API route, while the browser handles progressive enhancement, the security challenge and submission feedback.

## Repository structure

```text
.
├── public/                 # Static assets, fonts, images and CV PDFs
├── scripts/                # Build and maintenance utilities
├── src/
│   ├── components/         # Reusable UI and feature components
│   ├── content/            # Projects, articles, CV and legal content
│   ├── layouts/            # Astro layouts and Svelte page roots
│   ├── lib/                # Rendering, i18n, contact and integration utilities
│   ├── pages/              # Page routes and API endpoints
│   ├── styles/             # Global and page-specific styles
│   └── wrappers/           # Page-level Svelte views
├── astro.config.mjs        # Framework and adapter configuration
└── wrangler.jsonc          # Cloudflare Worker configuration
```

## Local development

Use the Node.js and pnpm versions declared by the repository, then install dependencies:

```sh
pnpm install
pnpm disposable:update
```

`pnpm disposable:update` generates the ignored disposable-domain snapshot that type checks, tests and local development need before the first build.

Common commands:

- `pnpm dev` — start the local development server
- `pnpm check` — run type checks, linting and framework diagnostics
- `pnpm test` — run the test suites
- `pnpm check:content` — validate content links and local assets
- `pnpm build` — create the production build
- `pnpm preview` — serve an existing build
- `pnpm test:e2e` — run browser regression tests against a build
- `pnpm verify` — run formatting, checks, tests, content validation and production build

## Deployment

Production is deployed through **Cloudflare Workers Builds** from the Git repository. The Astro Cloudflare adapter generates the Worker entry point and static asset configuration during the build.

## License

The source code is available under the [MIT License](LICENSE).

The site's logo, imagery, personal branding and other protected assets are **not** covered by the MIT License. They remain the property of Amanullah Manssur and require explicit written permission for reuse. See [LICENSE-ASSETS.md](LICENSE-ASSETS.md) for the applicable terms. Third-party components and [fonts](public/fonts/licenses/NOTICE.txt) retain their respective licenses.

---

Designed and developed by **[Amanullah Manssur](https://amanssur.com/)**.
