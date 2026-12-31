# Beyond the Register

Personal engineering notebook by Minjun Jung — silicon, embedded software, computer architecture, and validation.

**Published site:** https://banapp.github.io/

## Development

```bash
npm ci
npm run dev
npm run build
```

## Publishing

Write public-only Markdown in `src/content/posts/`. A file such as `cache-coherency.md` becomes `/notes/cache-coherency/` when published.

```yaml
---
title: "Example note"
description: "One-line summary of the note."
date: "2026-12-24"
topic: "architecture"
tags: ["cache", "memory"]
draft: true
---
```

Available topic IDs: `silicon`, `architecture`, `embedded`, `operating-systems`, `debugging`, `ai-hardware`, and `meta`. Set `draft: false` only when ready. New commits to main trigger the GitHub Pages workflow.

**Privacy:** the repository is public. A draft flag only hides a page from the built site; it does not make source files private. Keep raw notes and any unfinished or sensitive material outside this repository (the ignored local `private-notes/` and `drafts/` directories can be used for personal, non-employer materials). Never upload confidential company material.

Technical articles should be reviewed for accuracy, validated example code, and citations to public sources. Include original diagrams where useful. LinkedIn sharing is manual via the post page's share link; the RSS feed can be used for syndication.

Note numbers are category-local and follow the reading order in `src/lib/posts.ts`. Append each new published slug to its topic's `readingOrder` list without renumbering earlier notes. Unlisted notes sort after the listed entries by publication date and slug. Existing article URLs stay unchanged.
