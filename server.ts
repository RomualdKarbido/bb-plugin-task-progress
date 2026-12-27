import { defineRpcContract, type BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';
import { storedPlanSchema, updatePlanSchema } from './lib/plan.js';
import { buildPlanSummary, type Plan, type PlanUpdate } from './lib/progress.js';

const threadIdSchema = z.string().trim().min(1).max(200);
const threadInput = z.object({ threadId: threadIdSchema });
const planChangeActionSchema = z.enum(['skip', 'remove', 'move_up', 'move_down', 'reopen']);
const planChangeInput = z.object({
  threadId: threadIdSchema,
  action: planChangeActionSchema,
  stepIndex: z.number().int().min(0).max(50),
  stepTitle: z.string().trim().min(1).max(200),
});

export const rpcContract = defineRpcContract({
  get_plan: {
    input: threadInput,
    output: z.object({ plan: storedPlanSchema.nullable() }),
  },
  clear_plan: {
    input: threadInput,
    output: z.object({ ok: z.literal(true) }),
  },
  request_plan_change: {
    input: planChangeInput,
    output: z.object({ ok: z.literal(true) }),
  },
});

export default function plugin(bb: BbPluginApi) {
  bb.settings.define({
    theme: {
      type: 'select',
      label: 'Appearance',
      description: 'Appearance of the Progress tab.',
      options: ['gradient', 'standard'],
      experimental_optionLabels: { gradient: 'Gradient', standard: 'Standard BB' },
      default: 'gradient',
    },
  });

  const key = (threadId: string) => `plan:${threadId}`;

  const readPlan = async (threadId: string): Promise<Plan | null> => {
    const raw = await bb.storage.kv.get<unknown>(key(threadId));
    if (raw == null) return null;
    const parsed = storedPlanSchema.safeParse(raw);
    if (!parsed.success) {
      bb.log.warn(`Ignoring invalid task plan for thread ${threadId}: ${parsed.error.message}`);
      return null;
    }
    return parsed.data;
  };

  const clearPlan = async (threadId: string) => {
    await bb.storage.kv.delete(key(threadId));
    bb.realtime.publish('task-progress-changed', { threadId });
  };

  const requestPlanChange = async (input: z.infer<typeof planChangeInput>) => {
    const plan = await readPlan(input.threadId);
    if (!plan) throw new Error('No task plan exists for this thread.');
    const step = plan.steps[input.stepIndex];
    if (!step || step.title !== input.stepTitle) {
      throw new Error('The task plan changed. Refresh the tab and try again.');
    }

    let instruction: string;
    if (input.action === 'skip') {
      instruction = `[Task Progress] The user requested a plan change from the Progress tab: mark step ${input.stepIndex + 1} "${step.title}" as skipped (keep it in the plan and do not perform it). Update the plan with task_progress_update.`;
    } else if (input.action === 'remove') {
      instruction = `[Task Progress] The user requested a plan change from the Progress tab: remove step ${input.stepIndex + 1} "${step.title}" from the task plan and do not perform it. Keep all other steps and statuses unchanged, and update the plan with task_progress_update.`;
    } else if (input.action === 'move_up') {
      const previous = plan.steps[input.stepIndex - 1];
      if (!previous) throw new Error('This step is already first.');
      instruction = `[Task Progress] The user requested a plan change from the Progress tab: move step "${step.title}" up, before "${previous.title}". Keep all other steps and statuses unchanged, and update the plan with task_progress_update.`;
    } else if (input.action === 'move_down') {
      const next = plan.steps[input.stepIndex + 1];
      if (!next) throw new Error('This step is already last.');
      instruction = `[Task Progress] The user requested a plan change from the Progress tab: move step "${step.title}" down, after "${next.title}". Keep all other steps and statuses unchanged, and update the plan with task_progress_update.`;
    } else if (step.status === 'skipped') {
      instruction = `[Task Progress] The user requested a plan change from the Progress tab: restore step ${input.stepIndex + 1} "${step.title}" from skipped to pending (or active if work resumes). Keep all other steps and statuses unchanged, and update the plan with task_progress_update.`;
    } else {
      instruction = `[Task Progress] The user requested a plan change from the Progress tab: reopen step ${input.stepIndex + 1} "${step.title}" and mark it active (or pending if work has not started). Keep all other steps and statuses unchanged, and update the plan with task_progress_update.`;
    }

    await bb.sdk.threads.send({
      threadId: input.threadId,
      input: [{ type: 'text', text: instruction, mentions: [] }],
      mode: 'steer-if-active',
    });
    return { ok: true as const };
  };

  bb.rpc.register(rpcContract, {
    get_plan: async ({ threadId }) => ({ plan: await readPlan(threadId) }),
    clear_plan: async ({ threadId }) => {
      await clearPlan(threadId);
      return { ok: true as const };
    },
    request_plan_change: input => requestPlanChange(input),
  });

  // A soft-deleted thread's plan is no longer reachable from the UI; clean it up.
  bb.events.on('thread.deleted', async ({ thread }) => {
    await clearPlan(thread.id);
  });

  bb.agents.registerTool({
    name: 'task_progress_update',
    description:
      'Create or replace the current thread task plan. Use when the user asks for a plan or roadmap, or to show/update the plan in the Progress tab. Send the entire current plan, including descriptions, percentages and current step statuses.',
    instructions:
      'For complex work, create a plan before starting. When the user asks for a plan, a roadmap, or to show or update the plan in the Progress tab, call task_progress_update with the complete plan even if execution has not started yet; do not keep a requested plan only in chat. Use a small number of meaningful milestones, not individual commands or minor actions. During work within a milestone, update the active step’s estimated percentage when meaningful progress occurs; avoid updates for every minor action or tiny percentage change. Keep other steps unchanged unless their status, scope or progress actually changes. On every substantive user clarification, reassess the plan and update it when its scope, status or meaningful progress changes. Continue the existing plan for the same task; replace it for a distinct new task. Send the complete plan on every update, including description and status for every step. Step rules: pending means not started and requires 0%; active and blocked allow 0–99%; skipped means intentionally not required (keep it in the plan) and allows 0–99%; done requires 100%. Update promptly when a milestone is completed, a significant blocker appears or clears, or work moves to another milestone. Before pausing for user input, approval, or an external event, mark completed work done and describe any remaining wait separately; update when work resumes. Do not leave a step active after work on it stops. Mark only work currently underway as active, even at 0%; use pending, blocked or done for other steps. Set 100 and done only when the step objective was actually achieved. Do not mark the entire plan complete while requested work remains incomplete or unverified. Describe partial results and blockers accurately; do not treat an attempted check as a successful verification. Do not infer completion from an elapsed attempt. If the task is cancelled or the plan is no longer relevant, call task_progress_clear. This plan is independent of Checklist.',
    parameters: updatePlanSchema,
    presentation: {
      label: { pending: 'Updating plan', completed: 'Updated plan' },
    },
    async execute(input, { threadId, signal }) {
      if (!threadId) throw new Error('A thread is required');
      if (signal.aborted) throw new Error('Task plan update was cancelled');
      await bb.storage.kv.set(key(threadId), input);
      bb.realtime.publish('task-progress-changed', { threadId });
      return buildPlanSummary(input as PlanUpdate);
    },
  });

  bb.agents.registerTool({
    name: 'task_progress_clear',
    description: 'Clear the current thread task plan when the task is cancelled or the plan is no longer relevant.',
    parameters: z.object({}),
    presentation: {
      label: { pending: 'Clearing plan', completed: 'Cleared plan' },
    },
    async execute(_input, { threadId, signal }) {
      if (!threadId) throw new Error('A thread is required');
      if (signal.aborted) throw new Error('Task plan cleanup was cancelled');
      await clearPlan(threadId);
      return 'Task plan cleared.';
    },
  });
}
