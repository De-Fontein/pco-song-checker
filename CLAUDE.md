# PCO Song Checker

Chrome and Firefox extension that checks Planning Center Services songs against De Fontein's rules. REQUIREMENTS.md is the spec.

## Rules

- No runtime dependencies, and no Vite or frameworks: the build stays one short Rolldown script, for the extension and the Apps Script mailer.
- `src/rules/` stays free of browser APIs, so a Google Apps Script can reuse it later.
- Every user-facing text goes in `_locales/en/messages.json`.
- Every rule gets a test.
- The extension never blocks or delays saving in PCS.
- The design system (https://claude.ai/artifact/QyiWp4dT2FJmh4oZwB4hjZ) is the source of truth for how the extension and the emails look: `src/tokens.ts` mirrors its tokens.json and `src/ui.css` its components. Change it there first, then here.

## PCS pitfalls

- PCS navigates with Turbo: the body is swapped without a page load, so re-check on `turbo:load`.
- A header with a blank line and no lyrics under it is an intentional empty slide in ProPresenter. Never "fix" it. A blank line between a header and its lyrics is an error (ruleHeaderBlankLine).

## Way of working

- One branch and PR per change. No plans or notes in the repo.
- Test in Firefox (the main browser) and Chromium before opening a PR.
- Read at most one or two named songs from PCS. Ask before scanning the library.
