"use client";

import { useEffect, useRef, useState } from "react";
import { dayLabel, isWeekend } from "../dates";
import { STANDARD_DAY, extraHoursOn, fmtHours, type DayExtra } from "../extras";

/**
 * Overtime or TOIL for one person-day (the Planner's DayHoursPanel). On the
 * day, not a job: a nine-hour day is three or four jobs, and the extra ninety
 * minutes belongs to none of them. Optional: closing it leaves the day as it
 * was. Overtime and TOIL replace each other. Everyone may bank TOIL; only
 * those marked for it see Overtime.
 */
export interface DayHoursPanelProps {
  name: string;
  date: string;
  /** Everything on the board for this person-day. */
  dayTotal: number;
  entry: DayExtra | null;
  overtimeEligible: boolean;
  /** Away that day: every hour worked is extra. */
  dayOff: boolean;
  anchor: { x: number; y: number };
  onSave(kind: "overtime" | "toil_accrued", hours: number, notes: string): Promise<void>;
  onClear(): Promise<void>;
  onClose(): void;
}

const STEP = 0.5;

export function DayHoursPanel(p: DayHoursPanelProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const suggested = extraHoursOn(p.dayTotal, p.date, p.dayOff);
  const [hours, setHours] = useState(p.entry?.hours ?? suggested);
  const [notes, setNotes] = useState(p.entry?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const nothingExpected = p.dayOff || isWeekend(p.date);
  const max = Math.max(8, Math.ceil(Math.max(hours, suggested) + 2));

  useEffect(() => {
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) p.onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") p.onClose(); };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); };
  }, [p]);

  async function save(kind: "overtime" | "toil_accrued") {
    if (hours <= 0) { setProblem("Set some hours first."); return; }
    setBusy(true);
    setProblem(null);
    try { await p.onSave(kind, hours, notes.trim()); p.onClose(); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }
  async function clear() {
    setBusy(true);
    try { await p.onClear(); p.onClose(); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }

  const l = dayLabel(p.date);
  const left = Math.min(p.anchor.x, (typeof window === "undefined" ? 1200 : window.innerWidth) - 300);
  const top = Math.min(p.anchor.y + 8, (typeof window === "undefined" ? 800 : window.innerHeight) - 340);
  return (
    <div ref={ref} className="tbh" role="dialog" aria-label={`Extra hours for ${p.name}`} style={{ left: Math.max(8, left), top: Math.max(8, top) }}>
      <div className="tbh-head"><b>{p.name}</b><span className="tb-quiet">{l.weekday} {l.day} {l.month}</span></div>
      <p className="tb-quiet tbh-say">
        {fmtHours(p.dayTotal)} on the board{nothingExpected ? (p.dayOff ? ", on a day off: every hour is extra." : ", at the weekend: every hour is extra.") : `, ${fmtHours(STANDARD_DAY)} expected.`}
      </p>
      <label className="tbh-hours">
        <span>Extra hours <b>{fmtHours(hours)}</b></span>
        <input type="range" min={0} max={max} step={STEP} value={hours} onChange={(e) => setHours(Number(e.target.value))} />
      </label>
      <input className="tbh-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Note (optional)" maxLength={1000} />
      {problem && <p className="tb-error" role="alert">{problem}</p>}
      <div className="tbh-actions">
        {p.overtimeEligible && (
          <button type="button" className="tbh-ot" aria-pressed={p.entry?.kind === "overtime"} disabled={busy} onClick={() => save("overtime")}>Overtime</button>
        )}
        <button type="button" className="tbh-toil" aria-pressed={p.entry?.kind === "toil_accrued"} disabled={busy} onClick={() => save("toil_accrued")}>Bank as TOIL</button>
        {p.entry && <button type="button" className="tbp-link" disabled={busy} onClick={clear}>Not extra after all</button>}
      </div>
    </div>
  );
}
