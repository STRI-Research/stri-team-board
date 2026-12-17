"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";

/**
 * A window you can move by its title bar, as the Planner's job allocator
 * (stri-planning striux-ui, FloatingPanel). Opt-in through TeamBoard's
 * `movable` (v0.13.0).
 *
 * The window is placed by its container (centred, in the Consulting
 * Planner); this only adds an offset from there. The offset is shared by
 * every window and kept in the browser, so switching the add window between
 * Job and Time away, or opening the next job, finds it where you left it.
 * It is pulled back inside the screen whenever it would leave it, and a
 * double-click on the title bar puts it back in the middle.
 */

const KEY = "stri-board-window";
const MARGIN = 12;
type Offset = { x: number; y: number };

const shared = new Map<string, Offset>();
function load(key: string): Offset {
  const known = shared.get(key);
  if (known) return known;
  let o: Offset = { x: 0, y: 0 };
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? "null") as Offset | null;
    if (saved && typeof saved.x === "number" && typeof saved.y === "number") o = saved;
  } catch { /* private mode */ }
  shared.set(key, o);
  return o;
}
function save(key: string, o: Offset) {
  shared.set(key, o);
  try { window.localStorage.setItem(key, JSON.stringify(o)); } catch { /* private mode */ }
}

/** `key`: windows sharing a key share a place (the job and away windows do; the allocator has its own). */
export function useMovable<T extends HTMLElement = HTMLFormElement>(enabled: boolean, key = KEY) {
  const ref = useRef<T | null>(null);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const drag = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);

  /** Keep the whole window on screen: shift the offset back by however far it spills over. */
  const clamp = useCallback((o: Offset): Offset => {
    const el = ref.current;
    if (!el) return o;
    const r = el.getBoundingClientRect();
    // Where the window sits with no offset at all: as drawn, less the offset it is drawn with.
    const cur = offsetNow.current;
    const baseX = r.left - cur.x, baseY = r.top - cur.y;
    const minX = MARGIN - baseX, maxX = window.innerWidth - MARGIN - r.width - baseX;
    const minY = MARGIN - baseY, maxY = window.innerHeight - MARGIN - Math.min(r.height, 48) - baseY;
    return {
      x: Math.round(Math.min(Math.max(o.x, Math.min(minX, maxX)), Math.max(minX, maxX))),
      y: Math.round(Math.min(Math.max(o.y, minY), Math.max(minY, maxY))),
    };
  }, []);
  const offsetNow = useRef(offset);
  offsetNow.current = offset;

  // Open where the last window was left, kept on this screen.
  useEffect(() => {
    if (!enabled) return;
    const o = clamp(load(key));
    setOffset(o);
    const onResize = () => setOffset((cur) => { const c = clamp(cur); save(key, c); return c; });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [enabled, clamp, key]);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || e.button !== 0) return;
    if ((e.target as Element).closest("button, a, input, select, textarea")) return;
    e.preventDefault();
    drag.current = { px: e.clientX, py: e.clientY, ox: offsetNow.current.x, oy: offsetNow.current.y };
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      setOffset(clamp({ x: d.ox + ev.clientX - d.px, y: d.oy + ev.clientY - d.py }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      drag.current = null;
      save(key, offsetNow.current);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const onDoubleClick = (e: ReactMouseEvent<HTMLElement>) => {
    if (!enabled || (e.target as Element).closest("button, a, input, select, textarea")) return;
    setOffset({ x: 0, y: 0 });
    save(key, { x: 0, y: 0 });
  };

  return {
    ref,
    style: enabled ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined,
    handle: enabled
      ? { onPointerDown, onDoubleClick, "data-movable": true, title: "Drag to move. Double-click to put it back in the middle." }
      : {},
  };
}
