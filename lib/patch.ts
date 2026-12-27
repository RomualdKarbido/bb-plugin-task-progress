import { randomUUID } from 'node:crypto';
import { patchedStepSchema, type PlanPatch, type Snapshot } from './plan.js';
import { availableActions, getStepState, type PlanChangeAction } from './progress.js';

export function checkStepAction(steps: Snapshot['steps'], action: PlanChangeAction, index: number, target?: number) {
  const step = steps[index];
  if (!step || !availableActions(step, steps.length)[action]) {
    throw new Error('This action is unavailable for the selected step.');
  }
  if (action === 'move' && (target === undefined || target < 0 || target >= steps.length || target === index)) {
    throw new Error('Choose a different position in the current plan.');
  }
  return step;
}

// Each position refers to the result of the preceding operation. Never mutate the saved snapshot.
export function applyChanges(plan: Snapshot, changes: PlanPatch['changes']): Snapshot {
  const steps = [...plan.steps];
  let title = plan.title;
  for (const change of changes) {
    if (change.action === 'rename') {
      title = change.title;
      continue;
    }
    const index = change.step - 1;
    if (change.action === 'insert') {
      if (index > steps.length || steps.length === 50) throw new Error('Invalid insertion position or plan is full.');
      const { action, step, ...fields } = change;
      steps.splice(index, 0, patchedStepSchema.parse({ ...fields, id: randomUUID() }));
      continue;
    }
    if (change.action === 'update') {
      if (!steps[index]) throw new Error(`Step ${change.step} does not exist.`);
      const { action, step, ...fields } = change;
      steps[index] = patchedStepSchema.parse({ ...steps[index], ...fields });
      continue;
    }

    const current = checkStepAction(steps, change.action, index, change.action === 'move' ? change.to - 1 : undefined);
    switch (change.action) {
      case 'move':
        steps.splice(index, 1);
        steps.splice(change.to - 1, 0, current);
        break;
      case 'remove':
        if (steps.length === 1) throw new Error('Use task_progress_clear with the current revision to remove the last step.');
        steps.splice(index, 1);
        break;
      case 'skip':
        steps[index] = patchedStepSchema.parse({ ...current, status: 'skipped' });
        break;
      case 'reopen':
        steps[index] = patchedStepSchema.parse(getStepState(current) === 'blocked'
          ? { ...current, status: 'active' }
          : { ...current, status: 'pending', percent: 0 });
        break;
    }
  }
  return { title, steps, revision: randomUUID() };
}
