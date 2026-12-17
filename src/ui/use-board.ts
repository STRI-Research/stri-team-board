"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, calendarDays, calendarStep, step, today, visibleDays, type ViewMode } from "../dates";
import type { JobStore } from "../store";
import type { BoardJob, JobPatch, NewJob, Team } from "../types";

/**
 * The board's state: which days are in view and this team's jobs for them,
 * kept in step with the tool's store. Moves are optimistic and roll back if
 * the store refuses (as the Planner's optimisticUpdate).
 */
/** `calendar`: the week is Monday to Sunday and the month a calendar month (v0.16.0), not rolling from the start day. */
export function useBoard(team: Team, store: JobStore, opts: { mode?: ViewMode; start?: string; calendar?: boolean } = {}) {
  const [mode, setMode] = useState<ViewMode>(opts.mode ?? "week");
  const [start, setStart] = useState(opts.start ?? today());
  const [jobs, setJobs] = useState<BoardJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;

  const days = useMemo(() => (opts.calendar ? calendarDays(start, mode) : visibleDays(start, mode)), [start, mode, opts.calendar]);
  const from = days[0];
  const to = days[days.length - 1];

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    setError(null);
    try {
      const list = await store.list(team, from, to);
      if (mine === seq.current) setJobs(list);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [store, team, from, to]);

  useEffect(() => { void refresh(); }, [refresh]);
  // Changes made elsewhere (another app, the phone) show without a reload: on coming back to the
  // window, and every two minutes while it is in view.
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") void refresh(); };
    const t = window.setInterval(again, 120_000);
    window.addEventListener("focus", again);
    return () => { window.clearInterval(t); window.removeEventListener("focus", again); };
  }, [refresh]);

  const update = useCallback(async (id: string, patch: JobPatch): Promise<boolean> => {
    const was = jobsRef.current.find((j) => j.id === id);
    setJobs((list) => list.map((j) => (j.id === id ? { ...j, ...patch } : j)));
    try {
      await store.update(id, patch);
      void refresh();
      return true;
    } catch (e) {
      // Put back only this job, so a move made meanwhile is not undone too.
      if (was) setJobs((list) => list.map((j) => (j.id === id ? was : j)));
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, [store, refresh]);

  const create = useCallback(async (input: Omit<NewJob, "team">) => {
    try {
      const job = await store.create({ ...input, team });
      setJobs((list) => [...list, job]);
      void refresh();
      return job;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [store, team, refresh]);

  const remove = useCallback(async (id: string): Promise<boolean> => {
    if (!store.remove) return false;
    const was = jobsRef.current.find((j) => j.id === id);
    setJobs((list) => list.filter((j) => j.id !== id));
    try {
      await store.remove(id);
      void refresh();
      return true;
    } catch (e) {
      if (was) setJobs((list) => [...list, was]);
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, [store, refresh]);

  return {
    team, mode, remove, setMode, days, jobs, loading, error, refresh, update, create,
    prev: () => setStart((s) => (opts.calendar ? calendarStep(s, mode, -1) : addDays(s, -step(mode)))),
    next: () => setStart((s) => (opts.calendar ? calendarStep(s, mode, 1) : addDays(s, step(mode)))),
    goToday: () => setStart(today()),
    goTo: setStart,
  };
}

export type BoardState = ReturnType<typeof useBoard>;
