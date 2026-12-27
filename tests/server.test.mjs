import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakePluginHost, makeThreadResponse } from '@get-bb/plugin-sdk/testing';
import plugin from '../dist/server.js';

async function createHost() {
  const host = createFakePluginHost({ pluginId: 'task-progress' });
  await plugin(host.bb);
  return host;
}

function contents({ plan }) {
  assert.ok(plan.revision);
  assert.equal(new Set(plan.steps.map(step => step.id)).size, plan.steps.length);
  return { title: plan.title, steps: plan.steps.map(({ id, ...step }) => step) };
}

const validPlan = {
  title: 'Release',
  steps: [
    { title: 'Implement', percent: 100, description: 'Code is ready.', status: 'done' },
    { title: 'Verify', percent: 99, description: 'One check remains.', status: 'active' },
  ],
};

test('task_progress_update stores a plan and returns a capped summary', async () => {
  const host = await createHost();
  try {
    const result = await host.harness.behavior.callAgentTool('task_progress_update', validPlan, {
      threadId: 'thread-1',
    });
    const stored = await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-1' });
    assert.deepEqual(contents(stored), validPlan);
    assert.equal(result, `99% (1/2 done): Implement: 100% done; Verify: 99% active\nrevision=${stored.plan.revision}`);
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

test('task_progress_update rejects contradictory status and percentage', async () => {
  const host = await createHost();
  try {
    const invalidSteps = [
      { title: 'A', percent: 50, description: 'Bad done.', status: 'done' },
      { title: 'A', percent: 100, description: 'Bad active.', status: 'active' },
      { title: 'A', percent: 100, description: 'Bad pending.', status: 'pending' },
      { title: 'A', percent: 20, description: 'Bad pending.', status: 'pending' },
      { title: 'A', percent: 100, description: 'Bad blocked.', status: 'blocked' },
      { title: 'A', percent: 100, description: 'Bad skipped.', status: 'skipped' },
    ];
    for (const step of invalidSteps) {
      await assert.rejects(
        host.harness.behavior.callAgentTool(
          'task_progress_update',
          { title: 'Invalid', steps: [step] },
          { threadId: 'thread-invalid' },
        ),
      );
    }
    const stored = await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-invalid' });
    assert.deepEqual(stored, { plan: null });
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

test('task_progress_update refuses an aborted call', async () => {
  const host = await createHost();
  try {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      host.harness.behavior.callAgentTool('task_progress_update', validPlan, {
        threadId: 'thread-aborted',
        signal: controller.signal,
      }),
      /cancelled/,
    );
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

test('clear_plan and task_progress_clear remove the stored plan', async () => {
  const host = await createHost();
  try {
    await host.harness.behavior.callAgentTool('task_progress_update', validPlan, { threadId: 'thread-1' });
    const { plan } = await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-1' });
    await host.harness.behavior.callRpc('clear_plan', { threadId: 'thread-1', revision: plan.revision });
    assert.deepEqual(await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-1' }), { plan: null });

    await host.harness.behavior.callAgentTool('task_progress_update', validPlan, { threadId: 'thread-2' });
    const { plan: thread2Plan } = await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-2' });
    await assert.rejects(
      host.harness.behavior.callAgentTool('task_progress_clear', {}, { threadId: 'thread-2' }),
      /revision/i,
    );
    assert.equal(
      await host.harness.behavior.callAgentTool('task_progress_clear', { expectedRevision: thread2Plan.revision }, { threadId: 'thread-2' }),
      'Task plan cleared.',
    );
    assert.deepEqual(await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-2' }), { plan: null });
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

test('thread.deleted removes only that thread plan', async () => {
  const host = await createHost();
  try {
    await host.harness.behavior.callAgentTool('task_progress_update', validPlan, { threadId: 'thread-1' });
    await host.harness.behavior.callAgentTool('task_progress_update', validPlan, { threadId: 'thread-2' });
    const eventResult = await host.harness.behavior.emitThreadEvent('thread.deleted', {
      thread: makeThreadResponse({ id: 'thread-1' }),
    });
    assert.deepEqual(eventResult.errors, []);
    assert.deepEqual(await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-1' }), { plan: null });
    assert.deepEqual(contents(await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-2' })), validPlan);
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

test('get_plan ignores corrupted or legacy-invalid stored data', async () => {
  const host = await createHost();
  try {
    await host.bb.storage.kv.set('plan:broken', { title: 'Broken', steps: [] });
    assert.deepEqual(await host.harness.behavior.callRpc('get_plan', { threadId: 'broken' }), { plan: null });
    assert.ok(host.harness.inspection.logEntries.some(entry => entry.level === 'warn'));

    const legacy = {
      title: 'Legacy',
      steps: [
        { title: 'Done', percent: 100 },
        { title: 'Partial', percent: 40, description: 'Without status.' },
      ],
    };
    await host.bb.storage.kv.set('plan:legacy', legacy);
    const migrated = await host.harness.behavior.callRpc('get_plan', { threadId: 'legacy' });
    assert.deepEqual(contents(migrated), legacy);
    assert.deepEqual(await host.harness.behavior.callRpc('get_plan', { threadId: 'legacy' }), migrated);
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

test('task_progress_update accepts skipped steps without completing the remaining work', async () => {
  const host = await createHost();
  try {
    const result = await host.harness.behavior.callAgentTool(
      'task_progress_update',
      {
        title: 'Plan',
        steps: [
          { title: 'Done', percent: 100, description: 'Finished.', status: 'done' },
          { title: 'Not needed', percent: 30, description: 'Skipped by user.', status: 'skipped' },
        ],
      },
      { threadId: 'thread-skip' },
    );
    const stored = await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-skip' });
    assert.equal(stored.plan.steps[1].status, 'skipped');
    assert.equal(result, `100% (1/1 done, 1 skipped): Done: 100% done; Not needed: 30% skipped\nrevision=${stored.plan.revision}`);
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

async function actionHost(t) {
  const host = await createHost();
  t.after(() => host.harness.lifecycle.dispose());
  const sent = [];
  host.harness.sdk.stub('threads.send', async args => {
    assert.equal(args.threadId, 'thread-1');
    assert.equal(args.mode, 'steer-if-active');
    assert.equal(args.input[0].type, 'text');
    sent.push(args.input[0].text);
    return { ok: true, delivery: 'sent', messageSequence: sent.length };
  });
  const { callAgentTool, callRpc } = host.harness.behavior;
  const ctx = { threadId: 'thread-1' };
  const publish = async plan => {
    const current = (await callRpc('get_plan', ctx)).plan;
    await callAgentTool('task_progress_update', { ...plan, ...(current ? { expectedRevision: current.revision } : {}) }, ctx);
    return (await callRpc('get_plan', ctx)).plan.revision;
  };
  const change = (revision, action, stepIndex, targetIndex) =>
    callRpc('request_plan_change', { ...ctx, revision, action, stepIndex, ...(targetIndex === undefined ? {} : { targetIndex }) });
  return { sent, change, publish, ctx, callAgentTool, callRpc };
}

test('actions use positions even for duplicate titles and never copy step text into instructions', async t => {
  const { sent, publish, change } = await actionHost(t);
  const steps = ['First', 'Second', 'Third'].map(description => ({
    ...validPlan.steps[1], title: 'Verify "v2"\nUser content', description,
  }));
  const revision = await publish({ title: 'Plan', steps });
  for (const [action, index, target] of [['skip', 1], ['remove', 1], ['move', 1, 0], ['move', 2, 0], ['move', 0, 2]]) {
    assert.deepEqual(await change(revision, action, index, target), { ok: true, delivery: 'sent' });
  }
  assert.match(sent[0], /mark step 2 as skipped .*keep it in the plan/);
  assert.match(sent[1], /remove step 2 from the plan/);
  assert.match(sent[2], /move step 2 to final position 1/);
  assert.match(sent[3], /move step 3 to final position 1/);
  assert.match(sent[4], /move step 1 to final position 3/);
  for (const text of sent) {
    assert.doesNotMatch(text, /Verify|User content|First|Second|Third|\n/);
    assert.match(text, /Call task_progress_patch once/);
    assert.ok(text.includes(`"expectedRevision":"${revision}"`));
    assert.doesNotMatch(text, /task_progress_update/);
  }
  await change(await publish(validPlan), 'reopen', 0);
  assert.match(sent.at(-1), /reopen step 1/);
});

test('removing the only step requests a versioned clear and preserves the plan until the agent acts', async t => {
  const { sent, publish, change, callRpc, ctx, callAgentTool } = await actionHost(t);
  const revision = await publish({ title: 'Only', steps: [validPlan.steps[1]] });
  await change(revision, 'remove', 0);
  assert.ok(sent[0].includes(`task_progress_clear once with {"expectedRevision":"${revision}"}`));
  assert.doesNotMatch(sent[0], /task_progress_update/);
  assert.equal((await callRpc('get_plan', ctx)).plan.revision, revision);
  await callAgentTool('task_progress_clear', { expectedRevision: revision }, ctx);
  assert.equal((await callRpc('get_plan', ctx)).plan, null);
});

test('missing plans, stale revisions, invalid moves and unavailable actions send nothing', async t => {
  const { sent, publish, change } = await actionHost(t);
  await assert.rejects(change(crypto.randomUUID(), 'skip', 0), /No task plan exists/);
  const old = await publish(validPlan);
  const revision = await publish(validPlan);
  await assert.rejects(change(old, 'skip', 1), /plan changed/);
  await assert.rejects(change(undefined, 'skip', 1));
  await assert.rejects(change(old, 'move', 1, 0), /plan changed/);
  await assert.rejects(change(revision, 'move', 0, 1), /unavailable/);
  for (const target of [undefined, -1, 1, 2, 50, 0.5]) {
    await assert.rejects(change(revision, 'move', 1, target));
  }
  await assert.rejects(change(revision, 'skip', 1, 0));
  for (const [action, index] of [['skip', 0],
    ['remove', 0], ['reopen', 1], ['remove', 2]]) {
    await assert.rejects(change(revision, action, index), /unavailable/);
  }
  assert.equal(sent.length, 0);
});

test('stale clears and delayed agent actions cannot overwrite a replacement plan', async t => {
  const host = await createHost();
  t.after(() => host.harness.lifecycle.dispose());
  const { callRpc, callAgentTool } = host.harness.behavior;
  const ctx = { threadId: 'shared' };
  const get = async () => (await callRpc('get_plan', ctx)).plan;
  await callAgentTool('task_progress_update', validPlan, ctx);
  const old = await get();
  const expectedRevision = old.revision;
  await assert.rejects(callAgentTool('task_progress_update', validPlan, ctx), /revision/i);
  await assert.rejects(callAgentTool('task_progress_clear', {}, ctx), /revision/i);
  await callAgentTool('task_progress_clear', { expectedRevision }, ctx);
  await callAgentTool('task_progress_update', validPlan, ctx);
  const current = await get();
  assert.notEqual(current.revision, expectedRevision);
  assert.notEqual(current.steps[0].id, old.steps[0].id);
  await assert.rejects(callRpc('clear_plan', ctx));
  await assert.rejects(callRpc('clear_plan', { ...ctx, revision: expectedRevision }), /plan changed/);
  await assert.rejects(callAgentTool('task_progress_clear', { expectedRevision }, ctx), /plan changed/);
  await assert.rejects(callAgentTool('task_progress_update', { ...validPlan, expectedRevision }, ctx), /plan changed/);
  assert.deepEqual(await get(), current);

  const update = () => callAgentTool('task_progress_update', { ...validPlan, expectedRevision: current.revision }, ctx);
  const results = await Promise.allSettled([update(), update()]);
  assert.deepEqual(results.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  const next = await get();
  assert.notEqual(next.revision, current.revision);
  assert.equal(next.steps[0].id, current.steps[0].id);
});
