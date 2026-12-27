Track the agent's task plan and progress beside the conversation in the **Progress** tab.

Agents create and update a plan with `task_progress_update`. Each step includes a description, an estimated percentage and a status; the status must match the percentage (`pending` — `0%`, `active`/`blocked`/`skipped` — `0–99%`, `done` — `100%`). Skipped steps stay visible in the plan but are excluded from progress and completion. Steps actively being worked on animate and respect `prefers-reduced-motion`. Existing plans without descriptions or statuses remain readable.

Plans are stored per thread and are removed when the thread is deleted or through `task_progress_clear` / the **Clear** button. They are managed by the agent and do not automatically synchronize with Checklist.
