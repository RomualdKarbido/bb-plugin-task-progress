---
name: task-progress
description: Show and maintain a task plan with estimated progress in the thread's Прогресс tab.
---

The plugin setting `theme` selects `gradient` (default) or `standard` BB styling. It can be changed in the installed plugin settings or with `bb plugin config task-progress set theme standard`.

For complex multi-step work, call `task_progress_update` before starting. Send the complete current plan on every update, including a concise description, percentage and status for each step.

Use a small number of meaningful milestones, not a step for every command or minor action. During work within a milestone, update the active step's estimated percentage when meaningful progress occurs; avoid updates for every minor action or tiny percentage change. Keep other steps unchanged unless their status, scope or progress actually changes.

When the user substantially clarifies or changes the task, reassess and update the plan immediately, before continuing work. Add, remove or revise steps; reopen previously completed work if the revised goal requires it. Continue the existing plan for the same task and replace it for a distinct new task. Keep the plan current as work proceeds and at the end of the task. This plan is independent of Checklist.

Update promptly when a milestone is completed, a significant blocker appears or clears, or work moves to another milestone. Before pausing for user input, approval, or an external event, mark completed work done and describe the remaining wait separately. Update again when work resumes. Do not leave a step active after work on it stops.

Use `active` only for work currently underway (including work at 0%), `pending` for work not started, `blocked` when progress is prevented, and `done` only when the step objective has actually been achieved. Percentages are estimates. Set a step to 100 only when its objective is complete, and do not mark the entire plan complete while requested work remains incomplete or unverified. In descriptions, state meaningful partial results, limitations and blockers. An attempted verification is not a successful verification.
