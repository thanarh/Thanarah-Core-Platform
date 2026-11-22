---
name: Public shell language control
description: Locale switching between public page renderers and the shared header shell.
---

Public pages render page content and a local header, then the shared shell replaces the header with its own navigation and locale menu. Browser tests should operate the shared menu through `data-locale-toggle` and `data-locale-choice`, and wait for the `thanarah:locale-changed` result in the page language/content.

**Why:** A browser-level navigation test found that the visible language control was supplied by the shared shell, not the page renderer’s local selector.

**How to apply:** For public-page browser tests, use the visible shared-shell locale controls and assert the resulting language and page copy rather than relying on renderer-local selectors.
