import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import * as jsxRuntime from 'react/jsx-runtime';
import { createFakePluginHost } from '@get-bb/plugin-sdk/testing';
import plugin, { rpcContract } from '../dist/server.js';

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://bb.test/', pretendToBeVisual: true });
const { window } = dom;
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node });
const { loadPluginApp, renderSlot } = await import('@get-bb/plugin-sdk/testing/app');
const { fireEvent, act } = await import('@testing-library/react');
globalThis.__bbPluginRuntime = { jsxRuntime };
const app = await loadPluginApp(() => import('../dist/app.js'));
test.after(() => dom.window.close());
test.beforeEach(() => window.localStorage.clear());

const ctx = { threadId: 'demo' };
const step = { title: 'Verify', description: 'Check the release', percent: 0, status: 'pending' };

async function setup(t, { delayClear, delivery = 'sent' } = {}) {
  const host = createFakePluginHost({ pluginId: 'task-progress' });
  await plugin(host.bb);
  t.after(() => host.harness.lifecycle.dispose());
  host.harness.sdk.stub('threads.send', async () => ({ ok: true, delivery, messageSequence: 1 }));
  const { callAgentTool, callRpc } = host.harness.behavior;
  const get = () => callRpc('get_plan', ctx);
  const update = async (title, steps = [step]) => {
    const current = await get();
    await callAgentTool('task_progress_update', {
      title, steps, ...(current.plan ? { expectedRevision: current.plan.revision } : {}),
    }, ctx);
  };
  const clear = async () => {
    const current = await get();
    await callAgentTool('task_progress_clear', current.plan ? { expectedRevision: current.plan.revision } : {}, ctx);
  };
  await update('A');
  const slot = renderSlot(app.tabs[0], ctx, {
    experimental_rpcContract: rpcContract,
    rpc: {
      get_plan: get,
      request_plan_change: input => callRpc('request_plan_change', input),
      clear_plan: async input => {
        const response = await callRpc('clear_plan', input);
        if (delayClear) await delayClear;
        return response;
      },
    },
  });
  t.after(() => slot.lifecycle.unmount());
  const refresh = () => slot.behavior.emitRealtime('task-progress-changed', ctx);
  const click = async name => act(async () => { fireEvent.click(slot.getByRole('button', { name })); });
  await slot.findByText('A');
  return { slot, update, clear, get, refresh, click };
}

test('agent clear discards the old confirmation and collapsed titles, including legacy preferences', async t => {
  const storage = window.localStorage;
  storage.setItem('task-progress:overrides:old', '{"Private#0":false}');
  storage.setItem('task-progress:collapsed:expired', '{"expires":1,"ids":["x"]}');
  storage.setItem('other-plugin', 'untouched');
  const { slot, update, clear, refresh, click } = await setup(t);
  assert.equal(storage.length, 1);
  assert.equal(storage.getItem('other-plugin'), 'untouched');
  await click('Collapse description: Verify');
  const key = 'task-progress:collapsed:demo';
  assert.ok(storage.getItem(key));
  assert.doesNotMatch(storage.getItem(key), /Verify/);
  await update('A', [{ ...step, description: 'Updated' }]);
  await refresh();
  assert.equal(slot.getByText('Updated').hidden, true);
  await click('Clear plan');
  assert.ok(slot.getByRole('alertdialog'));
  await clear();
  await refresh();
  assert.equal(storage.getItem(key), null);
  await update('B');
  await refresh();
  assert.ok(slot.getByText('B'));
  assert.equal(slot.queryByRole('alertdialog'), null);
  assert.equal(slot.getByText(step.description).hidden, false);
});

test('a late clear response cannot hide a new plan', async t => {
  const deferred = Promise.withResolvers();
  const { slot, update, get, refresh, click } = await setup(t, { delayClear: deferred.promise });
  await click('Clear plan');
  await click('Clear');
  assert.equal((await get()).plan, null);
  await update('C');
  await refresh();
  assert.ok(slot.getByText('C'));
  await act(async () => deferred.resolve());
  assert.equal(slot.queryByRole('alertdialog'), null);
  assert.ok(slot.getByText('C'));
  assert.equal((await get()).plan.title, 'C');
});

test('a stale clear is refused even when the realtime event was missed', async t => {
  const { slot, update, get, click } = await setup(t);
  await click('Clear plan');
  await update('B');
  await click('Clear');
  assert.ok(slot.getByText('B'));
  assert.ok(slot.getByRole('alert'));
  assert.equal((await get()).plan.title, 'B');
});

