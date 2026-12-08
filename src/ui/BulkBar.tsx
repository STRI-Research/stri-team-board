"use client";

import { useState } from "react";
import type { BoardRow } from "../layout";
import type { JobPatch, JobStatus } from "../types";

/**
 * Several jobs changed at once (the Planner's BulkActions): Ctrl or Cmd and
 * click cards to pick them, then set their status, person or day.
 */
export function BulkBar({ count, rows, canEditRow, onApply, onClear }: {
  count: number;
  rows: BoardRow[];
  canEditRow(rowId: string): boolean;
  onApply(patch: JobPatch): Promise<void>;
  onClear(): void;
}) {
  const [action, setAction] = useState<"" | "status" | "assignee" | "date">("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  async function apply() {
    if (!action || !value) return;
    setBusy(true);
    const patch: JobPatch = action === "status" ? { status: value as JobStatus } : action === "assignee" ? { assigneeId: value } : { date: value };
    await onApply(patch);
    setBusy(false);
    setAction("");
    setValue("");
  }
  return (
    <div className="tb-bulk" role="toolbar" aria-label="Selected jobs">
      <b>{count} selected</b>
      <select value={action} onChange={(e) => { setAction(e.target.value as typeof action); setValue(""); }} aria-label="Change">
        <option value="">Choose…</option>
        <option value="status">Set status</option>
        <option value="assignee">Assign to</option>
        <option value="date">Set date</option>
      </select>
      {action === "status" && (
        <select value={value} onChange={(e) => setValue(e.target.value)} aria-label="Status">
          <option value="">Choose…</option>
          {["Scheduled", "In Progress", "Completed", "Cancelled"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      )}
      {action === "assignee" && (
        <select value={value} onChange={(e) => setValue(e.target.value)} aria-label="Assign to">
          <option value="">Choose…</option>
          {rows.filter((r) => !r.planned && canEditRow(r.id)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      )}
      {action === "date" && <input type="date" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Date" />}
      <button type="button" className="tb-primary" disabled={!action || !value || busy} onClick={apply}>{busy ? "Applying…" : "Apply"}</button>
      <button type="button" onClick={onClear} disabled={busy}>Clear</button>
    </div>
  );
}
