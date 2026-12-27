import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakePluginHost, makeThreadResponse } from '@get-bb/plugin-sdk/testing';
import plugin from '../dist/server.js';

async function createHost() {
  const host = createFakePluginHost({ pluginId: 'task-progress' });
  await plugin(host.bb);
  return host;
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
    assert.equal(result, '99% (1/2 done): Implement: 100% done; Verify: 99% active');

    const stored = await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-1' });
    assert.deepEqual(stored, { plan: validPlan });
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
    await host.harness.behavior.callRpc('clear_plan', { threadId: 'thread-1' });
    assert.deepEqual(await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-1' }), { plan: null });

    await host.harness.behavior.callAgentTool('task_progress_update', validPlan, { threadId: 'thread-2' });
    assert.equal(
      await host.harness.behavior.callAgentTool('task_progress_clear', {}, { threadId: 'thread-2' }),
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
    assert.deepEqual(await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-2' }), { plan: validPlan });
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
    assert.deepEqual(await host.harness.behavior.callRpc('get_plan', { threadId: 'legacy' }), { plan: legacy });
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
    assert.equal(result, '100% (1/1 done, 1 skipped): Done: 100% done; Not needed: 30% skipped');
    const stored = await host.harness.behavior.callRpc('get_plan', { threadId: 'thread-skip' });
    assert.equal(stored.plan.steps[1].status, 'skipped');
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

test('request_plan_change sends precise instructions to the agent', async () => {
  const host = await createHost();
  const sent = [];
  host.harness.sdk.stub('threads.send', async args => {
    sent.push(args);
    return { ok: true, delivery: 'sent', messageSequence: 1 };
  });
  try {
    await host.harness.behavior.callAgentTool('task_progress_update', validPlan, { threadId: 'thread-1' });

    await host.harness.behavior.callRpc('request_plan_change', {
      threadId: 'thread-1',
      action: 'skip',
      stepIndex: 1,
      stepTitle: 'Verify',
    });
    await host.harness.behavior.callRpc('request_plan_change', {
      threadId: 'thread-1',
      action: 'remove',
      stepIndex: 1,
      stepTitle: 'Verify',
    });
    await host.harness.behavior.callRpc('request_plan_change', {
      threadId: 'thread-1',
      action: 'move_up',
      stepIndex: 1,
      stepTitle: 'Verify',
    });
    await host.harness.behavior.callRpc('request_plan_change', {
      threadId: 'thread-1',
      action: 'move_down',
      stepIndex: 0,
      stepTitle: 'Implement',
    });
    await host.harness.behavior.callRpc('request_plan_change', {
      threadId: 'thread-1',
      action: 'reopen',
      stepIndex: 0,
      stepTitle: 'Implement',
    });

    assert.equal(sent.length, 5);
    assert.equal(sent[0].threadId, 'thread-1');
    assert.equal(sent[0].mode, 'steer-if-active');
    assert.equal(sent[0].input[0].type, 'text');
    assert.match(sent[0].input[0].text, /mark step 2 "Verify" as skipped/);
    assert.match(sent[0].input[0].text, /keep it in the plan/);
    assert.doesNotMatch(sent[0].input[0].text, /remove/i);
    assert.match(sent[1].input[0].text, /remove step 2 "Verify" from the task plan/);
    assert.match(sent[2].input[0].text, /move step "Verify" up, before "Implement"/);
    assert.match(sent[3].input[0].text, /move step "Implement" down, after "Verify"/);
    assert.match(sent[4].input[0].text, /reopen step 1 "Implement"/);
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

test('request_plan_change rejects stale steps, invalid moves and missing plans', async () => {
  const host = await createHost();
  const sent = [];
  host.harness.sdk.stub('threads.send', async args => {
    sent.push(args);
    return { ok: true, delivery: 'sent', messageSequence: 1 };
  });
  try {
    await assert.rejects(
      host.harness.behavior.callRpc('request_plan_change', {
        threadId: 'missing',
        action: 'skip',
        stepIndex: 0,
        stepTitle: 'Anything',
      }),
      /No task plan exists/,
    );

    await host.harness.behavior.callAgentTool('task_progress_update', validPlan, { threadId: 'thread-1' });
    await assert.rejects(
      host.harness.behavior.callRpc('request_plan_change', {
        threadId: 'thread-1',
        action: 'skip',
        stepIndex: 1,
        stepTitle: 'Wrong title',
      }),
      /task plan changed/,
    );
    await assert.rejects(
      host.harness.behavior.callRpc('request_plan_change', {
        threadId: 'thread-1',
        action: 'move_up',
        stepIndex: 0,
        stepTitle: 'Implement',
      }),
      /already first/,
    );
    await assert.rejects(
      host.harness.behavior.callRpc('request_plan_change', {
        threadId: 'thread-1',
        action: 'move_down',
        stepIndex: 1,
        stepTitle: 'Verify',
      }),
      /already last/,
    );
    assert.equal(sent.length, 0);
  } finally {
    await host.harness.lifecycle.dispose();
  }
});
