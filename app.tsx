import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  definePluginApp,
  experimental_useCodeTheme,
  experimental_useThread,
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
  useSettings,
} from '@get-bb/plugin-sdk/app';
import type { rpcContract } from './server';
import {
  getPlanProgress,
  getPlanStatusCounts,
  getStepState,
  type Plan,
  type PlanStep,
  type StepStatus,
} from './lib/progress.js';

const PANEL_STYLES = `
  .tp-panel {
    --tp-accent: #aab8f5;
    --tp-accent-strong: #8f9ff8;
    --tp-active: #9caaff;
    --tp-success: #70dca4;
    --tp-success-strong: #55c995;
    --tp-danger: #ee6b6b;
    --tp-warn: #eaa96c;
    height: 100%; max-height: 100%; overflow-y: auto; overscroll-behavior: contain;
    min-height: 0; box-sizing: border-box; padding: 20px 16px;
    font-size: 12px; color: var(--foreground, #eee);
  }
  .tp-panel.tp-light {
    --tp-accent: #4c5db8;
    --tp-accent-strong: #5b6de0;
    --tp-active: #4352c7;
    --tp-success: #1f8d5a;
    --tp-success-strong: #248f5f;
    --tp-danger: #c44b4b;
    --tp-warn: #a15a12;
  }
  .tp-card {
    border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
    border-radius: 12px; overflow: clip;
    background: linear-gradient(135deg,
      color-mix(in srgb, var(--background, #202127) 74%, #7789cf),
      color-mix(in srgb, var(--background, #202127) 80%, #558b96) 58%,
      color-mix(in srgb, var(--background, #202127) 84%, #aa8c9c));
  }
  .tp-header {
    position: sticky; top: 0; z-index: 2;
    padding: 16px; border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
    background: transparent;
    -webkit-backdrop-filter: blur(14px);
    backdrop-filter: blur(14px);
  }
  .tp-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
  .tp-title { flex: 1; min-width: 0; font-size: 14px; font-weight: 400; letter-spacing: .01em; line-height: 1.4; overflow-wrap: anywhere; }
  .tp-total { color: var(--tp-accent); white-space: nowrap; font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .tp-total-done { display: inline-flex; align-items: center; gap: 6px; color: var(--tp-success); }
  .tp-total-done .tp-icon { margin: 0; }
  .tp-heading-actions { display: flex; align-items: center; gap: 8px; flex: none; }
  .tp-track { height: 5px; border-radius: 8px; background: color-mix(in srgb, currentColor 14%, transparent); overflow: hidden; }
  .tp-bar { height: 100%; border-radius: 8px; background-color: var(--tp-accent-strong); transition: width .3s ease; }
  .tp-bar-done { background-color: var(--tp-success-strong); }
  .tp-bar-blocked, .tp-bar-paused { background-color: var(--tp-warn); }
  .tp-bar-skipped { background-color: color-mix(in srgb, currentColor 28%, transparent); }
  .tp-bar-active { background-image: linear-gradient(100deg, transparent 20%, rgba(255,255,255,.55) 50%, transparent 80%); background-size: 200% 100%; animation: task-progress-shimmer 2s linear infinite; }
  .tp-track-active-empty { background-image: linear-gradient(100deg, transparent 20%, color-mix(in srgb, var(--tp-accent-strong) 65%, transparent) 50%, transparent 80%); background-size: 200% 100%; animation: task-progress-shimmer 2s linear infinite; }
  .tp-summary { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-top: 9px; }
  .tp-caption { margin: 0; opacity: .58; font-size: 11px; }
  .tp-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .tp-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 999px; background: color-mix(in srgb, currentColor 8%, transparent); font-size: 10px; line-height: 1.4; white-space: nowrap; }
  .tp-chip-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .tp-chip-done { color: var(--tp-success); }
  .tp-chip-active { color: var(--tp-active); }
  .tp-chip-blocked, .tp-chip-paused { color: var(--tp-warn); }
  .tp-chip-skipped { opacity: .55; }
  .tp-chip-pending { opacity: .62; }
  .tp-label { margin: 0; padding: 14px 16px 8px; font-size: 11px; font-weight: 600; opacity: .58; }
  .tp-list { padding: 0 6px 6px; display: flex; flex-direction: column; gap: 6px; }
  .tp-row { padding: 12px; border-radius: 8px; background: color-mix(in srgb, currentColor 7%, transparent); transition: background-color .2s ease; }
  .tp-row-active { background: color-mix(in srgb, currentColor 11%, transparent); }
  .tp-row-blocked { background: color-mix(in srgb, var(--tp-warn) 10%, transparent); }
  .tp-row-paused { background: color-mix(in srgb, var(--tp-warn) 8%, transparent); }
  .tp-row-skipped { background: color-mix(in srgb, currentColor 4%, transparent); }
  .tp-row-skipped .tp-step-title { opacity: .65; }
  .tp-row-head { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 10px; }
  .tp-icon { flex: none; width: 15px; height: 15px; border: 2px solid var(--tp-danger); border-radius: 50%; box-sizing: border-box; margin-top: 1px; }
  .tp-icon-active { border-color: var(--tp-active); animation: task-progress-pulse 1.8s ease-in-out infinite; }
  .tp-icon-blocked { border-color: var(--tp-warn); }
  .tp-icon-paused { display: flex; align-items: center; justify-content: center; border-color: var(--tp-warn); color: var(--tp-warn); }
  .tp-icon-paused svg { width: 10px; height: 10px; }
  .tp-icon-skipped { display: flex; align-items: center; justify-content: center; border-color: color-mix(in srgb, currentColor 35%, transparent); color: inherit; opacity: .55; }
  .tp-icon-skipped svg { width: 10px; height: 10px; }
  .tp-icon-done { display: flex; align-items: center; justify-content: center; border-color: var(--tp-success-strong); background: color-mix(in srgb, var(--tp-success-strong) 16%, transparent); color: var(--tp-success); }
  .tp-icon-done svg { width: 10px; height: 10px; }
  .tp-step-title { flex: 1; min-width: 0; line-height: 1.4; overflow-wrap: anywhere; }
  .tp-percent { opacity: .6; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .tp-body { margin-left: 25px; }
  .tp-toggle, .tp-icon-btn { flex: none; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 5px; color: inherit; background: transparent; cursor: pointer; opacity: .7; }
  .tp-toggle { margin: -3px -4px -3px 0; }
  .tp-icon-btn { margin: -3px -4px -3px 0; }
  .tp-icon-btn svg { width: 14px; height: 14px; }
  .tp-toggle:hover, .tp-icon-btn:hover:not(:disabled) { background: color-mix(in srgb, currentColor 12%, transparent); opacity: 1; }
  .tp-icon-btn-danger:hover:not(:disabled) { color: var(--tp-danger); background: color-mix(in srgb, var(--tp-danger) 14%, transparent); }
  .tp-icon-btn:disabled { cursor: default; opacity: .35; }
  .tp-toggle:focus-visible, .tp-icon-btn:focus-visible, .tp-btn:focus-visible, .tp-action-btn:focus-visible, .tp-retry:focus-visible { outline: 2px solid var(--tp-active); outline-offset: 2px; }
  .tp-toggle span { width: 6px; height: 6px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(45deg) translate(-1px,-1px); }
  .tp-toggle-open span { transform: rotate(225deg) translate(-1px,-1px); }
  .tp-description { margin: 9px 0 0; opacity: .72; font-size: 11px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .tp-description[hidden] { display: none; }
  .tp-row-actions { display: flex; flex-wrap: wrap; gap: 6px; margin: -2px 0 10px 25px; }
  .tp-action-btn { display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 1px solid color-mix(in srgb, currentColor 20%, transparent); border-radius: 5px; color: inherit; background: color-mix(in srgb, currentColor 5%, transparent); cursor: pointer; }
  .tp-action-btn svg { width: 14px; height: 14px; }
  .tp-action-btn:hover:not(:disabled) { background: color-mix(in srgb, currentColor 12%, transparent); }
  .tp-action-btn:disabled { cursor: default; opacity: .45; }
  .tp-action-btn-danger { color: var(--tp-danger); border-color: color-mix(in srgb, var(--tp-danger) 40%, transparent); }
  .tp-action-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--tp-danger) 14%, transparent); }
  .tp-notice { margin: 0 0 10px; padding: 9px 12px; border-radius: 8px; background: color-mix(in srgb, var(--tp-success) 14%, transparent); font-size: 11px; }
  .tp-notice-error { background: color-mix(in srgb, var(--tp-danger) 16%, transparent); }
  .tp-confirm { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 16px; border-bottom: 1px solid color-mix(in srgb, var(--tp-danger) 25%, transparent); background: color-mix(in srgb, var(--tp-danger) 10%, transparent); font-size: 11px; }
  .tp-confirm-actions { display: flex; align-items: center; gap: 6px; }
  .tp-btn { padding: 5px 10px; border: 1px solid color-mix(in srgb, currentColor 22%, transparent); border-radius: 6px; color: inherit; background: transparent; font-size: 11px; line-height: 1.4; cursor: pointer; }
  .tp-btn:hover:not(:disabled) { background: color-mix(in srgb, currentColor 10%, transparent); }
  .tp-btn:disabled { cursor: default; opacity: .5; }
  .tp-btn-danger { color: var(--tp-danger); border-color: color-mix(in srgb, var(--tp-danger) 45%, transparent); background: color-mix(in srgb, var(--tp-danger) 12%, transparent); }
  .tp-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--tp-danger) 22%, transparent); }
  .tp-state { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 16px; box-sizing: border-box; text-align: center; }
  .tp-state p { margin: 0; opacity: .65; font-size: 12px; }
  .tp-inline-error { margin: 0 0 10px; padding: 10px 12px; border-radius: 8px; background: color-mix(in srgb, var(--tp-danger) 16%, transparent); font-size: 11px; }
  .tp-retry { padding: 6px 12px; border: 1px solid color-mix(in srgb, currentColor 22%, transparent); border-radius: 6px; color: inherit; background: color-mix(in srgb, currentColor 8%, transparent); font-size: 11px; cursor: pointer; }
  .tp-retry:hover { background: color-mix(in srgb, currentColor 14%, transparent); }
  .tp-standard .tp-card { background: color-mix(in srgb, currentColor 5%, transparent); }
  .tp-standard .tp-row, .tp-standard .tp-row-active, .tp-standard .tp-row-blocked, .tp-standard .tp-row-paused, .tp-standard .tp-row-skipped { background: transparent; }
  .tp-standard .tp-row + .tp-row { border-top: 1px solid color-mix(in srgb, currentColor 10%, transparent); border-radius: 0; }
  .tp-standard .tp-bar { background-color: color-mix(in srgb, currentColor 75%, transparent); }
  .tp-standard .tp-total, .tp-standard .tp-total-done, .tp-standard .tp-chip { color: inherit; }
  .tp-standard .tp-icon, .tp-standard .tp-icon-paused { border-color: currentColor; color: inherit; opacity: .65; }
  .tp-standard .tp-icon-done { color: inherit; background: transparent; }
  .tp-standard .tp-action-btn-danger { color: inherit; border-color: color-mix(in srgb, currentColor 20%, transparent); }
  .tp-standard .tp-action-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, currentColor 12%, transparent); }
  .tp-standard .tp-notice, .tp-standard .tp-notice-error, .tp-standard .tp-inline-error { color: inherit; background: color-mix(in srgb, currentColor 8%, transparent); }
  .tp-standard .tp-confirm { border-bottom-color: color-mix(in srgb, currentColor 12%, transparent); background: color-mix(in srgb, currentColor 6%, transparent); }
  .tp-standard .tp-btn-danger { color: inherit; border-color: color-mix(in srgb, currentColor 22%, transparent); background: transparent; }
  .tp-standard .tp-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, currentColor 10%, transparent); }
  .tp-standard .tp-track-active-empty { background-image: linear-gradient(100deg, transparent 20%, color-mix(in srgb, currentColor 50%, transparent) 50%, transparent 80%); }
  @keyframes task-progress-pulse { 0%, 100% { opacity: .5; transform: scale(.88); } 50% { opacity: 1; transform: scale(1.12); } }
  @keyframes task-progress-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
  @media (pointer: coarse) {
    .tp-toggle, .tp-icon-btn { width: 36px; height: 36px; margin: -10px -8px -10px 0; }
    .tp-btn { padding: 9px 12px; }
    .tp-action-btn { width: 34px; height: 34px; }
    .tp-retry { padding: 10px 14px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .tp-icon-active, .tp-bar-active, .tp-track-active-empty { animation: none; }
    .tp-bar-active, .tp-track-active-empty { background-image: none; }
    .tp-bar, .tp-row { transition: none; }
  }
`;

