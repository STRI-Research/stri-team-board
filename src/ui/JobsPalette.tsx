"use client";

import { useMemo, useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import type { JobTemplateOption } from "../types";

/**
 * The team's standard jobs by category (the Planner's jobs rail): drag one
 * onto a day to make the job there, or into the week plan. Standard jobs and
 * categories are kept in Research Administration's Task Management.
 */
export const TEMPLATE_DRAG = "tmpl::";

export function JobsPalette({ templates, onClose }: { templates: JobTemplateOption[]; onClose(): void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const groups = useMemo(() => {
    const m = new Map<string, JobTemplateOption[]>();
    for (const t of templates) {
      if (search && !t.name.toLowerCase().includes(search.toLowerCase())) continue;
      const k = t.category || "Other jobs";
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, l]) => [k, l.sort((a, b) => a.name.localeCompare(b.name))] as const);
  }, [templates, search]);
  return (
    <aside className="tbj" aria-label="Standard jobs">
      <header className="tbj-head">
        <b>Jobs</b>
        <span className="tb-quiet">drag onto a day</span>
        <span className="tb-spacer" />
        <button type="button" className="tbp-link" onClick={onClose} aria-label="Hide the jobs" title="Hide the jobs">‹</button>
      </header>
      <input className="tbj-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a job…" aria-label="Find a job" />
      {!groups.length && <p className="tb-quiet">{templates.length ? "Nothing matches." : "No standard jobs yet. They're kept in Administration's Task Management."}</p>}
      {groups.map(([cat, list]) => (
        <section key={cat} className="tbj-cat">
          <button type="button" className="tbj-cat-head" aria-expanded={open === cat || !!search} onClick={() => setOpen(open === cat ? null : cat)}>
            <span className="tbj-chev" aria-hidden /><span className="tbj-cat-name">{cat}</span><span className="tb-quiet">{list.length}</span>
          </button>
          {(open === cat || !!search) && <div className="tbj-list">{list.map((t) => <Chip key={t.id} t={t} />)}</div>}
        </section>
      ))}
    </aside>
  );
}

function Chip({ t }: { t: JobTemplateOption }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `${TEMPLATE_DRAG}${t.id}`, data: { template: t } });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className="tbj-chip" data-dragging={isDragging || undefined}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 70 } : undefined}
      title={`Drag "${t.name}" onto a day`}>
      <span>{t.name}</span>{t.hours != null && <span className="tb-quiet">{t.hours}h est.</span>}
    </div>
  );
}
