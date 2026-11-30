---
title: Ayumad.me
slug: ayumad-me
summary: A personal site that treats projects, field notes, gear, and experiments as one navigable system.
stage: deployed
status_note: Live · public site
year: 2026
stack: React, TypeScript, Vite, Motion, Markdown
order: 4
featured: true
live_url: https://ayumad.me/
live_label: Visit site
source_url: https://github.com/Ayumad/ayumad.me
source_label: Source on GitHub
---

## Problem

The site started as a collection of pages that knew about one another only through navigation labels. Projects were thin records, the “now” material repeated information, and a reader could not tell whether a link represented a shipped tool, an active experiment, or an idea. The design language was strong, but the information model was not carrying its weight.

## Approach

Ayumad.me is built as a personal operating map. The home page introduces the person and the current signal; Projects explains the work; Journal holds edited field notes; Gear records the hardware context; About provides background and contact. The site keeps the visual system restrained—dark surfaces, cyan/lime signals, monospace labels, and motion that yields to reduced-motion preferences—so content remains the focus.

## Architecture and workflow

The app is a React/Vite single-page site with clean routes. Journal and project articles are Markdown-backed and parsed into typed content at build time. Shared layout components handle navigation, metadata, theme, renderer choice, and responsive behavior. The ASCII renderer is a visual layer, not a second source of truth: pages still work as semantic HTML with keyboard and touch access.

Projects now use explicit lifecycle stages and full-card links. That makes the list scannable while keeping each article available for the decisions and lessons behind a build. Public contact links are sourced from the About content, and production deploys are verified from the published site rather than inferred from a local build.

## Important decisions

Content ownership lives close to the content. A typed parser can reject malformed frontmatter or duplicate slugs before a deploy. Clean redirects preserve old bookmarks. The site also applies a privacy screen: private vault details, credentials, addresses, and collaborator-only work stay out of public articles even when they informed the writing.

## Current result

The site is live at [ayumad.me](https://ayumad.me/), with public Projects, Journal, Gear, About, and Renderer routes. The current portfolio is organized into deployed, in-progress, and planned work, and the article pages expose a compact facts area plus relevant internal, live, and source links.

## Lessons

A portfolio is a product with editorial infrastructure. A polished card cannot compensate for ambiguous status or a dead route. Typed content, canonical links, and a short privacy checklist create more trust than another decorative section.

## Next steps

Future work will continue to improve article depth, renderer performance, and publishing checks as new builds earn a public outcome. The architecture is intentionally ready for that growth without reintroducing duplicate project records.
