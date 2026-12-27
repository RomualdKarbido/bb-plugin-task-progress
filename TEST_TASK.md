# Manual test for the Task Progress plugin

This test task covers the full lifecycle of the **Progress** tab: plan creation, live updates, `active`/`blocked`/`skipped`/`done` statuses, reopening steps, completion, clearing and per-thread persistence.

## Setup

1. Create a new thread in this project.
2. Open the **Progress** tab (split view beside the chat works well).
3. Send the agent the prompt below.

## Agent prompt

```text
Build a small learning project in test-sandbox/progress-demo: a JavaScript (ESM) slugify(text) function, a short CLI, and tests using node:test. Create the plan with task_progress_update and use task_progress_patch for subsequent changes. Copy the revision returned from each write.

1. Before starting, create a 4-step plan: "Implement slugify", "Tests", "CLI check", "Documentation". Every step must have a description and status. The first step is active 0%, the rest are pending 0%.
2. Implement slugify. Then update the plan: first step done 100%, second step active 50% with a description of what is already done.
3. Write and run the tests. Update the plan: second step done 100%, third step active.
4. Before checking the CLI, stop and ask me for confirmation. Mark the third step blocked 0% with the description "Waiting for user confirmation", leave the fourth step pending 0%. Wait for my reply.
5. After I say "confirmed", move the third step to active, check the CLI and mark it done 100%. Then work on the documentation: move the fourth step to active, write the README and mark it done 100%.
6. Finish with a short summary. Do not mark a step done or the plan complete until the check has actually been performed.
```

## Test scenario

| # | Action | Expected in the **Progress** tab |
|---|--------|----------------------------------|
| 1 | New thread, no plan yet | Empty state: "Your plan will appear here when the agent starts a complex task." |
| 2 | Agent created the plan | Plan title, 4 tasks, the first step's `active` icon pulses at `0%`, overall progress `0%`, `0 / 4 completed`. All descriptions are expanded by default; collapsing a step is remembered for this thread. Header shows status summary chips. |
| 3 | After implementing `slugify` | First step has a lock in place of its drag handle and a checkmark at `100%`, second is `active 50%`, overall progress is `38%` (average of `100+50+0+0`), `1 / 4 completed`. The update appears without reloading the tab. |
| 4 | Agent paused before CLI | Third step has an orange icon and the prefix "Blocked:", status `blocked 0%`, its description contains "Waiting for user confirmation". The blocked row is tinted orange, and its description is always expanded and cannot be collapsed. Overall progress is `50%`, `2 / 4 completed`. Summary shows `2 done · 1 blocked · 1 pending`; no step is active. |
| 5 | Send the agent: `confirmed` | The blocker clears, the third step becomes `active`, then `done 100%`; overall progress rises, `3 / 4 completed`. |
| 6 | Agent finished documentation | All steps `done 100%`, header shows the "Plan complete" checkmark, overall progress `100%`, `4 / 4 completed`. |
| 7 | Send: `Add support for the --separator option. Reopen the "Tests" step and add a new step "Support --separator".` | The plan updates: "Tests" is no longer `done` (`active`/`blocked` with a percentage `< 100`), a fifth step appears, and overall progress drops below `100%` and stays at `99%` or lower until the work is actually complete. |
| 8 | Switch to another thread and back | The other thread shows the empty state; the original thread keeps its latest plan state. |
| 9 | Reload the BB window (`Cmd+R`) | The plan and its descriptions remain in place (KV persistence). |
| 10 | Click **Clear** and confirm | The plan disappears and the empty state is shown. Other tabs/windows for the same thread also lose the plan. |
| 11 | Ask the agent: `The task is cancelled, clear the plan` | The agent calls `task_progress_clear`; the tab shows the empty state again. |
| 12 | Switch BB appearance to light mode and back | Gradient theme text and accents are readable in both modes; in plugin settings switch Appearance to Standard BB — colors follow the BB theme. |
| 13 | Enable Reduce Motion in the OS | The active icon pulse and progress bar shimmer animation are disabled. |

## Additional checks

- **Realtime:** keep the **Progress** tab open in split view and ask the agent to update the plan several times — changes should appear without switching threads.
- **Validation:** if the agent sends `done` at `40%`, `active` at `100%`, `pending` at `20%`, or `skipped` at `100%`, the tool call must be rejected by the schema and the plan must remain unchanged.
- **Step actions:** open the `⋯` menu on a step and choose **Reopen step** on a completed step — the instruction should appear in the chat, and the plan should update after the agent calls `task_progress_patch`. **Skip step** should ask the agent to mark the step `skipped` and keep it in the plan; **Remove step** should ask the agent to remove it completely.
- **Multiple plans:** create plans in two different threads — they must not overwrite each other.
- **Load failure:** temporarily stop the BB server and open the **Progress** tab; "Failed to load plan" should appear with a **Retry** button. After starting the server, the button should load the plan.

## Regression scenarios

- Check the tool log for a single patch that finishes one step and starts another. Confirm that no unchanged steps appear in the arguments.
- Try a patch containing a valid edit followed by an invalid one. Verify that neither the plan nor its revision changes.

- Open Clear, then update the plan from another window. Verify the prompt closes. A stale confirmation must leave the new plan intact.
- Drag the third of three identically titled steps to the first position. Verify one request with source 3, final position 1 and the current revision. Check the preview and the agent's confirmed order.
- Drag near the bottom of a long list and check auto-scroll. Press Escape or release outside the panel. Verify no request is sent. Repeat with a plan update during the drag.
- Focus the grip, press Space, then End and Enter. Verify a single request to move to the last position. Check that completed steps have no grip.
- Remove the only pending step and check that the agent calls `task_progress_clear` with the supplied revision.
- Skip all steps and check for **All steps skipped** without a completion mark or overall percentage.
- Collapse a description, clear the plan through the agent, and recreate it with the same titles. Descriptions should start expanded.

Delete `test-sandbox/` after testing — it is listed in `.gitignore`.
