## The problem

Data is only useful if someone can read it. The same numbers can answer a question at a glance or look impressive and say nothing. Plenty of dashboards are built to look finished rather than to be understood.

I wanted a place to show the other kind. Any dataset, any question, a chart that carries the answer, legible on a desktop or a phone.

## What it does

A growing collection of case studies. Each is a self-contained page with its own chart type and its own question; adding one doesn't touch the rest.

The current set runs from a bar chart comparing counts across cities to a parallel coordinates plot of five air-quality measures: line charts over time, a randomised bar chart that redraws every three seconds, a three-panel view of sales by time of day, and a dumbbell chart that toggles to a bubble scatterplot. One study pairs a misleading chart with its corrected version, because knowing why a chart lies is part of knowing how to draw one.

Every page carries the same shell: English and German, light and dark, with the chosen language kept in a cookie via i18next and layouts responsive from 390 pixels up.

<a href="/images/projects/viz-dashboard/case-studies.webp"><img src="/images/projects/viz-dashboard/case-studies.webp" alt="The case study library: a grid of cards, each with a different chart preview, a description and tags" /></a>

_The library. Each card is a self-contained study; the set grows by adding a route, not by editing the others._

<a href="/images/projects/viz-dashboard/line-chart.webp"><img src="/images/projects/viz-dashboard/line-chart.webp" alt="A line chart of two series over six years, with a legend, a shared y-axis and a marker at every annual value" /></a>

_One of the studies: a line chart over six years, with a legend, a shared y-axis and a marker at each annual value._

## How it is built

D3 draws, React owns the page. The seam is one hook, `useD3`, which takes a render callback, hands it the container, and runs the cleanup before the next render. It waits ten milliseconds first, because React 19 and Framer Motion are still moving the layout when the effect fires, and drawing into a moving container produces charts at the wrong size.

Underneath sit nine renderers in `src/charts`, each a plain function that takes a container and data and owns its SVG. A new chart is a renderer plus a route. The build splits D3 into its own chunk, so the landing page never downloads the charting code.

<figure class="diagram"><a href="/images/projects/viz-dashboard/architecture.svg"><img class="adapts" src="/images/projects/viz-dashboard/architecture.svg" alt="Architecture diagram: a React route renders the case-study shell, calls the useD3 hook, and passes the container and data to one of nine D3 renderers that owns the SVG; bundled JSON datasets feed the renderer." /></a><figcaption>React owns the page and its lifecycle; one D3 renderer owns each SVG.</figcaption></figure>

## Decisions and tradeoffs

**A hand-written hook instead of a chart library.** Recharts or visx would remove the lifecycle work and put their API between me and the SVG — and the SVG is what this project exists to show. The cost is real: I own cleanup, resize and that delay.

**Bundled JSON instead of a backend.** The datasets are small files shipped with the build, which keeps the demo static and the numbers stable enough to screenshot. It also means nothing here proves I can handle a live source or a failure mode.

**One route per study instead of one long page.** One page would have been faster to build and easier to share. Separate routes keep each chart on its own, so a heavy one can't drag the others down.

## Project scope

This dashboard is a demonstration of data-visualization approaches, not a BI product. It has no authentication, no persistence, no live data and no server. Two Playwright smoke tests check that the dashboard loads and the case-study index is reachable; they catch a broken deploy but do not test the charts themselves.
