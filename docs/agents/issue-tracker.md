# Issue tracker: GitHub

Repository: `mollehxh/pi-autocomplete-above`. Specs and tasks are GitHub Issues. Use `gh` from this repository and verify the target with `gh repo view --json nameWithOwner` before writing.

## Commands

- Read: `gh issue view <number> --json number,title,body,labels,comments`.
- List: `gh issue list --state open --json number,title,labels`.
- Create: `gh issue create --title "..." --body-file <file>`.
- Comment: `gh issue comment <number> --body-file <file>`.
- Labels: `gh issue edit <number> --add-label "..."`.
- Close: post an evidence comment first, then `gh issue close <number>`; a passing code change alone does not prove unperformed terminal checks.

## Task graph

The spec is the parent issue. Each implementation task is a native sub-issue. Create links using `POST repos/{owner}/{repo}/issues/{parent}/sub_issues` with numeric `sub_issue_id` (the child's database `id`, not its issue number).

Use native dependencies: `POST repos/{owner}/{repo}/issues/{child}/dependencies/blocked_by` with numeric `issue_id` (the blocker's database `id`). If unavailable, use explicit `Blocked by: #...` references in ticket bodies and report the limitation.

A task may start only when every blocker is closed. `ready-for-agent` indicates a specified task, not that dependencies are complete. Assign the issue when claiming it. Keep the parent open until its acceptance criteria are verified.

Each implementer starts with fresh context in its own worktree based on the integration branch. Implementation agents use the operator-selected DeepSeek model; resolve the exact available provider/model identifier before launching. The coordinating session owns requirements, integration, and final verification.

## Authentication

At setup, an invalid `GH_TOKEN` environment variable masked the valid `mollehxh` keyring login. If this persists, run `env -u GH_TOKEN -u GITHUB_TOKEN gh ...` for the individual command. Never print tokens or edit global authentication as a workaround.

## Pull requests as a triage surface

PRs as a request surface: no.
