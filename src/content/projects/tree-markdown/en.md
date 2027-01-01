## Why it exists

A directory tree in a document is usually a fenced code block. It looks right in the editor and breaks on the way out: a PDF export sets the box-drawing characters in another font or drops them, tabs and spaces disagree about depth, and pasting the tree into a ticket quietly loses a level.

A fenced block carries no structure. It's text that happens to look like a tree.

I wanted one parser that reads the tree once and gives every output the same structure, so the preview, the HTML and the PDF are the same tree.

## What it does

A fenced `tree` block goes in, an AST comes out: every node has a name, a type and children. Everything after that is a renderer.

The HTML renderer turns folders into native `<details>` and `<summary>` elements, so the tree collapses in any browser and any preview that allows HTML, with no JavaScript. Mermaid and plain text cover the places that won't take HTML.

The CLI drives Pandoc: `tmd notes.md --to pdf -o notes.pdf` preprocesses the file, applies two stylesheets, and hands the result to Pandoc and WeasyPrint.

<figure class="diagram"><a href="/images/projects/tree-markdown/architecture.svg"><img class="adapts" src="/images/projects/tree-markdown/architecture.svg" alt="Architecture diagram: a fenced tree block enters the parser, which produces one AST; separate renderers turn that AST into native collapsible HTML, Mermaid, plain text and a Pandoc/WeasyPrint PDF pipeline." /></a><figcaption>Parse once: one AST feeds every renderer, from collapsible HTML to PDF.</figcaption></figure>

<a href="/images/projects/tree-markdown/render.webp"><img src="/images/projects/tree-markdown/render.webp" alt="A rendered tree: folders in blue with disclosure arrows, files underneath, dashed indentation guides" /></a>

_The parser rendering its own source tree. Folders are `<details>` elements: they open and close without a line of JavaScript._

<a href="/images/projects/tree-markdown/pdf.webp"><img src="/images/projects/tree-markdown/pdf.webp" alt="The same tree after export to PDF: title, rendered tree, and document typography" /></a>

_The same block after `tmd --to pdf`. The arrows are decoration here, because a PDF doesn't collapse._

## Interfaces

- CLI: `tmd` (preprocess, preview, export)
- Library API: `parseTreeBlock`, `renderHTML`, `renderMermaid`, `renderText`
- Plugins: remark and markdown-it
- VS Code extension: `vscode-tree-markdown`

## Decisions and tradeoffs

**An AST instead of a string transform.** A regex swapping box-drawing characters for `<ul>` and `<li>` works until a tree has odd indentation, an empty folder, or a name starting with a dash. Parsing first means the renderers never guess.

**Strict and tolerant modes.** Real trees get damaged in transit, so tolerant mode repairs the indentation it can infer. Strict mode treats a skipped level or an empty label as an error, because in a docs pipeline a silently repaired tree is worse than a failed build. Tolerant is the default; strict is for CI.

**Native `<details>` instead of a script.** A JavaScript tree could remember open folders, search, animate — and would stop working in a PDF, a static export and half the previews people use. The native element collapses for free and survives every export. You lose persistence and can barely style the marker.

**A second parser inside the VS Code extension.** The extension runs in a WebView with no module system and no access to the installed package, so it carries its own copy in one browser script. Two implementations to keep in sync — a real cost, paid once to stay dependency-free.

## Project scope

This is a parser and renderer toolkit, not a file-explorer component. It works only with the tree text written in a document: it does not read the filesystem, know what a file is, or assign icons or colours by file type. The tests cover the parser — seven cases around connectors, indentation and file-or-folder heuristics — and do not cover the renderers' visual output.

## Links

<ul>
  <li><a href="https://github.com/amanssur-tech/tree-markdown-parser" target="_blank" rel="noopener">GitHub</a></li>
  <li><a href="https://github.com/amanssur-tech/tree-markdown-parser/tree/main/vscode" target="_blank" rel="noopener">VS Code extension source</a></li>
  <li><a href="https://www.npmjs.com/package/tree-markdown-parser" target="_blank" rel="noopener">npm package</a></li>
  <li><a href="https://marketplace.visualstudio.com/items?itemName=amanssur.vscode-tree-markdown" target="_blank" rel="noopener">Marketplace</a></li>
</ul>
