import { z } from 'zod';

export const stepStatusSchema = z
  .enum(['pending', 'active', 'blocked', 'done', 'skipped'])
  .describe('Current state; use active only while this step is being worked on.');

/**
 * Schema for plans already stored in KV. Older plans may have no description
 * or status, so both stay optional here; new writes are validated by
 * `updatePlanSchema`.
 */
export const storedPlanSchema = z.object({
  title: z.string().trim().min(1).max(200),
  steps: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        percent: z.number().int().min(0).max(100),
        description: z.string().trim().max(500).optional(),
        status: stepStatusSchema.optional(),
      }),
    )
    .min(1)
    .max(50),
});

export const snapshotSchema = storedPlanSchema.extend({
  revision: z.uuid(),
  steps: z.array(storedPlanSchema.shape.steps.element.extend({ id: z.uuid() })).min(1).max(50),
});

export type Snapshot = z.infer<typeof snapshotSchema>;

export const expectedRevision = z.uuid().nullish().describe(
  'Current plan revision. Required to replace or clear an existing plan; omit only when creating the first plan.',
);

const updateStepSchema = z.object({
  title: z.string().trim().min(1).max(200),
  percent: z.number().int().min(0).max(100),
  description: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe('A concise, meaningful description of this step and its current result or blocker.'),
  status: stepStatusSchema,
});

function checkProgress(step: { status?: string; percent: number }, ctx: z.RefinementCtx) {
  const { status, percent } = step;
  if (status === undefined) return; // Legacy steps can still lack a status.
  const path = ['percent'];
  if (status === 'done' && percent !== 100) {
    ctx.addIssue({ code: 'custom', path, message: 'status "done" requires percent 100.' });
  } else if (status !== 'done' && percent === 100) {
    ctx.addIssue({ code: 'custom', path, message: `status "${status}" cannot have percent 100; use status "done".` });
  } else if (status === 'pending' && percent !== 0) {
    ctx.addIssue({ code: 'custom', path, message: 'status "pending" requires percent 0; use "active" or "blocked" for partial progress.' });
  }
}

export const updatePlanSchema = z.object({
  expectedRevision,
  title: storedPlanSchema.shape.title,
  steps: z.array(updateStepSchema.superRefine(checkProgress)).min(1).max(50),
});

export const patchedStepSchema = snapshotSchema.shape.steps.element.superRefine(checkProgress);
const position = z.number().int().min(1).max(50).describe('One-based position after preceding changes.');
const changeSchema = z.union([
  z.strictObject({ action: z.literal('update'), step: position, ...updateStepSchema.partial().shape })
    .refine(({ action, step, ...fields }) => Object.keys(fields).length > 0, 'Specify at least one changed field.'),
  z.strictObject({ action: z.enum(['skip', 'remove', 'reopen']), step: position }),
  z.strictObject({ action: z.literal('move'), step: position, to: position }),
  z.strictObject({ action: z.literal('insert'), step: position, ...updateStepSchema.shape }),
  z.strictObject({ action: z.literal('rename'), title: storedPlanSchema.shape.title }),
]);

export const patchPlanSchema = z.strictObject({
  expectedRevision: z.uuid().describe('Copy the revision from the tab request or latest plan tool result.'),
  changes: z.array(changeSchema).min(1).max(50).describe('Apply in order, all or none. Move uses the final position.'),
});

export type PlanPatch = z.infer<typeof patchPlanSchema>;
