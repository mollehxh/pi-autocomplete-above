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

## Completion cycle

An implementer report is a handoff, not completion. The coordinating session finishes each task in this order:

1. Review the report and read the full diff against the issue's acceptance criteria. A report summary is not a review.
2. Fix the findings, directly or with a follow-up task, and re-run the affected checks.
3. Merge the latest integration branch tip into the task branch, then merge the task branch into the integration branch. Keep conflicts inside the issue's scope.
4. Run the integration checks on the merged tip: `npm run check`, and `npm ci` first when dependencies or the lockfile changed. For user-visible behavior, also run `npm run preview` and record what was observed.
5. Post an evidence comment on the issue: the commands run, their results, and every check not performed, such as live terminal verification, remote CI runs, or other platforms.
6. Close the issue once the acceptance criteria are verified and the evidence comment exists.
7. Start the next unblocked task: an open, specified task whose blockers are all closed. Re-check the blockers before assigning it.

Pushing a branch, opening or merging a remote pull request, publishing a package, and changing repository visibility need operator authorization; local integration and issue bookkeeping do not.

## Authentication

At setup, an invalid `GH_TOKEN` environment variable masked the valid `mollehxh` keyring login. If this persists, run `env -u GH_TOKEN -u GITHUB_TOKEN gh ...` for the individual command. Never print tokens or edit global authentication as a workaround.

## Pull requests as a triage surface

PRs as a request surface: no.
