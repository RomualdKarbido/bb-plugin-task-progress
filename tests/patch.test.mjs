import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakePluginHost } from '@get-bb/plugin-sdk/testing';
import plugin from '../dist/server.js';

const ctx = { threadId: 'test-thread' };
const active = { title: 'Build', description: 'Working on build', percent: 45, status: 'active' };
const pending = { title: 'Verify', description: 'Not started', percent: 0, status: 'pending' };
const blocked = { title: 'Verify', description: 'Waiting for CI', percent: 30, status: 'blocked' };

async function setup(t, steps = [active, pending, blocked]) {
  const { bb, harness } = createFakePluginHost({ pluginId: 'task-progress' });
  await plugin(bb);
  t.after(() => harness.lifecycle.dispose());
  const { callAgentTool, callRpc } = harness.behavior;
  const get = async () => (await callRpc('get_plan', ctx)).plan;
  const read = async (input = {}) => JSON.parse(await callAgentTool('task_progress_get', input, ctx));
  const patch = (expectedRevision, changes, options = {}) =>
    callAgentTool('task_progress_patch', { expectedRevision, changes }, { ...ctx, ...options });
  if (steps) await callAgentTool('task_progress_update', { title: 'Release', steps }, ctx);
  return { bb, harness, get, read, patch, callAgentTool, callRpc, original: await get() };
}

test('one atomic transition updates two steps and returns only totals and a reusable revision', async t => {
  const { get, read, patch, original, harness } = await setup(t);
  const initial = await read();
  assert.equal(initial.revision, original.revision);
  assert.deepEqual(initial.steps[1], { step: 2, title: 'Verify', percent: 0, status: 'pending' });
  assert.equal((await read({ includeDescriptions: true })).steps[2].description, blocked.description);
  const result = await patch(initial.revision, [
    { action: 'update', step: 1, status: 'done', percent: 100, description: 'Built' },
    { action: 'update', step: 2, status: 'active' },
  ]);
  const saved = await get();
  assert.notEqual(saved.revision, initial.revision);
  assert.equal(result, `43% (1/3 done)\nrevision=${saved.revision}`);
  assert.deepEqual(saved.steps, [
    { ...original.steps[0], description: 'Built', status: 'done', percent: 100 },
    { ...original.steps[1], status: 'active' },
    original.steps[2],
  ]);
  assert.equal(harness.inspection.realtimeSignals.length, 2);
  await patch(saved.revision, [{ action: 'update', step: 2, percent: 15 }]);
  assert.deepEqual((await get()).steps[1], { ...saved.steps[1], percent: 15 });
});

test('each tab message carries an executable patch and preserves unrelated fields and identities', async t => {
  const { get, callAgentTool, callRpc, harness, original } = await setup(t);
  let request;
  harness.sdk.stub('threads.send', async ({ input }) => {
    request = input[0].text;
    return { ok: true, delivery: 'sent', messageSequence: 1 };
  });
  async function apply(action, stepIndex, extra = {}) {
    const { revision } = await get();
    await callRpc('request_plan_change', { ...ctx, revision, action, stepIndex, ...extra });
    const args = JSON.parse(request.match(/Call task_progress_patch once with (\{.*\})\./)[1]);
    assert.deepEqual(args, { expectedRevision: revision, changes: [
      { action, step: stepIndex + 1, ...(action === 'move' ? { to: extra.targetIndex + 1 } : {}) },
    ] });
    await callAgentTool('task_progress_patch', args, ctx);
    return (await get()).steps;
  }
  const [a, b, c] = original.steps;
  assert.deepEqual(await apply('move', 2, { targetIndex: 0 }), [c, a, b]);
  assert.deepEqual(await apply('reopen', 0), [{ ...c, status: 'active' }, a, b]);
  assert.deepEqual((await apply('skip', 1))[1], { ...a, status: 'skipped' });
  const restored = { ...a, status: 'pending', percent: 0 };
  assert.deepEqual((await apply('reopen', 1))[1], restored);
  assert.deepEqual(await apply('remove', 0), [restored, b]);
});

