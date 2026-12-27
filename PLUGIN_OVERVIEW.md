Track the agent's task plan and progress beside the conversation in the **Progress** tab.

Current version: **0.1.7**.

Agents create or replace a plan with `task_progress_update` and send incremental edits with `task_progress_patch`. Each step includes a description, an estimated percentage and a status; the status must match the percentage (`pending` — `0%`, `active`/`blocked`/`skipped` — `0–99%`, `done` — `100%`). Skipped steps stay visible in the plan but are excluded from progress and completion. If every step is skipped, the tab shows **All steps skipped**. Drag an unfinished step by its six-dot handle to request a new position. Step actions use positions and plan revisions to distinguish repeated titles and detect stale requests. Steps actively being worked on animate and respect `prefers-reduced-motion`. Existing plans without descriptions or statuses remain readable.

Plans are stored per thread and are removed when the thread is deleted or through `task_progress_clear` / the **Clear** button. They are managed by the agent and do not automatically synchronize with Checklist.
