Track a task plan beside the conversation in the thread's **Прогресс** tab.

Agents create and update a plan with `task_progress_update`. Each new or updated step includes a description and estimated percentage, and can have a status. Steps actively being worked on are animated; the animation respects reduced-motion preferences. Existing plans without descriptions or statuses remain readable.

Plans are stored per thread. They are managed by the agent and do not automatically synchronize with Checklist.
