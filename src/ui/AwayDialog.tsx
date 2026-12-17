"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { addDays, isWeekend } from "../dates";
import { STANDARD_DAY_HOURS } from "../layout";
import { useMovable } from "./movable";
import type { AwaySource } from "../store";
import { AWAY_REASONS, AWAY_REASON_LABELS, type AwayReason, type MarkAway } from "../types";

/**
 * Mark someone away: the Planner's MarkAwayDialog (Sam, 4 Dec 2026: "keep it
 * like the planner"). The reason and note go to Research Administration; the
 * board only ever shows a neutral Away, WFH or Off-site.
 */

export interface AwayDialogProps {
  /** Whom it may be for: the people the signed-in person may mark. */
  people: { id: string; name: string; guest?: boolean }[];
  personId: string;
  date: string;
  /** "Whole team" marks everyone in `people` but guests (a bank holiday, say). */
  allowWholeTeam: boolean;
  source: AwaySource;
  onMark(input: MarkAway): Promise<boolean>;
  onClose(): void;
  /** Above the form: the add window's Job / Time away tabs (v0.12.0). */
  tabs?: ReactNode;
  /** Who sees the reason, in the app's own words. */
  note?: ReactNode;
  /** Move the window by its title bar (v0.13.0). */
  movable?: boolean;
  /** Inside the allocator (v0.14.0): the form alone, no backdrop or title bar. */
  embedded?: boolean;
  /** Saved: the allocator goes back to its list; a dialog closes. */
  onSaved?(): void;
  /** The kind of absence to start on: chosen from the allocator's list (v0.17.0). */
  initialReason?: AwayReason;
}

