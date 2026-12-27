import { useLayoutEffect, useRef, useState } from 'react';

type Preview = {
  from: number;
  to: number;
  shift: number;
  slot: number;
  keyboard: boolean;
  offset?: number;
};

function layout(list: HTMLDivElement, from: number) {
  const panel = list.closest<HTMLElement>('.tp-panel')!;
  const header = panel.querySelector<HTMLElement>('.tp-header')!;
  // Layout offsets stay fixed as the rows translate to make room.
  const rows = Array.from(list.querySelectorAll<HTMLElement>('.tp-row'));
  const source = rows[from];
  const shift = source.offsetHeight + (rows[1].offsetTop - rows[0].offsetTop - rows[0].offsetHeight);
  const slot = (to: number) => rows[to].offsetTop + (to > from ? rows[to].offsetHeight - source.offsetHeight : 0);
  return { panel, header, rows, source, shift, slot };
}

export function useStepDrag(revision: string | undefined, move: (from: number, to: number) => void) {
  const listRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const stopPointer = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    setPreview(null);
    return () => stopPointer.current?.();
  }, [revision]);

  function start(event: React.PointerEvent<HTMLButtonElement>, from: number) {
    if (event.button !== 0 || event.isPrimary === false || stopPointer.current || preview) return;
    const list = listRef.current!;
    const handle = event.currentTarget;
    const { pointerId, clientY: startY } = event;
    handle.setPointerCapture?.(pointerId);
    let active = false;
    let to = from;
    let frame = 0;
    let grab = 0;
    let lastY = startY;

    function update() {
      const { panel, header, rows, source, shift, slot } = layout(list, from);
      const bounds = panel.getBoundingClientRect();
      const top = Math.max(bounds.top, header.getBoundingClientRect().bottom);
      const edge = Math.min(42, (bounds.bottom - top) / 4);
      const scroll = Math.max(-12, Math.min(12,
        (Math.min(0, lastY - top - edge) + Math.max(0, lastY - bounds.bottom + edge)) / 3,
      ));
      const previous = panel.scrollTop;
      if (scroll) panel.scrollTop += scroll;

      const y = lastY - list.getBoundingClientRect().top;
      const next = rows.filter((row, i) => i !== from && y > row.offsetTop + row.offsetHeight / 2).length;
      list.style.setProperty('--tp-lift', `${y - grab - source.offsetTop}px`);
      if (!active || next !== to) {
        active = true;
        to = next;
        setPreview({ from, to, shift, slot: slot(to), keyboard: false });
      }
      if (panel.scrollTop !== previous) frame = window.requestAnimationFrame(update);
    }

    function track(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      if (!active) {
        if (Math.abs(e.clientY - startY) < 4) return;
        grab = startY - handle.closest('.tp-row')!.getBoundingClientRect().top;
      }
      lastY = e.clientY;
      window.cancelAnimationFrame(frame);
      update();
    }

    function stop() {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', track);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', cancelPointer);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
      handle.removeEventListener('lostpointercapture', cancelPointer);
      if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
      list.style.removeProperty('--tp-lift');
      stopPointer.current = null;
    }

    function cancel() {
      stop();
      setPreview(null);
    }

    function cancelPointer(e: PointerEvent) {
      if (e.pointerId === pointerId) cancel();
    }

    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    }

    function drop(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      const bounds = list.closest('.tp-panel')!.getBoundingClientRect();
      const inside = e.clientX >= bounds.left && e.clientX <= bounds.right &&
        e.clientY >= bounds.top && e.clientY <= bounds.bottom;
      if (active && inside && lastY !== e.clientY) track(e);
      cancel();
      if (active && inside && to !== from) move(from, to);
    }

    stopPointer.current = stop;
    window.addEventListener('pointermove', track);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', cancelPointer);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    handle.addEventListener('lostpointercapture', cancelPointer);
  }

  function keyDown(event: React.KeyboardEvent, from: number) {
    if (stopPointer.current) return;
    const confirm = event.key === ' ' || event.key === 'Enter';
    if (!preview && !confirm) return;
    const { panel, header, rows, source, shift, slot } = layout(listRef.current!, from);
    const current = preview?.to ?? from;
    const destinations: Record<string, number> = {
      ArrowUp: current - 1, ArrowDown: current + 1, Home: 0, End: rows.length - 1,
    };
    if (!confirm && event.key !== 'Escape' && !(event.key in destinations)) return;
    event.preventDefault();
    event.stopPropagation();
    if (confirm && event.repeat) return;
    if (event.key === 'Escape' || (confirm && preview)) {
      setPreview(null);
      if (confirm && current !== from) move(from, current);
      return;
    }
    const to = Math.max(0, Math.min(rows.length - 1, destinations[event.key] ?? from));
    const top = listRef.current!.getBoundingClientRect().top + slot(to);
    const above = top - header.getBoundingClientRect().bottom - 6;
    const below = top + source.offsetHeight - panel.getBoundingClientRect().bottom + 6;
    if (above < 0 || below > 0) panel.scrollTop += above < 0 ? above : below;
    setPreview({ from, to, shift, slot: slot(to), keyboard: true, offset: slot(to) - source.offsetTop });
  }

  function rowStyle(index: number): React.CSSProperties | undefined {
    if (!preview) return;
    const { from, to, shift, keyboard } = preview;
    if (from === index) {
      const offset = keyboard ? `${preview.offset}px` : 'var(--tp-lift)';
      return { transform: `translateY(${offset})` };
    }
    if (from < index && index <= to) return { transform: `translateY(-${shift}px)` };
    if (to <= index && index < from) return { transform: `translateY(${shift}px)` };
  }

  function handleProps(index: number): React.ButtonHTMLAttributes<HTMLButtonElement> {
    return {
      'aria-pressed': preview?.from === index,
      onPointerDown: event => start(event, index),
      onKeyDown: event => keyDown(event, index),
      onBlur: () => { if (preview?.keyboard) setPreview(null); },
    };
  }

  return { listRef, preview, handleProps, rowStyle };
}
