import { defineRpcContract, type BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';

const step = z.object({ title: z.string().trim().min(1).max(200), percent: z.number().int().min(0).max(100), description: z.string().trim().max(500).optional(), status: z.enum(['pending', 'active', 'blocked', 'done']).optional().describe('Current state; use active only while this step is being worked on.') });
const plan = z.object({ title: z.string().trim().min(1).max(200), steps: z.array(step).min(1).max(50) });
const updatePlan = plan.extend({ steps: z.array(step.extend({ description: z.string().trim().min(1).max(500).describe('A concise, meaningful description of this step and its current result or blocker.') })).min(1).max(50) });
export const rpcContract = defineRpcContract({
  get_plan: { input: z.object({ threadId: z.string().min(1) }), output: z.object({ plan: plan.nullable() }) },
});
export default function plugin(bb: BbPluginApi) {
  bb.settings.define({
    theme: { type: 'select', label: 'Оформление', options: ['gradient', 'standard'], experimental_optionLabels: { gradient: 'Градиент', standard: 'Стандартная BB' }, default: 'gradient' },
  });
  const key = (threadId: string) => `plan:${threadId}`;
  bb.rpc.register(rpcContract, { get_plan: async ({ threadId }) => ({ plan: (await bb.storage.kv.get<z.infer<typeof plan>>(key(threadId))) ?? null }) });
  bb.agents.registerTool({
    name: 'task_progress_update',
    description: 'Create or replace the current thread task plan. Send the entire current plan, including descriptions, percentages and current step statuses.',
    instructions: 'For complex work, create a plan before starting. Use a small number of meaningful milestones, not individual commands or minor actions. During work within a milestone, update the active step’s estimated percentage when meaningful progress occurs; avoid updates for every minor action or tiny percentage change. Keep other steps unchanged unless their status, scope or progress actually changes. On every substantive user clarification, reassess the plan and update it when its scope, status or meaningful progress changes. Continue the existing plan for the same task; replace it for a distinct new task. Send the complete plan on every update. Update promptly when a milestone is completed, a significant blocker appears or clears, or work moves to another milestone. Before pausing for user input, approval, or an external event, mark completed work done and describe any remaining wait; update when work resumes. Do not leave a step active after work on it stops. Mark only work currently underway as active, even at 0%; use pending, blocked or done for other steps. Set 100 and done only when the step objective was actually achieved. Do not mark the entire plan complete while requested work remains incomplete or unverified. Describe partial results and blockers accurately; do not treat an attempted check as a successful verification. Do not infer completion from an elapsed attempt. This plan is independent of Checklist.',
    parameters: updatePlan,
    async execute(input, { threadId }) {
      if (!threadId) throw new Error('A thread is required');
      await bb.storage.kv.set(key(threadId), input);
      bb.realtime.publish('task-progress-changed', { threadId });
      return `${Math.round(input.steps.reduce ( (n, s) => n + s.percent, 0) / input.steps.length)}%: ${input.steps.map(s => `${s.title} ${s.percent}%`).join(', ')}`;
    },
  });
}