test('insert, rename, move and edits resolve positions in sequence even with identical step titles', async t => {
  const { original, get, patch } = await setup(t, [pending, pending]);
  await patch(original.revision, [
    { action: 'insert', step: 3, ...active },
    { action: 'rename', title: 'Release 2' },
    { action: 'move', step: 2, to: 1 },
    { action: 'update', step: 1, title: 'New title' },
  ]);
  const saved = await get();
  assert.equal(saved.title, 'Release 2');
  assert.deepEqual(saved.steps[0], { ...original.steps[1], title: 'New title' });
  assert.deepEqual(saved.steps[1], original.steps[0]);
  assert.deepEqual(saved.steps[2], { ...active, id: saved.steps[2].id });
  assert.equal(new Set(saved.steps.map(s => s.id)).size, 3);
});

test('invalid edits, locked actions and cancellation leave every step and revision intact', async t => {
  const done = { ...active, status: 'done', percent: 100 };
  const { original, patch, get, harness } = await setup(t, [done, pending]);
  const first = { action: 'rename', title: 'Must not persist' };
  const invalid = [
    { action: 'update', step: 2 },
    { action: 'update', step: 2, percent: 10 },
    { action: 'update', step: 2, status: 'done' },
    { action: 'update', step: 1, status: 'active' },
    { action: 'update', step: 2, id: original.steps[0].id, description: 'Test' },
    { action: 'update', step: 3, title: 'Missing' },
    { action: 'insert', step: 4, ...active },
    { action: 'insert', step: 1, ...active, percent: 100 },
    { action: 'remove', step: 1 },
    { action: 'skip', step: 1 },
    { action: 'move', step: 1, to: 2 },
    { action: 'move', step: 2, to: 2 },
    { action: 'move', step: 2, to: 3 },
    { action: 'move', step: 2 },
    { action: 'reopen', step: 2 },
  ];
  for (const change of invalid) {
    await assert.rejects(patch(original.revision, [first, change]), JSON.stringify(change));
  }
  await assert.rejects(patch(original.revision, []));
  await assert.rejects(patch(original.revision, [first], { signal: AbortSignal.abort() }), /cancelled/);
  assert.deepEqual(await get(), original);
  assert.equal(harness.inspection.realtimeSignals.length, 1);
  await patch(original.revision, [{ action: 'reopen', step: 1 }]);
  assert.deepEqual((await get()).steps[0], { ...original.steps[0], status: 'pending', percent: 0 });
});

test('full update preserves step identities when only the plan title changes', async t => {
  const { original, callAgentTool, get } = await setup(t);
  const steps = original.steps.map(({ id, ...step }) => step);
  await callAgentTool('task_progress_update', { title: 'Renamed release', steps, expectedRevision: original.revision }, ctx);
  const saved = await get();
  assert.equal(saved.title, 'Renamed release');
  assert.deepEqual(saved.steps.map(step => step.id), original.steps.map(step => step.id));
});

test('competing patches, stale actions and patches in a different thread cannot overwrite the winner', async t => {
  const { original, patch, get, harness } = await setup(t);
  const edit = percent => [{ action: 'update', step: 1, percent }];
  await assert.rejects(patch(original.revision, edit(30), { threadId: 'other' }), /No task plan/);
  await assert.rejects(patch(null, edit(30)));
  const results = await Promise.allSettled([patch(original.revision, edit(55)), patch(original.revision, edit(65))]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const winner = await get();
  await assert.rejects(patch(original.revision, [{ action: 'remove', step: 1 }]), /plan changed/);
  assert.deepEqual(await get(), winner);
  assert.equal(harness.inspection.realtimeSignals.length, 2);
});

test('plan size limits and last-step clear stay explicit', async t => {
  const { original, patch, get } = await setup(t, [pending]);
  await assert.rejects(patch(original.revision, [{ action: 'remove', step: 1 }]), /task_progress_clear/);
  const add = { action: 'insert', step: 1, ...active };
  await assert.rejects(patch(original.revision, Array(50).fill(add)), /full/);
  assert.deepEqual(await get(), original);
});

test('partial edits work with legacy plans without fabricating descriptions or statuses', async t => {
  const { bb, get, patch } = await setup(t, null);
  await bb.storage.kv.set('plan:test-thread', { title: 'Legacy', steps: [
    { title: 'Old', percent: 100 }, { title: 'Next', percent: 10 },
  ] });
  const original = await get();
  await patch(original.revision, [{ action: 'update', step: 2, percent: 25 }]);
  assert.deepEqual((await get()).steps, [original.steps[0], { ...original.steps[1], percent: 25 }]);
});
