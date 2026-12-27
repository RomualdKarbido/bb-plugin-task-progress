---
name: task-progress
description: Show and maintain a task plan with estimated progress in the thread's Progress tab; use when the user asks for a plan or roadmap.
---

The plugin setting `theme` (`Appearance`) selects `gradient` (default) or `standard` BB styling. It can be changed in the installed plugin settings or with `bb plugin config task-progress set theme standard`.

For complex multi-step work, call `task_progress_update` before starting. When the user asks for a plan, a roadmap, or to show or update the plan in the Progress tab, call `task_progress_update` with the complete plan even if execution has not started yet; do not keep a requested plan only in chat. Send the complete current plan on every update, including a concise description, percentage and status for each step.

Use a small number of meaningful milestones, not a step for every command or minor action. During work within a milestone, update the active step's estimated percentage when meaningful progress occurs; avoid updates for every minor action or tiny percentage change. Keep other steps unchanged unless their status, scope or progress actually changes.

Each step must have a status that matches its percentage:

- `pending` — not started, requires `0%`;
- `active` — currently underway, `0–99%`;
- `blocked` — progress is prevented, `0–99%`;
- `skipped` — intentionally not required, `0–99%`; keep it in the plan and do not perform it;
- `done` — the step objective was actually achieved, requires `100%`.

A `skipped` step stays visible in the plan but is excluded from progress and completion. Completing a plan requires every non-skipped step to be `done`. When the user asks to remove a step completely, omit it from the plan instead of using `skipped`.

When the user substantially clarifies or changes the task, reassess and update the plan immediately, before continuing work. Add, remove or revise steps; reopen previously completed work if the revised goal requires it. Continue the existing plan for the same task and replace it for a distinct new task. Keep the plan current as work proceeds and at the end of the task. This plan is independent of Checklist.

Update promptly when a milestone is completed, a significant blocker appears or clears, or work moves to another milestone. Before pausing for user input, approval, or an external event, mark completed work done and describe the remaining wait separately. Update again when work resumes. Do not leave a step active after work on it stops.

Mark only work currently underway as `active`, even at 0%. Set a step to 100% and `done` only when its objective is complete, and do not mark the entire plan complete while requested work remains incomplete or unverified. In descriptions, state meaningful partial results, limitations and blockers. An attempted verification is not a successful verification.

When a task is cancelled or the plan is no longer relevant, call `task_progress_clear` to remove it. The user can also clear the plan from the Progress tab.

The Progress tab also has per-step actions: Skip step (mark as `skipped`, keep in the plan), Remove step (omit from the plan), Move up, Move down, and Reopen/Resume/Restore step. They send you a message starting with `[Task Progress] The user requested a plan change from the Progress tab:`. Treat such a message as a direct user instruction: apply the requested change and call `task_progress_update` with the complete updated plan, preserving all unrelated steps and statuses.