const HALF_HOUR = 0.5;
const round = (h: number) => Math.round(h * 100) / 100;
const fmt = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(2).replace(/0$/, "")}h`;

export function AwayDialog({ people, personId: first, date, allowWholeTeam, source, onMark, onClose, tabs, note, movable, embedded, onSaved, initialReason }: AwayDialogProps) {
  const mv = useMovable(!!movable);
  const [personId, setPersonId] = useState(first);
  const [wholeTeam, setWholeTeam] = useState(false);
  const [reason, setReason] = useState<AwayReason>(initialReason ?? "annual_leave");
  const [startDate, setStart] = useState(date);
  const [endDate, setEnd] = useState(date);
  const [includeWeekends, setWeekends] = useState(false);
  const [notes, setNotes] = useState("");
  const [balances, setBalances] = useState<Record<string, number> | null>(null);
  const [toilHours, setToilHours] = useState(STANDARD_DAY_HOURS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isToil = reason === "toil";
  const team = people.filter((p) => !p.guest);

  // The balance is the first question when booking TOIL, so it is shown before anything is booked.
  useEffect(() => {
    if (!isToil || balances || !source.balances) return;
    let gone = false;
    source.balances().then((b) => { if (!gone) setBalances(b); }).catch(() => { if (!gone) setBalances({}); });
    return () => { gone = true; };
  }, [isToil, balances, source]);

  /** Working days in the range: what a whole-day booking draws down. */
  const days = useMemo(() => {
    let n = 0;
    for (let d = startDate, guard = 370; d && endDate && d <= endDate && guard > 0; d = addDays(d, 1), guard--) {
      if (includeWeekends || !isWeekend(d)) n++;
    }
    return n;
  }, [startDate, endDate, includeWeekends]);
  // Follow the range, so a two-day booking defaults to two days' worth.
  useEffect(() => { setToilHours(round(days * STANDARD_DAY_HOURS)); }, [days]);

  const balance = balances?.[personId];

  async function save(e: FormEvent) {
    e.preventDefault();
    if (endDate < startDate) { setError("The last day is before the first."); return; }
    if (days === 0) { setError("There are no working days in that range. Tick Include weekends to mark a weekend."); return; }
    setSaving(true);
    setError(null);
    const ok = await onMark({
      personIds: wholeTeam ? team.map((p) => p.id) : [personId],
      startDate, endDate, reason, notes, includeWeekends,
      toilHours: isToil ? toilHours : undefined,
    }).catch((err: unknown) => { setError(err instanceof Error ? err.message : String(err)); return false; });
    setSaving(false);
    if (ok) (onSaved ?? onClose)();
  }

  const reasonField = (
    <label className="tb-field">
      <span>{initialReason ? "Kind of absence" : "Reason"}</span>
      <select value={reason} onChange={(e) => setReason(e.target.value as AwayReason)}>
        {AWAY_REASONS.map((r) => <option key={r} value={r}>{AWAY_REASON_LABELS[r]}</option>)}
      </select>
    </label>
  );

  const body = (
      <form ref={mv.ref} style={mv.style} className={embedded ? "tb-embedded" : "tb-panel tb-dialog"} role={embedded ? undefined : "dialog"}
        aria-modal={embedded ? undefined : true} aria-label={embedded ? "Absence" : undefined} aria-labelledby={embedded ? undefined : "tb-away-title"} onSubmit={save}
        onKeyDown={(e) => !embedded && e.key === "Escape" && onClose()}>
        {!embedded && <header className="tb-panel-head" {...mv.handle}>
          <h2 id="tb-away-title">Mark away</h2>
          <button type="button" className="tb-panel-x" onClick={onClose} aria-label="Close">×</button>
        </header>}
        {tabs}
        <div className="tb-panel-body">
          <p className="tb-panel-note">
            {note ?? <>The board shows only Away, WFH or Off-site. The reason and note are seen on Research Administration&apos;s
            Absence tab, by the person, and by their team&apos;s admins.</>}
          </p>
          {initialReason && reasonField}
          <label className="tb-field">
            <span>Who</span>
            <select value={personId} onChange={(e) => setPersonId(e.target.value)} disabled={wholeTeam} autoFocus>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {allowWholeTeam && team.length > 1 && (
            <label className="tb-check">
              <input type="checkbox" checked={wholeTeam} onChange={(e) => setWholeTeam(e.target.checked)} />
              Whole team ({team.length} people), for a bank holiday say
            </label>
          )}
          <div className="tb-field-row tb-field-row-even">
            <label className="tb-field">
              <span>From</span>
              <input type="date" value={startDate} required
                onChange={(e) => { setStart(e.target.value); if (e.target.value > endDate) setEnd(e.target.value); }} />
            </label>
            <label className="tb-field">
              <span>To</span>
              <input type="date" value={endDate} min={startDate} required onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          <label className="tb-check">
            <input type="checkbox" checked={includeWeekends} onChange={(e) => setWeekends(e.target.checked)} />
            Include weekends <span className="tb-quiet">(skipped unless ticked)</span>
          </label>
          {!initialReason && reasonField}
          {isToil && (
            <fieldset className="tb-toil">
              <legend>Time off in lieu</legend>
              {!wholeTeam && (
                <p className="tb-toil-balance">
                  Balance <b>{balance === undefined ? (balances ? "not available" : "…") : fmt(balance)}</b>
                </p>
              )}
              <div className="tb-toil-take">
                <span>Take</span>
                <button type="button" onClick={() => setToilHours((h) => round(Math.max(0, h - HALF_HOUR)))} disabled={toilHours <= 0} aria-label="Half an hour less">−</button>
                <b aria-live="polite">{fmt(toilHours)}</b>
                <button type="button" onClick={() => setToilHours((h) => round(h + HALF_HOUR))} aria-label="Half an hour more">+</button>
                {[
                  { label: "30 min", hours: 0.5 },
                  { label: "half day", hours: STANDARD_DAY_HOURS / 2 },
                  { label: days > 1 ? `${days} days` : "full day", hours: round(Math.max(1, days) * STANDARD_DAY_HOURS) },
                ].map((p) => (
                  <button key={p.label} type="button" aria-pressed={toilHours === p.hours} onClick={() => setToilHours(p.hours)}>{p.label}</button>
                ))}
              </div>
              {!wholeTeam && balance !== undefined && (
                <p className="tb-quiet">{toilHours > 0 ? `Leaves ${fmt(round(balance - toilHours))}.` : "Nothing comes off the balance."}</p>
              )}
              {!wholeTeam && balance !== undefined && toilHours > balance && (
                <p className="tb-warn">That is more than the {fmt(balance)} banked. It still saves, and the balance goes negative: worth agreeing first.</p>
              )}
            </fieldset>
          )}
          <label className="tb-field">
            <span>Private note (optional)</span>
            <textarea rows={2} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {error && <p className="tb-error" role="alert">{error}</p>}
        </div>
        <footer className="tb-panel-foot">
          <span className="tb-spacer" />
          <button type="button" onClick={onClose} disabled={saving}>{embedded ? "Back" : "Cancel"}</button>
          <button type="submit" className="tb-primary" disabled={saving}>{saving ? "Saving…" : embedded ? "Add absence" : "Mark away"}</button>
        </footer>
      </form>
  );
  if (embedded) return body;
  return (
    <div className="tb-panel-backdrop tb-dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {body}
    </div>
  );
}
