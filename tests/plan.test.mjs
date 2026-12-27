import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlanSummary,
  getPlanProgress,
  getPlanStatusCounts,
  getStepState,
} from '../lib/progress.ts';

test('progress never rounds an incomplete plan to 100%', () => {
  const plan = {
    title: 'Work',
    steps: [
      { title: 'Done', percent: 100, description: 'Finished.', status: 'done' },
      { title: 'Almost', percent: 99, description: 'One check left.', status: 'active' },
    ],
  };
  assert.deepEqual(getPlanProgress(plan), {
    complete: false,
    percent: 99,
    completedSteps: 1,
    totalSteps: 2,
  });
  assert.match(buildPlanSummary(plan), /^99% \(1\/2 done\): Done: 100% done; Almost: 99% active$/);
});

test('progress reports 100% only when every step is complete', () => {
  const plan = {
    title: 'Work',
    steps: [
      { title: 'A', percent: 100, description: 'Finished.', status: 'done' },
      { title: 'B', percent: 100, description: 'Finished.', status: 'done' },
    ],
  };
  assert.deepEqual(getPlanProgress(plan), {
    complete: true,
    percent: 100,
    completedSteps: 2,
    totalSteps: 2,
  });
});

test('legacy plans without statuses stay readable', () => {
  const steps = [
    { title: 'Old done', percent: 100 },
    { title: 'Old pending', percent: 0 },
  ];
  assert.equal(getStepState(steps[0]), 'done');
  assert.equal(getStepState(steps[1]), 'pending');
  assert.deepEqual(getPlanProgress({ title: 'Legacy', steps }), {
    complete: false,
    percent: 50,
    completedSteps: 1,
    totalSteps: 2,
  });
});

test('contradictory legacy done state does not render as done', () => {
  assert.equal(getStepState({ title: 'Broken legacy', percent: 40, status: 'done' }), 'active');
  assert.equal(getStepState({ title: 'Broken legacy', percent: 0, status: 'done' }), 'pending');
});

test('status counts follow effective step states', () => {
  assert.deepEqual(
    getPlanStatusCounts({
      title: 'Work',
      steps: [
        { title: 'A', percent: 100, status: 'done' },
        { title: 'B', percent: 100 }, // legacy completed
        { title: 'C', percent: 50, status: 'active' },
        { title: 'D', percent: 10, status: 'blocked' },
        { title: 'E', percent: 0, status: 'pending' },
      ],
    }),
    { done: 2, active: 1, blocked: 1, pending: 1, skipped: 0 },
  );
});

test('skipped steps stay in the plan but are excluded from progress', () => {
  const plan = {
    title: 'Work',
    steps: [
      { title: 'A', percent: 100, description: 'Finished.', status: 'done' },
      { title: 'B', percent: 40, description: 'No longer needed.', status: 'skipped' },
    ],
  };
  assert.equal(getStepState(plan.steps[1]), 'skipped');
  assert.deepEqual(getPlanProgress(plan), {
    complete: true,
    percent: 100,
    completedSteps: 1,
    totalSteps: 1,
  });
  assert.deepEqual(getPlanStatusCounts(plan), { done: 1, active: 0, blocked: 0, pending: 0, skipped: 1 });
  assert.match(buildPlanSummary(plan), /^100% \(1\/1 done, 1 skipped\):/);
});

test('blocked summary includes the blocker description', () => {
  const summary = buildPlanSummary({
    title: 'Work',
    steps: [
      { title: 'Check', percent: 50, description: 'Waiting for CI.', status: 'blocked' },
    ],
  });
  assert.equal(summary, '50% (0/1 done): Check: 50% blocked — Waiting for CI.');
});

test('all skipped is distinct from completing a plan', () => {
  const plan = { title: 'Plan', steps: [{ title: 'Optional', percent: 40, description: 'Omitted', status: 'skipped' }] };
  assert.deepEqual(getPlanProgress(plan), { complete: false, percent: 0, completedSteps: 0, totalSteps: 0 });
  assert.equal(buildPlanSummary(plan), 'All steps skipped (1).');
});
