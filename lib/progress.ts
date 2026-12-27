export type StepStatus = 'pending' | 'active' | 'blocked' | 'done' | 'skipped';

export type PlanStep = {
  title: string;
  percent: number;
  description?: string;
  status?: StepStatus;
};

export type Plan = {
  title: string;
  steps: PlanStep[];
};

export type PlanUpdateStep = PlanStep & {
  description: string;
  status: StepStatus;
};

export type PlanUpdate = {
  title: string;
  steps: PlanUpdateStep[];
};

/** Completion rule shared by the UI and the agent tool response. */
export function isStepComplete(step: PlanStep): boolean {
  return step.percent === 100 && (step.status === undefined || step.status === 'done');
}

/** Effective visual state; legacy plans without a status still read sensibly. */
export function getStepState(step: PlanStep): StepStatus {
  if (step.status === 'skipped') return 'skipped';
  if (isStepComplete(step)) return 'done';
  if (step.status === 'active' || step.status === 'blocked') return step.status;
  // Legacy contradictory record: done with a partial percentage reads as work in progress.
  if (step.status === 'done') return step.percent > 0 ? 'active' : 'pending';
  return 'pending';
}

export const planActions = ['skip', 'remove', 'move', 'reopen'] as const;
export type PlanChangeAction = typeof planActions[number];

export function availableActions(step: PlanStep, count: number): Record<PlanChangeAction, boolean> {
  const state = getStepState(step);
  return {
    skip: state !== 'done' && state !== 'skipped',
    remove: state !== 'done',
    move: state !== 'done' && count > 1,
    reopen: state === 'done' || state === 'blocked' || state === 'skipped',
  };
}

export function getPlanStatusCounts(plan: Plan): Record<StepStatus, number> {
  const counts: Record<StepStatus, number> = { pending: 0, active: 0, blocked: 0, done: 0, skipped: 0 };
  for (const step of plan.steps) counts[getStepState(step)] += 1;
  return counts;
}

export type PlanProgress = {
  complete: boolean;
  percent: number;
  completedSteps: number;
  totalSteps: number;
};

export function getPlanProgress(plan: Plan): PlanProgress {
  const activeSteps = plan.steps.filter(step => getStepState(step) !== 'skipped');
  const totalSteps = activeSteps.length;
  const completedSteps = activeSteps.filter(isStepComplete).length;
  const complete = totalSteps > 0 && completedSteps === totalSteps;
  const percent = complete
    ? 100
    : totalSteps === 0
      ? 0
      : Math.min(99, Math.round(activeSteps.reduce((sum, step) => sum + step.percent, 0) / totalSteps));
  return { complete, percent, completedSteps, totalSteps };
}

export function progressSummary(plan: Plan): string {
  const progress = getPlanProgress(plan);
  const skipped = plan.steps.length - progress.totalSteps;
  if (progress.totalSteps === 0) return `All steps skipped (${skipped}).`;
  const skippedLabel = skipped > 0 ? `, ${skipped} skipped` : '';
  return `${progress.percent}% (${progress.completedSteps}/${progress.totalSteps} done${skippedLabel})`;
}

export function buildPlanSummary(plan: PlanUpdate): string {
  const summary = progressSummary(plan);
  if (plan.steps.every(step => step.status === 'skipped')) return summary;
  const details = plan.steps.map(step => {
    const status = step.status;
    const reason = status === 'blocked' ? ` — ${step.description}` : '';
    return `${step.title}: ${step.percent}% ${status}${reason}`;
  });
  return `${summary}: ${details.join('; ')}`;
}
