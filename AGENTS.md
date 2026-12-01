# Pi Autocomplete Above

A standalone Pi extension. Work from the approved GitHub spec and assigned ticket; keep implementation decisions subordinate to their acceptance criteria.

## Agent skills

### Issue tracker

Specs and tasks live in GitHub Issues for `mollehxh/pi-autocomplete-above`. Read `docs/agents/issue-tracker.md` before reading, creating, claiming, or closing work.

### Triage labels

Use the five standard role labels. See `docs/agents/triage-labels.md` when labelling an issue.

### Domain docs

Single-context project. Before naming concepts or exploring implementation, follow `docs/agents/domain.md`.

## Implementation

- Before changing Pi integration, read the installed Pi extension, TUI, and package documentation and inspect the relevant host APIs. Record supported versions and private-API assumptions in the implementation report.
- Preserve native autocomplete behavior except for its placement and its effect on layout. An overlay must not move the prompt or transcript. Keep third-party UI packages optional and use native behavior when integration is unsupported.
- If implementing the approved behavior requires a product compromise, stop and ask the coordinating session before changing scope.
- Test at the user-approved boundary: the extension running with the real Pi editor and renderer. Use red-green slices. Supplement automated tests with actual terminal verification; distinguish performed checks from unperformed checks.
- Use Conventional Commits in English. Stage explicit paths, keep each commit coherent, and run relevant checks before committing. Push, publish, and change repository visibility only when the operator authorizes that action.