test('an accepted request keeps the menu open, shows delivery and prevents immediate duplicates', async t => {
  const { slot, click, update, refresh } = await setup(t, { delivery: 'queued' });
  await click('Actions for Verify');
  assert.ok(slot.getByRole('menuitem', { name: 'Remove only step and clear plan' }));
  await act(async () => { fireEvent.click(slot.getByRole('menuitem', { name: /Skip step/ })); });
  assert.ok(slot.getByRole('menu'));
  assert.ok(slot.getByText('Request queued for the agent.'));
  assert.equal(slot.getByRole('button', { name: 'Actions for Verify' }).disabled, true);
  assert.equal(slot.getByRole('menuitem', { name: /Skip step/ }).disabled, true);
  await click('Actions for Verify');
  assert.equal(slot.inspection.rpcCalls.filter(c => c.method === 'request_plan_change').length, 1);
  await update('A', [{ ...step, status: 'skipped' }]);
  await refresh();
  assert.ok(slot.getByText('All steps skipped'));
  assert.equal(slot.queryByLabelText('Plan complete'), null);
  assert.equal(slot.queryByLabelText('Plan progress'), null);
  assert.equal(slot.getByRole('button', { name: 'Actions for Verify' }).disabled, false);
});

test('opening another step menu switches the open menu without layout race', async t => {
  const { slot, click, update, refresh } = await setup(t);
  await update('Two steps', [step, { ...step, title: 'Second', description: 'Second description' }]);
  await refresh();
  await click('Actions for Verify');
  assert.ok(slot.getByRole('menu', { name: 'Actions for Verify' }));
  await click('Actions for Second');
  assert.equal(slot.getAllByRole('menu').length, 1);
  assert.ok(slot.getByRole('menu', { name: 'Actions for Second' }));
});

test('clicking outside closes the open step menu', async t => {
  const { slot, click } = await setup(t);
  await click('Actions for Verify');
  assert.ok(slot.getByRole('menu'));
  await act(async () => {
    fireEvent.click(slot.container.querySelector('.tp-title'));
  });
  assert.equal(slot.queryByRole('menu'), null);
});

test('completed rows replace the grip with a lock and retain the status checkmark', async t => {
  const { slot, update, refresh, click, get } = await setup(t);
  const done = { ...step, status: 'done', percent: 100 };
  const other = { ...step, title: 'Review', status: 'skipped' };
  await update('A', [done, other]);
  await refresh();
  const lock = slot.getByRole('img', { name: 'Completed step, locked' });
  assert.equal(lock.parentElement.firstElementChild, lock);
  assert.ok(lock.nextElementSibling.matches('.tp-icon-done'));
  assert.equal(slot.queryByRole('button', { name: 'Reorder step 1: Verify' }), null);
  assert.ok(slot.getByLabelText('Plan complete').querySelector('.tp-icon-done'));
  await click('Actions for Verify');
  assert.equal(slot.getAllByRole('menuitem').length, 1);
  await act(async () => { fireEvent.click(slot.getByRole('menuitem', { name: 'Reopen step' })); });
  const { plan } = await get();
  assert.equal(plan.steps[0].status, 'done');
  assert.ok(lock.isConnected);
  assert.deepEqual(slot.inspection.rpcCalls.at(-1).input, {
    ...ctx, action: 'reopen', stepIndex: 0, revision: plan.revision,
  });
  await update('A', [step, other]);
  await refresh();
  assert.equal(slot.queryByRole('img', { name: 'Completed step, locked' }), null);
  assert.ok(slot.getByRole('button', { name: 'Reorder step 1: Verify' }));
  assert.equal(slot.queryByLabelText('Plan complete'), null);
});

test('reconnection reloads the plan and invalidates a previous confirmation', async t => {
  const { slot, update, click } = await setup(t);
  await click('Clear plan');
  await slot.behavior.setRealtimeConnectionState('reconnecting');
  await update('Recovered');
  await slot.behavior.setRealtimeConnectionState('connected');
  assert.ok(slot.getByText('Recovered'));
  assert.equal(slot.queryByRole('alertdialog'), null);
});