type RealtimePayload = { threadId?: unknown } | null;
type PlanChangeAction = 'skip' | 'remove' | 'move_up' | 'move_down' | 'reopen';
type ExpansionOverrides = Record<string, boolean>;

const OVERRIDES_PREFIX = 'task-progress:overrides:';

function loadExpansionOverrides(threadId: string): ExpansionOverrides {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${OVERRIDES_PREFIX}${threadId}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const overrides: ExpansionOverrides = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'boolean') overrides[key] = value;
    }
    return overrides;
  } catch {
    return {};
  }
}

function saveExpansionOverrides(threadId: string, overrides: ExpansionOverrides) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${OVERRIDES_PREFIX}${threadId}`, JSON.stringify(overrides));
  } catch {
    // Storage can be unavailable or full; expansion preferences are best-effort.
  }
}

function StepRow({
  step: s,
  index,
  bar,
  expanded,
  paused,
  busy,
  canMoveUp,
  canMoveDown,
  onRequestChange,
  descriptionId,
  onToggle,
}: {
  step: PlanStep;
  index: number;
  bar: (value: number, state: StepStatus | 'paused' | undefined, active: boolean, label: string) => React.ReactNode;
  expanded: boolean;
  paused: boolean;
  busy: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onRequestChange: (action: PlanChangeAction) => void;
  descriptionId: string;
  onToggle: () => void;
}) {
  const state = getStepState(s);
  const isPaused = state === 'active' && paused;
  const iconState = isPaused ? 'paused' : state;
  const reopenLabel = state === 'skipped' ? 'Restore step' : state === 'blocked' ? 'Resume step' : 'Reopen step';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = `${descriptionId}-actions`;

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (menuRef.current?.contains(target) || menuButtonRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const requestChange = (action: PlanChangeAction) => {
    onRequestChange(action);
  };

  return (
    <div
      className={`tp-row ${state === 'active' && !isPaused ? 'tp-row-active' : ''} ${state === 'blocked' ? 'tp-row-blocked' : ''} ${isPaused ? 'tp-row-paused' : ''} ${state === 'skipped' ? 'tp-row-skipped' : ''}`}
    >
      <div className="tp-row-head">
        <span className={`tp-icon tp-icon-${iconState}`} aria-hidden="true">
          {state === 'done' && (
            <svg viewBox="0 0 12 12" fill="none">
              <path d="M2.5 6.1 4.8 8.3 9.5 3.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          {isPaused && (
            <svg viewBox="0 0 12 12" fill="none">
              <path d="M4.1 3.1v5.8M7.9 3.1v5.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          )}
          {state === 'skipped' && (
            <svg viewBox="0 0 12 12" fill="none">
              <path d="M3 6h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          )}
        </span>
        <span className="tp-step-title">
          {state === 'active' ? (isPaused ? 'Paused: ' : 'In progress: ') : state === 'blocked' ? 'Blocked: ' : state === 'skipped' ? 'Skipped: ' : ''}
          {s.title}
        </span>
        <span className="tp-percent">{s.percent}%</span>
        <button
          ref={menuButtonRef}
          type="button"
          className="tp-icon-btn tp-menu-btn"
          aria-label={`Actions for ${s.title}`}
          title="Step actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          disabled={busy}
          onClick={() => setMenuOpen(open => !open)}
        >
          <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <circle cx="3.2" cy="8" r="1.1" />
            <circle cx="8" cy="8" r="1.1" />
            <circle cx="12.8" cy="8" r="1.1" />
          </svg>
        </button>
        {s.description && state !== 'blocked' && (
          <button
            type="button"
            className={`tp-toggle ${expanded ? 'tp-toggle-open' : ''}`}
            aria-expanded={expanded}
            aria-controls={descriptionId}
            aria-label={`${expanded ? 'Collapse' : 'Show'} description: ${s.title}`}
            title={`${expanded ? 'Collapse' : 'Show'} description`}
            onClick={onToggle}
          >
            <span aria-hidden="true" />
          </button>
        )}
      </div>
      {menuOpen && (
        <div className="tp-row-actions" id={menuId} ref={menuRef} role="menu" aria-label={`Actions for ${s.title}`}>
          {canMoveUp && state !== 'done' && (
            <button
              type="button"
              role="menuitem"
              className="tp-action-btn"
              aria-label="Move step up"
              title="Move step up"
              onClick={() => requestChange('move_up')}
              disabled={busy}
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M8 12.5v-9M4.5 7 8 3.5 11.5 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {canMoveDown && state !== 'done' && (
            <button
              type="button"
              role="menuitem"
              className="tp-action-btn"
              aria-label="Move step down"
              title="Move step down"
              onClick={() => requestChange('move_down')}
              disabled={busy}
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M8 3.5v9M4.5 9 8 12.5 11.5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {(state === 'done' || state === 'blocked' || state === 'skipped') && (
            <button
              type="button"
              role="menuitem"
              className="tp-action-btn"
              aria-label={reopenLabel}
              title={reopenLabel}
              onClick={() => requestChange('reopen')}
              disabled={busy}
            >
              {state === 'blocked' ? (
                <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M5 4.2 12 8l-7 3.8V4.2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4.2 6.1A4.2 4.2 0 1 1 5.5 11.4M4.2 3.2v3h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          )}
          {state !== 'done' && state !== 'skipped' && (
            <button
              type="button"
              role="menuitem"
              className="tp-action-btn"
              aria-label="Skip step (keep in plan)"
              title="Skip step (keep in plan)"
              onClick={() => requestChange('skip')}
              disabled={busy}
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4.5 4.5 10 8l-5.5 3.5v-7ZM11.8 4v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {state !== 'done' && (
            <button
              type="button"
              role="menuitem"
              className="tp-action-btn tp-action-btn-danger"
              aria-label="Remove step from plan"
              title="Remove step from plan"
              onClick={() => requestChange('remove')}
              disabled={busy}
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8h6l.5-8M6.8 7v3.5M9.2 7v3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
      )}
      <div className="tp-body">
        {bar(s.percent, isPaused ? 'paused' : state, state === 'active' && !isPaused, `Step progress ${index + 1}: ${s.title}`)}
        {s.description && (
          <p className="tp-description" id={descriptionId} hidden={!expanded}>
            {s.description}
          </p>
        )}
      </div>
    </div>
  );
}

function Progress({ threadId }: { threadId: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const { values: settings } = useSettings();
  const { mode } = experimental_useCodeTheme();
  const connectionState = useRealtimeConnectionState();
  const threadState = experimental_useThread(threadId);
  const displayStatus = threadState.status === 'ready' ? (threadState.thread.runtime?.displayStatus ?? threadState.thread.status) : null;
  const workPaused =
    threadState.status === 'ready' &&
    displayStatus !== null &&
    displayStatus !== 'active' &&
    displayStatus !== 'pending' &&
    displayStatus !== 'starting' &&
    displayStatus !== 'provisioning' &&
    displayStatus !== 'waiting-for-host';
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [overrides, setOverrides] = useState<ExpansionOverrides>(() => loadExpansionOverrides(threadId));
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [changeBusyKey, setChangeBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const requestIdRef = useRef(0);
  const previousConnectionRef = useRef(connectionState);
  const threadIdRef = useRef(threadId);
  threadIdRef.current = threadId;
  const baseId = useId();

  const load = useCallback(
    (showLoading = false) => {
      const requestId = ++requestIdRef.current;
      if (showLoading) setLoading(true);
      rpc.call('get_plan', { threadId }).then(
        r => {
          if (requestId !== requestIdRef.current) return;
          setPlan(r.plan);
          setError('');
          setLoading(false);
        },
        () => {
          if (requestId !== requestIdRef.current) return;
          setError('Failed to load plan');
          setLoading(false);
        },
      );
    },
    [rpc, threadId],
  );

  useEffect(() => {
    setPlan(null);
    setError('');
    setLoading(true);
    setOverrides(loadExpansionOverrides(threadId));
    setConfirmClear(false);
    setClearing(false);
    setChangeBusyKey(null);
    setNotice(null);
    load(true);
    return () => {
      requestIdRef.current += 1;
    };
  }, [load, threadId]);

  useEffect(() => {
    const previous = previousConnectionRef.current;
    previousConnectionRef.current = connectionState;
    if (previous === 'reconnecting' && connectionState === 'connected') load();
  }, [connectionState, load]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useRealtime('task-progress-changed', payload => {
    const data = payload as RealtimePayload;
    if (data && typeof data === 'object' && data.threadId === threadId) load();
  });

  const retry = useCallback(() => {
    setError('');
    load(plan === null);
  }, [load, plan]);

  const updateOverrides = useCallback(
    (updater: (previous: ExpansionOverrides) => ExpansionOverrides) => {
      setOverrides(previous => {
        const next = updater(previous);
        saveExpansionOverrides(threadId, next);
        return next;
      });
    },
    [threadId],
  );

  const clearPlan = useCallback(() => {
    if (clearing) return;
    setClearing(true);
    rpc.call('clear_plan', { threadId }).then(
      () => {
        if (threadIdRef.current !== threadId) return;
        requestIdRef.current += 1;
        setPlan(null);
        setLoading(false);
        setOverrides({});
        saveExpansionOverrides(threadId, {});
        setError('');
        setConfirmClear(false);
      },
      () => {
        if (threadIdRef.current !== threadId) return;
        setConfirmClear(false);
        setError('Failed to clear plan');
      },
    ).finally(() => {
      if (threadIdRef.current === threadId) setClearing(false);
    });
  }, [clearing, rpc, threadId]);

  const requestPlanChange = useCallback(
    (action: PlanChangeAction, stepIndex: number, stepTitle: string) => {
      if (changeBusyKey) return;
      const key = `${stepIndex}:${stepTitle}`;
      setChangeBusyKey(key);
      setNotice(null);
      rpc.call('request_plan_change', { threadId, action, stepIndex, stepTitle }).then(
        () => {
          // The plan changes only when the agent calls task_progress_update.
        },
        (reason: unknown) => {
          if (threadIdRef.current !== threadId) return;
          const message = reason instanceof Error && reason.message ? reason.message : 'Failed to send the instruction to the agent.';
          setNotice({ kind: 'error', text: message });
        },
      ).finally(() => {
        if (threadIdRef.current === threadId) setChangeBusyKey(previous => (previous === key ? null : previous));
      });
    },
    [changeBusyKey, rpc, threadId],
  );

  const panelClass = `tp-panel ${settings?.theme === 'standard' ? 'tp-standard' : ''} ${mode === 'light' ? 'tp-light' : ''}`;

  if (!plan) {
    return (
      <section className={panelClass}>
        <style>{PANEL_STYLES}</style>
        {loading ? (
          <div className="tp-state" role="status" aria-live="polite">
            <p>Loading plan…</p>
          </div>
        ) : error ? (
          <div className="tp-state">
            <p role="alert">{error}</p>
            <button type="button" className="tp-retry" onClick={retry}>
              Retry
            </button>
          </div>
        ) : (
          <div className="tp-state">
            <p>Your plan will appear here when the agent starts a complex task.</p>
          </div>
        )}
      </section>
    );
  }

  const progress = getPlanProgress(plan);
  const statusCounts = getPlanStatusCounts(plan);
  const summaryStatuses: StepStatus[] = ['done', 'active', 'blocked', 'pending', 'skipped'];
  const occurrences = new Map<string, number>();
  const stepKeys = plan.steps.map(s => {
    const occurrence = occurrences.get(s.title) ?? 0;
    occurrences.set(s.title, occurrence + 1);
    return `${s.title}#${occurrence}`;
  });
  const described = plan.steps
    .map((s, i) => {
      if (!s.description) return null;
      const key = stepKeys[i]!;
      const blocked = getStepState(s) === 'blocked';
      return {
        key,
        id: `${baseId}-desc-${i}`,
        blocked,
        expanded: blocked ? true : (overrides[key] ?? true),
      };
    })
    .filter((entry): entry is { key: string; id: string; blocked: boolean; expanded: boolean } => entry !== null);
  const describedByKey = new Map(described.map(entry => [entry.key, entry]));
  const collapsible = described.filter(entry => !entry.blocked);
  const allExpanded = collapsible.length > 0 && collapsible.every(entry => entry.expanded);
  const bar = (value: number, state: StepStatus | 'paused' | undefined, active: boolean, label?: string) => (
    <div
      className={`tp-track ${active && value === 0 ? 'tp-track-active-empty' : ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
    >
      <div
        className={`tp-bar ${active ? 'tp-bar-active' : ''} ${state === 'done' || value === 100 ? 'tp-bar-done' : ''} ${state === 'blocked' ? 'tp-bar-blocked' : ''} ${state === 'paused' ? 'tp-bar-paused' : ''} ${state === 'skipped' ? 'tp-bar-skipped' : ''}`}
        style={{ width: `${value}%` }}
      />
    </div>
  );

  return (
    <section className={panelClass}>
      <style>{PANEL_STYLES}</style>
      {error && (
        <div className="tp-inline-error" role="alert">
          {error}{' '}
          <button type="button" className="tp-retry" onClick={retry}>
            Refresh
          </button>
        </div>
      )}
      {notice && (
        <div className={`tp-notice ${notice.kind === 'error' ? 'tp-notice-error' : ''}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          {notice.text}
        </div>
      )}
      <div className="tp-card">
        <header className="tp-header">
          <div className="tp-heading">
            <strong className="tp-title">{plan.title}</strong>
            <div className="tp-heading-actions">
              <strong
                className={`tp-total ${progress.complete ? 'tp-total-done' : ''}`}
                aria-label={progress.complete ? 'Plan complete' : undefined}
              >
                {progress.complete ? (
                  <span className="tp-icon tp-icon-done" aria-hidden="true">
                    <svg viewBox="0 0 12 12" fill="none">
                      <path d="M2.5 6.1 4.8 8.3 9.5 3.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                ) : (
                  `${progress.percent}%`
                )}
              </strong>
              {collapsible.length > 0 && (
                <button
                  type="button"
                  className={`tp-toggle ${allExpanded ? 'tp-toggle-open' : ''}`}
                  aria-label={allExpanded ? 'Collapse all descriptions' : 'Expand all descriptions'}
                  title={allExpanded ? 'Collapse all descriptions' : 'Expand all descriptions'}
                  aria-expanded={allExpanded}
                  aria-controls={collapsible.map(entry => entry.id).join(' ')}
                  onClick={() =>
                    updateOverrides(previous => {
                      const next = { ...previous };
                      for (const entry of collapsible) next[entry.key] = !allExpanded;
                      return next;
                    })
                  }
                >
                  <span aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="tp-icon-btn tp-icon-btn-danger"
                onClick={() => setConfirmClear(true)}
                disabled={clearing}
                aria-label="Clear plan"
                title="Clear plan"
              >
                <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8h6l.5-8M6.8 7v3.5M9.2 7v3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          </div>
          {bar(progress.percent, progress.complete ? 'done' : undefined, false, 'Plan progress')}
          <div className="tp-summary" aria-live="polite">
            <p className="tp-caption">
              {progress.completedSteps} / {progress.totalSteps} completed
              {statusCounts.skipped > 0 ? ` · ${statusCounts.skipped} skipped` : ''}
            </p>
            <div className="tp-chips">
              {summaryStatuses
                .filter(status => statusCounts[status] > 0)
                .map(status => (
                  <span
                    key={status}
                    className={`tp-chip tp-chip-${status === 'active' && workPaused ? 'paused' : status}`}
                  >
                    <span className="tp-chip-dot" aria-hidden="true" />
                    {statusCounts[status]} {status === 'active' && workPaused ? 'paused' : status}
                  </span>
                ))}
            </div>
          </div>
        </header>
        {confirmClear && (
          <div
            className="tp-confirm"
            role="alertdialog"
            aria-label="Clear plan confirmation"
            onKeyDown={event => {
              if (event.key === 'Escape' && !clearing) setConfirmClear(false);
            }}
          >
            <span>Clear this plan?</span>
            <div className="tp-confirm-actions">
              <button type="button" className="tp-btn" onClick={() => setConfirmClear(false)} disabled={clearing} autoFocus>
                Cancel
              </button>
              <button type="button" className="tp-btn tp-btn-danger" onClick={clearPlan} disabled={clearing}>
                {clearing ? 'Clearing…' : 'Clear'}
              </button>
            </div>
          </div>
        )}
        <p className="tp-label">Tasks</p>
        <div className="tp-list">
          {plan.steps.map((s, i) => {
            const key = stepKeys[i]!;
            const entry = describedByKey.get(key);
            const expanded = entry?.expanded ?? false;
            return (
              <StepRow
                key={`${threadId}:${key}`}
                step={s}
                index={i}
                bar={bar}
                expanded={expanded}
                paused={workPaused}
                busy={changeBusyKey !== null}
                canMoveUp={i > 0}
                canMoveDown={i < plan.steps.length - 1}
                onRequestChange={action => requestPlanChange(action, i, s.title)}
                descriptionId={`${baseId}-desc-${i}`}
                onToggle={() => updateOverrides(previous => ({ ...previous, [key]: !expanded }))}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default definePluginApp(app => {
  app.slots.experimental_tab({
    context: { kind: 'thread' },
    availability: 'fixed',
    id: 'task-progress',
    title: 'Progress',
    icon: 'ListTodo',
    component: Progress,
    layout: 'flush',
  });
});
