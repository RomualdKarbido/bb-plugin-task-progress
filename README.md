# Task Progress

A BB plugin that shows the current thread's task plan in the **Progress** tab. Plans are stored per thread and are independent of Checklist.

For complex work or when asked for a plan, the agent creates the plan with `task_progress_update`. The same tool can replace a substantially revised plan. For progress updates and small edits the agent sends only the changes with `task_progress_patch`. The plugin relies on the agent to report progress and apply requests.

Each step has a title, estimated percentage, required description, and required status:

- `pending` — not started, requires `0%`;
- `active` — currently underway, `0–99%`;
- `blocked` — progress is prevented, `0–99%`;
- `skipped` — intentionally not required, `0–99%`, kept in the plan and excluded from progress/completion;
- `done` — the step objective was actually achieved, requires `100%`.

The schema rejects contradictory status and percentage combinations. Older plans without descriptions or statuses remain readable. A completed plan requires at least one non-skipped step, with every non-skipped step at `100%` and either `done` or no status. When every step is skipped, the tab shows **All steps skipped** without a completion mark. Only explicitly active steps animate, including at `0%`; `prefers-reduced-motion` disables animations. All descriptions start expanded by default, and the tab remembers per-thread collapse choices. `blocked` descriptions always stay expanded. The plan header stays visible while scrolling a long plan. If the thread stops while a step is active, that step shows a paused icon until work resumes.

Drag the six-dot handle on a non-completed step to move it to any position. A line marks the insertion point. Hold near an edge to scroll. With the handle focused, use Space or Enter to pick up a step, arrow keys or Home/End to choose the position, and Space or Enter to drop. Escape cancels the move. Dropping sends one request to the agent. The header marks the order as a preview until the plan updates. If confirmation takes longer than 15 seconds, the tab refreshes the saved order.

Depending on status, the `⋯` menu offers **Skip step**, **Remove step**, and **Reopen step** / **Resume step** / **Restore step**. **Skip step** asks the agent to mark the step `skipped` and keep it in the plan, while **Remove step** asks the agent to omit it completely. The tab reports whether the request was sent or queued and briefly disables the selected row’s menu to prevent repeat clicks. The agent applies the request with `task_progress_patch`. Reopen and Restore return the step to pending at 0%. Resume switches a blocked step to active at its previous percentage. The stored description remains until explicitly edited. Removing the only step asks the agent to stop that work and call `task_progress_clear`. If the thread is running, the message steers the current turn when supported; if it is idle, it starts a turn.

Clear a plan with the `task_progress_clear` tool or the **Clear** button in the tab. A thread's plan is deleted from storage when the thread is deleted. If realtime disconnects while the tab is open, the plan is reloaded after reconnection.

### Incremental updates

A write returns a new revision. The agent copies it into `expectedRevision` on the next patch. Replacing an existing plan with `task_progress_update` or clearing it with `task_progress_clear` also requires the current `expectedRevision`; only creating the first plan may omit it. For example, to finish one step and start the next in one operation, the agent calls `task_progress_patch` with a payload like this.

```json
{
  "expectedRevision": "b661ab1c-f6f4-4dcf-93f1-8c74816381a8",
  "changes": [
    {"action":"update","step":1,"status":"done","percent":100,"description":"Implementation complete."},
    {"action":"update","step":2,"status":"active","percent":0}
  ]
}
```

A batch contains 1–50 operations. Positions are one-based and refer to the order after preceding operations. Each operation must produce a valid state. If any operation fails, nothing is saved. Successful batches produce one notification, and the response contains the aggregate progress and new revision. The tab still reads the saved plan after notification.

| Action | Fields |
| --- | --- |
| `update` | `step` and only the changed fields from `title`, `description`, `status`, `percent` |
| `insert` | `step` for the new position and all four step fields |
| `move` | `step` and the final position `to` |
| `skip`, `remove`, `reopen` | `step` |
| `rename` | New plan `title` |

If the agent needs the current revision or step numbers, `task_progress_get` returns the numbered plan. Descriptions are optional via `includeDescriptions`. The tab supplies exact arguments with the revision for each request and omits the step text. The server rejects stale requests. Retry stale tab actions from the refreshed tab. Reload old tabs and start a fresh agent session if the new tools are unavailable.

### Preferences and development

The tab stores collapsed step IDs locally. It purges old title-based preferences and entries older than 30 days when the panel opens. Loading an empty plan removes its local preferences. After this upgrade, previously collapsed descriptions start expanded.

In the installed plugin settings, choose **Appearance** to switch between the gradient and standard BB styles. The gradient adapts to BB's light and dark modes; the standard style follows the current BB theme colors.

For development use Node.js 22.18+ and run `npm ci`. Build with `npm run build` (or `bb plugin build`) and reload the installed plugin with `bb plugin reload task-progress`. A new agent session may be needed to pick up updated tool instructions and schema. Checks: `npm run check` and `npm test`.