async function sortable(t) {
  const view = await setup(t);
  const { slot, update, refresh } = view;
  const steps = ['One', 'Two', 'Three', 'Four'].map(title => ({ ...step, title }));
  steps[1] = { ...steps[1], status: 'done', percent: 100 };
  await update('Sortable', steps);
  await refresh();
  // jsdom has no layout. Give the panel a sticky header and unequal row heights.
  const rect = (selector, top, height) => {
    slot.container.querySelector(selector).getBoundingClientRect = () => new window.DOMRect(0, top, 340, height);
  };
  rect('.tp-panel', 0, 600);
  rect('.tp-header', 0, 80);
  rect('.tp-list', 100, 400);
  const rows = [...slot.container.querySelectorAll('.tp-row')];
  let top = 0;
  [70, 120, 80, 90].forEach((height, index) => {
    Object.defineProperties(rows[index], { offsetTop: { value: top }, offsetHeight: { value: height } });
    const rowTop = top + 100;
    rows[index].getBoundingClientRect = () => new window.DOMRect(0, rowTop, 340, height);
    top += height + 6;
  });
  const calls = () => slot.inspection.rpcCalls.filter(c => c.method === 'request_plan_change').map(c => c.input);
  const titles = () => [...slot.container.querySelectorAll('.tp-step-title')].map(el => el.textContent);
  return { ...view, steps, calls, titles, grip: rows[0].querySelector('button.tp-grip') };
}

const pointer = clientY => ({ clientX: 30, clientY, pointerId: 7, button: 0, isPrimary: true });

test('drag across multiple rows sends one versioned request and previews the new order until confirmed', async t => {
  const { slot, calls, titles, grip, get, update, refresh, steps } = await sortable(t);
  const { plan } = await get();
  assert.equal(slot.queryByRole('button', { name: /Reorder step 2/ }), null);
  fireEvent.pointerDown(grip, pointer(114));
  fireEvent.pointerMove(grip, pointer(260));
  fireEvent.pointerMove(grip, pointer(440));
  assert.ok(slot.container.querySelector('.tp-drop-line'));
  assert.equal(calls().length, 0);
  await act(async () => { fireEvent.pointerUp(grip, pointer(440)); });
  assert.deepEqual(calls(), [{ ...ctx, revision: plan.revision, action: 'move', stepIndex: 0, targetIndex: 3 }]);
  assert.deepEqual(titles(), ['Two', 'Three', 'Four', 'One']);
  assert.ok(slot.getByText(/Preview/));
  assert.deepEqual((await get()).plan, plan);
  await update('Sortable', [...steps.slice(1), steps[0]]);
  await refresh();
  assert.equal(slot.queryByText(/Preview/), null);
  assert.deepEqual(titles(), ['Two', 'Three', 'Four', 'One']);
});

test('a click, same slot, cancelled drag, outside drop and changed revision send nothing', async t => {
  const { slot, calls, grip, update, refresh, steps } = await sortable(t);
  for (const end of ['click', 'same', 'cancel', 'outside', 'escape', 'revision']) {
    fireEvent.pointerDown(grip, pointer(114));
    const y = end === 'same' ? 135 : 440;
    if (end !== 'click') fireEvent.pointerMove(grip, pointer(y));
    if (end === 'cancel') fireEvent.pointerCancel(grip, pointer(y));
    if (end === 'escape') fireEvent.keyDown(grip, { key: 'Escape' });
    if (end === 'revision') {
      await update('Sortable', steps);
      await refresh();
    }
    fireEvent.pointerUp(grip, { ...pointer(y), clientX: end === 'outside' ? 500 : 30 });
    assert.equal(slot.container.querySelector('.tp-drop-line'), null, end);
    assert.deepEqual(calls(), [], end);
  }
});

test('keyboard reordering supports cancellation and a single drop, then reconciles the saved order', async t => {
  const { slot, calls, titles, grip, update, refresh, steps } = await sortable(t);
  const press = key => fireEvent.keyDown(grip, { key });
  press(' ');
  press('End');
  press('Escape');
  assert.equal(calls().length, 0);
  press('Enter');
  press('End');
  press('ArrowUp');
  assert.ok(slot.getByText('Moving step 1 to position 3 of 4'));
  await act(async () => { press(' '); });
  assert.equal(calls().length, 1);
  assert.equal(calls()[0].targetIndex, 2);
  assert.deepEqual(titles(), ['Two', 'Three', 'One', 'Four']);
  await update('Sortable', steps);
  await refresh();
  assert.deepEqual(titles(), ['One', 'Two', 'Three', 'Four']);
  assert.equal(slot.queryByText(/Preview/), null);
});
