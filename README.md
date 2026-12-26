# Task Progress

A BB plugin that shows the current thread's task plan in the **Прогресс** tab. Plans are stored per thread and are managed by the agent through `task_progress_update`; they do not automatically synchronize with Checklist.

For complex work, the agent creates a plan and sends the full updated list whenever the task or its progress changes. The bundled skill and tool instructions describe how to respond to clarifications, reopen completed steps, and record partial results or blockers. These instructions guide agent behavior; the plugin cannot independently understand a conversation or guarantee that an agent calls the tool.

Each new or updated step has a title, estimated percentage, a required description, and an optional status: `pending`, `active`, `blocked`, or `done`. Older plans without descriptions remain readable. Only explicitly active steps animate, including at 0%. Reduced-motion preferences disable animations. Plans stored before statuses were introduced continue to work and do not animate until the agent supplies a status. Completion is displayed only when every step is at 100% and is either explicitly done or has no status (for older plans).

Build with `bb plugin build` and reload the installed plugin with `bb plugin reload task-progress`. A new agent session may be needed to pick up updated tool instructions and schema.

In BB's installed plugin settings, choose **Оформление** to switch between the gradient and standard BB styles. The gradient is the default.
