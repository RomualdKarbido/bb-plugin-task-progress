# Task Progress

A BB plugin that shows the current thread's task plan in the **Progress** tab. Plans are stored per thread and are managed by the agent through `task_progress_update`; they do not automatically synchronize with Checklist.

For complex work — or when the user asks for a plan, a roadmap, or to show/update the plan in the Progress tab — the agent creates a plan and sends the full updated list whenever the task or its progress changes. The bundled skill and tool instructions describe how to respond to clarifications, reopen completed steps, and record partial results or blockers. These instructions guide agent behavior; the plugin cannot independently understand a conversation or guarantee that an agent calls the tool.

Each step has a title, estimated percentage, required description, and required status:

- `pending` — not started, requires `0%`;
- `active` — currently underway, `0–99%`;
- `blocked` — progress is prevented, `0–99%`;
- `skipped` — intentionally not required, `0–99%`, kept in the plan and excluded from progress/completion;
- `done` — the step objective was actually achieved, requires `100%`.

The schema rejects contradictory status and percentage combinations. Older plans without descriptions or statuses remain readable: completion is detected when every non-skipped step is at `100%` and has either `done` or no status. Only explicitly active steps animate, including at `0%`; `prefers-reduced-motion` disables animations. All descriptions start expanded by default, and the tab remembers per-thread collapse choices. `blocked` descriptions always stay expanded. The plan header stays visible while scrolling a long plan. If the thread stops while a step is active, that step shows a paused icon until work resumes.

Each step has a `⋯` actions menu with **Skip step**, **Remove step**, **Move up**, **Move down**, and **Reopen step** / **Resume step** / **Restore step**. **Skip step** asks the agent to mark the step `skipped` and keep it in the plan, while **Remove step** asks the agent to omit it completely. These actions do not edit the stored plan directly; they send a precise instruction to the agent in the thread, and the plan changes when the agent calls `task_progress_update`. If the thread is running, the message steers the current turn when supported; if it is idle, it starts a turn.

Clear a plan with the `task_progress_clear` tool or the **Clear** button in the tab. A thread's plan is deleted from storage when the thread is deleted. If realtime disconnects while the tab is open, the plan is reloaded after reconnection.

In the installed plugin settings, choose **Appearance** to switch between the gradient and standard BB styles. The gradient adapts to BB's light and dark modes; the standard style follows the current BB theme colors.

Build with `npm run build` (or `bb plugin build`) and reload the installed plugin with `bb plugin reload task-progress`. A new agent session may be needed to pick up updated tool instructions and schema. Checks: `npm run check` and `npm test`.
