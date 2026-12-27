import { randomUUID } from 'node:crypto';
import type { BbPluginApi } from '@get-bb/plugin-sdk';
import { snapshotSchema, storedPlanSchema, type PlanPatch, type Snapshot } from './plan.js';
import { applyChanges } from './patch.js';
import type { Plan } from './progress.js';

function snapshot(plan: Plan, previous?: Snapshot | null): Snapshot {
  // Prefer an exact match for repeated titles, then reuse IDs for progress updates.
  const available = previous ? [...previous.steps] : [];
  const take = (title: string, description?: string, exact = false) => {
    const index = available.findIndex(s => s.title === title && (!exact || s.description === description));
    return index < 0 ? undefined : available.splice(index, 1)[0].id;
  };
  const ids = plan.steps.map(s => take(s.title, s.description, true));
  return {
    revision: randomUUID(),
    title: plan.title,
    steps: plan.steps.map((s, i) => ({ ...s, id: ids[i] ?? take(s.title) ?? randomUUID() })),
  };
}

export function createPlanStore(bb: BbPluginApi) {
  // KV has no compare-and-set. Serialize reads (including migration) and writes per thread.
  const pending = new Map<string, Promise<void>>();
  function run<T>(threadId: string, operation: () => Promise<T>): Promise<T> {
    const result = (pending.get(threadId) ?? Promise.resolve()).then(operation);
    const finish = () => {
      if (pending.get(threadId) === tail) pending.delete(threadId);
    };
    const tail = result.then(finish, finish);
    pending.set(threadId, tail);
    return result;
  }

  const key = (threadId: string) => `plan:${threadId}`;
  async function read(threadId: string): Promise<Snapshot | null> {
    const raw = await bb.storage.kv.get<unknown>(key(threadId));
    if (raw == null) return null;
    const current = snapshotSchema.safeParse(raw);
    if (current.success) return current.data;
    const legacy = storedPlanSchema.safeParse(raw);
    if (!legacy.success) {
      bb.log.warn(`Ignoring invalid task plan for thread ${threadId}: ${legacy.error.message}`);
      return null;
    }
    const migrated = snapshot(legacy.data);
    await bb.storage.kv.set(key(threadId), migrated);
    return migrated;
  }

  function check(plan: Snapshot | null, revision: string): Snapshot {
    if (!plan) throw new Error('No task plan exists for this thread.');
    if (plan.revision !== revision) throw new Error('The task plan changed. Refresh the tab and try again.');
    return plan;
  }

  async function save(threadId: string, next: Snapshot, signal: AbortSignal) {
    if (signal.aborted) throw new Error('Task plan update was cancelled');
    await bb.storage.kv.set(key(threadId), next);
    bb.realtime.publish('task-progress-changed', { threadId });
    return next;
  }

  return {
    get: (threadId: string) => run(threadId, () => read(threadId)),
    current: (threadId: string, revision: string) => run(threadId, async () => check(await read(threadId), revision)),
    update: (threadId: string, plan: Plan, revision: string | null | undefined, signal: AbortSignal) =>
      run(threadId, async () => {
        const previous = await read(threadId);
        if (previous && !revision) {
          throw new Error('The task plan already exists. Read its current revision with task_progress_get and pass expectedRevision to replace it.');
        }
        if (revision) check(previous, revision);
        return save(threadId, snapshot(plan, previous), signal);
      }),
    patch: (threadId: string, patch: PlanPatch, signal: AbortSignal) =>
      run(threadId, async () => {
        const current = check(await read(threadId), patch.expectedRevision);
        return save(threadId, applyChanges(current, patch.changes), signal);
      }),
    clear: (threadId: string, revision?: string | null, signal?: AbortSignal) =>
      run(threadId, async () => {
        const current = await read(threadId);
        if (current) {
          if (!revision) {
            throw new Error('The task plan has a revision. Read its current revision with task_progress_get and pass expectedRevision to clear the plan.');
          }
          check(current, revision);
        } else if (revision) {
          check(current, revision);
        }
        if (signal?.aborted) throw new Error('Task plan cleanup was cancelled');
        await bb.storage.kv.delete(key(threadId));
        bb.realtime.publish('task-progress-changed', { threadId });
      }),
    remove: (threadId: string) =>
      run(threadId, async () => {
        await bb.storage.kv.delete(key(threadId));
        bb.realtime.publish('task-progress-changed', { threadId });
      }),
  };
}
