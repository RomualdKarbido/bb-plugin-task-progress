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

export const updatePlanSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    steps: z.array(updateStepSchema).min(1).max(50),
  })
  .superRefine((plan, ctx) => {
    plan.steps.forEach((step, index) => {
      const path = ['steps', index, 'percent'];
      if (step.status === 'done' && step.percent !== 100) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: 'status "done" requires percent 100.',
        });
      } else if (step.status !== 'done' && step.percent === 100) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `status "${step.status}" cannot have percent 100; use status "done".`,
        });
      } else if (step.status === 'pending' && step.percent !== 0) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: 'status "pending" requires percent 0; use "active" or "blocked" for partial progress.',
        });
      }
    });
  });
