import { useCallback, useEffect, useState } from 'react';
import { definePluginApp, useRpc, useRealtime, useSettings } from '@get-bb/plugin-sdk/app';
import type { rpcContract } from './server';

type Plan = { title: string; steps: { title: string; percent: number; description?: string; status?: 'pending' | 'active' | 'blocked' | 'done' }[] };
function StepRow({ step: s, bar, expanded, onToggle }: { step: Plan['steps'][number]; bar: (value: number, active?: boolean) => React.ReactNode; expanded: boolean; onToggle: () => void }) {
  const done = s.status === 'done' || (s.status === undefined && s.percent === 100);
  const state = done ? 'done' : s.status === 'active' ? 'active' : s.status === 'blocked' ? 'blocked' : 'pending';
  return <div className={`tp-row ${state === 'active' ? 'tp-row-active' : ''}`}>
    <div className="tp-row-head">
      <span className={`tp-icon tp-icon-${state}`} aria-hidden="true">{done && <svg viewBox="0 0 12 12" fill="none"><path d="M2.5 6.1 4.8 8.3 9.5 3.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
      <span className="tp-step-title">{state === 'active' ? 'В работе: ' : state === 'blocked' ? 'Заблокировано: ' : ''}{s.title}</span>
      <span className="tp-percent">{s.percent}%</span>
      {s.description && <button type="button" className={`tp-toggle ${expanded ? 'tp-toggle-open' : ''}`} aria-expanded={expanded} aria-label={`${expanded ? 'Свернуть' : 'Показать'} описание: ${s.title}`} onClick={onToggle}><span aria-hidden="true" /></button>}
    </div>
    <div className="tp-body">{bar(s.percent, state === 'active')}{expanded && s.description && <p className="tp-description">{s.description}</p>}</div>
  </div>;
}
function Progress({ threadId }: { threadId: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const { values: settings } = useSettings();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const load = useCallback(() => { rpc.call('get_plan', { threadId }).then(r => { setPlan(r.plan); setError(''); }, () => setError('Не удалось загрузить план')); }, [rpc, threadId]);
  useEffect(() => { setPlan(null); setCollapsed(new Set()); load(); }, [load]);
  useRealtime('task-progress-changed', p => { if ((p as { threadId?: string })?.threadId === threadId) load(); });
  if (error) return <p role="alert">{error}</p>;
  if (!plan) return <div style={{ minHeight: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, boxSizing: 'border-box' }}><p style={{ opacity: .65, fontSize: 12, textAlign: 'center', margin: 0 }}>План появится здесь, когда агент начнёт сложную задачу.</p></div>;
  const complete = plan.steps.every(s => s.percent === 100 && (s.status === undefined || s.status === 'done'));
  const average = Math.round(plan.steps.reduce((n, s) => n + s.percent, 0) / plan.steps.length);
  const overall = complete ? 100 : Math.min(99, average);
  const describedKeys = plan.steps.map((s, i) => s.description ? `${i}:${s.title}` : null).filter((key): key is string => key !== null);
  const allExpanded = describedKeys.length > 0 && describedKeys.every(key => !collapsed.has(key));
  const bar = (value: number, active = false) => <div className={`tp-track ${active && value === 0 ? 'tp-track-active-empty' : ''}`}><div className={`tp-bar ${active ? 'tp-bar-active' : ''} ${value === 100 ? 'tp-bar-done' : ''}`} style={{ width: `${value}%` }} /></div>;
  return <section className={`tp-panel ${settings?.theme === 'standard' ? 'tp-standard' : ''}`}>
    <style>{`
      .tp-panel { min-height: 100%; box-sizing: border-box; padding: 20px 16px; font-size: 12px; color: var(--foreground, #eee); }
      .tp-card { border:1px solid color-mix(in srgb, currentColor 12%, transparent); border-radius:12px; overflow:hidden; background:linear-gradient(135deg, color-mix(in srgb, var(--background, #202127) 74%, #7789cf), color-mix(in srgb, var(--background, #202127) 80%, #558b96) 58%, color-mix(in srgb, var(--background, #202127) 84%, #aa8c9c)); }
      .tp-header { padding:16px; border-bottom:1px solid color-mix(in srgb, currentColor 12%, transparent); }
      .tp-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; margin-bottom:14px; }
      .tp-title { font-size:14px; font-weight:400; letter-spacing:.01em; line-height:1.4; overflow-wrap:anywhere; }
      .tp-total { color:#aab8f5; white-space:nowrap; font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; }
      .tp-total-done { display:inline-flex; align-items:center; gap:6px; color:#70dca4; }
      .tp-total-done .tp-icon { margin:0; }
      .tp-heading-actions { display:flex; align-items:center; gap:10px; flex:none; }
      .tp-track { height:5px; border-radius:8px; background:color-mix(in srgb, currentColor 14%, transparent); overflow:hidden; }
      .tp-bar { height:100%; border-radius:8px; background-color:#8f9ff8; transition:width .3s ease; }
      .tp-bar-done { background-color:#55c995; }
      .tp-bar-active { background-image:linear-gradient(100deg, transparent 20%, rgba(255,255,255,.55) 50%, transparent 80%); background-size:200% 100%; animation:task-progress-shimmer 2s linear infinite; }
      .tp-track-active-empty { background-image:linear-gradient(100deg, transparent 20%, rgba(143,159,248,.65) 50%, transparent 80%); background-size:200% 100%; animation:task-progress-shimmer 2s linear infinite; }
      .tp-caption { opacity:.58; margin:9px 0 0; font-size:11px; }
      .tp-label { margin:0; padding:14px 16px 8px; font-size:11px; font-weight:600; opacity:.58; }
      .tp-list { padding:0 6px 6px; display:flex; flex-direction:column; gap:6px; }
      .tp-row { padding:12px; border-radius:8px; background:color-mix(in srgb, currentColor 7%, transparent); }
      .tp-row-active { background:color-mix(in srgb, currentColor 11%, transparent); }
      .tp-row-head { display:flex; align-items:flex-start; gap:10px; margin-bottom:10px; }
      .tp-icon { flex:none; width:15px; height:15px; border:2px solid #ee6b6b; border-radius:50%; box-sizing:border-box; margin-top:1px; }
      .tp-icon-active { border-color:#9caaff; animation:task-progress-pulse 1.8s ease-in-out infinite; }
      .tp-icon-blocked { border-color:#eaa96c; }
      .tp-icon-done { display:flex; align-items:center; justify-content:center; border-color:#55c995; background:color-mix(in srgb, #55c995 16%, transparent); color:#70e1a3; }
      .tp-icon-done svg { width:10px; height:10px; }
      .tp-step-title { flex:1; min-width:0; line-height:1.4; overflow-wrap:anywhere; }
      .tp-percent { opacity:.6; white-space:nowrap; font-variant-numeric:tabular-nums; }
      .tp-body { margin-left:25px; }
      .tp-toggle { flex:none; display:flex; align-items:center; justify-content:center; width:22px; height:22px; margin:-3px -4px -3px 0; padding:0; border:0; border-radius:5px; color:inherit; background:transparent; cursor:pointer; opacity:.7; }
      .tp-toggle:hover { background:color-mix(in srgb, currentColor 12%, transparent); opacity:1; }
      .tp-toggle:focus-visible { outline:2px solid #9caaff; outline-offset:2px; }
      .tp-toggle span { width:6px; height:6px; border-right:1.5px solid currentColor; border-bottom:1.5px solid currentColor; transform:rotate(45deg) translate(-1px,-1px); }
      .tp-toggle-open span { transform:rotate(225deg) translate(-1px,-1px); }
      .tp-description { margin:9px 0 0; opacity:.72; font-size:11px; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere; }
      .tp-standard .tp-card { background:color-mix(in srgb, currentColor 5%, transparent); }
      .tp-standard .tp-row, .tp-standard .tp-row-active { background:transparent; }
      .tp-standard .tp-row + .tp-row { border-top:1px solid color-mix(in srgb, currentColor 10%, transparent); border-radius:0; }
      .tp-standard .tp-bar { background-color:color-mix(in srgb, currentColor 75%, transparent); }
      .tp-standard .tp-total, .tp-standard .tp-total-done { color:inherit; }
      .tp-standard .tp-icon { border-color:currentColor; opacity:.65; }
      .tp-standard .tp-icon-done { color:inherit; background:transparent; }
      .tp-standard .tp-track-active-empty { background-image:linear-gradient(100deg, transparent 20%, color-mix(in srgb, currentColor 50%, transparent) 50%, transparent 80%); }
      @keyframes task-progress-pulse { 0%, 100% { opacity:.5; transform:scale(.88); } 50% { opacity:1; transform:scale(1.12); } }
      @keyframes task-progress-shimmer { from { background-position:200% 0; } to { background-position:-200% 0; } }
      @media (prefers-reduced-motion: reduce) { .tp-icon-active, .tp-bar-active, .tp-track-active-empty { animation:none; } .tp-bar-active, .tp-track-active-empty { background-image:none; } .tp-bar { transition:none; } }
    `}</style>
    <div className="tp-card">
      <header className="tp-header"><div className="tp-heading"><strong className="tp-title">{plan.title}</strong><div className="tp-heading-actions"><strong className={`tp-total ${complete ? 'tp-total-done' : ''}`} aria-label={complete ? 'План выполнен' : undefined}>{complete ? <span className="tp-icon tp-icon-done" aria-hidden="true"><svg viewBox="0 0 12 12" fill="none"><path d="M2.5 6.1 4.8 8.3 9.5 3.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span> : `${overall}%`}</strong>{describedKeys.length > 0 && <button type="button" className={`tp-toggle ${allExpanded ? 'tp-toggle-open' : ''}`} aria-label={allExpanded ? 'Свернуть все описания' : 'Развернуть все описания'} aria-expanded={allExpanded} onClick={() => setCollapsed(allExpanded ? new Set(describedKeys) : new Set())}><span aria-hidden="true" /></button>}</div></div>
      {bar(overall)}<p className="tp-caption">{plan.steps.filter(s => s.percent === 100 && (s.status === undefined || s.status === 'done')).length} / {plan.steps.length} выполнено</p></header>
      <p className="tp-label">Задачи</p>
      <div className="tp-list">{plan.steps.map((s, i) => { const key = `${i}:${s.title}`; return <StepRow key={key} step={s} bar={bar} expanded={!collapsed.has(key)} onToggle={() => setCollapsed(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; })} />; })}</div>
    </div>
  </section>;
}
export default definePluginApp(app => { app.slots.experimental_tab({ context: { kind: 'thread' }, availability: 'fixed', id: 'task-progress', title: 'Прогресс', icon: 'ListTodo', component: Progress, layout: 'flush' }); });
