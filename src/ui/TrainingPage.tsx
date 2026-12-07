"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { markdownBlocks, trainingLength, type MdRun, type MyTraining, type TrainingItem, type TrainingSession } from "../training";

export interface TrainingPageProps {
  /** The signed-in person's training, from `administration().myTraining(actor)`. */
  mine: MyTraining;
  /** Open one session (through this app's server, as the person). */
  loadSession: (id: string) => Promise<TrainingSession | null>;
  /** Record that the person has read a session's outline. Throw an Error whose message says why not. */
  markRead: (id: string, readSeconds: number) => Promise<void>;
  /** Where this app serves a training file (a route behind its own sign-in that calls `trainingFile`). */
  fileHref: (path: string) => string;
  /** Called after something changed, so the app can reload `mine`. */
  onChanged?: () => void;
  /** A session to open straight away: a ticker card that links to training opens it here. */
  initialOpenId?: string | null;
}

const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function Runs({ r }: { r: MdRun[] }) {
  return <>{r.map((x, i) => (x.bold ? <strong key={i}>{x.text}</strong> : <span key={i}>{x.text}</span>))}</>;
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="tbt-prose">
      {markdownBlocks(text).map((b, i) =>
        b.kind === "h" ? <h4 key={i}><Runs r={b.text} /></h4>
          : b.kind === "p" ? <p key={i}><Runs r={b.text} /></p>
          : b.kind === "ul" ? <ul key={i}>{b.items.map((it, j) => <li key={j}><Runs r={it} /></li>)}</ul>
          : <ol key={i}>{b.items.map((it, j) => <li key={j}><Runs r={it} /></li>)}</ol>)}
    </div>
  );
}

/**
 * The signed-in person's own training, in any team's app: what to read next,
 * what is coming up, and what they have done. Opening a session shows its
 * outline, record and resources, and lets them mark the outline as read.
 */
export function TrainingPage({ mine, loadSession, markRead, fileHref, onChanged, initialOpenId }: TrainingPageProps) {
  const [openId, setOpenId] = useState<string | null>(initialOpenId ?? null);
  const [session, setSession] = useState<TrainingSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const opened = useRef(0);

  useEffect(() => {
    if (!openId) { setSession(null); return; }
    let live = true;
    setLoading(true);
    setSaid(null);
    loadSession(openId)
      .then((s) => { if (live) { setSession(s); opened.current = Date.now(); if (!s) setSaid({ ok: false, text: "That session is no longer there." }); } })
      .catch((e: unknown) => live && setSaid({ ok: false, text: e instanceof Error ? e.message : "Could not open it." }))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [openId, loadSession]);

  async function read() {
    if (!session) return;
    setSaving(true);
    try {
      await markRead(session.id, Math.round((Date.now() - opened.current) / 1000));
      setSession({ ...session, you: { attended: session.you?.attended ?? false, selfStudied: true, completedAt: new Date().toISOString() } });
      setSaid({ ok: true, text: "Marked as read. Thank you." });
      onChanged?.();
    } catch (e) {
      setSaid({ ok: false, text: e instanceof Error ? e.message : "That did not save. Try again." });
    } finally {
      setSaving(false);
    }
  }

  const done = mine.attended.length + mine.selfStudied.length;
  const row = (t: TrainingItem, extra?: ReactNode) => (
    <li key={t.id}>
      <button type="button" className="tbt-item" aria-current={openId === t.id ? "true" : undefined} onClick={() => setOpenId(t.id)}>
        <span className="tbt-item__title">{t.title}</span>
        <span className="tbt-item__meta">
          {t.kind === "self-study" ? "Self-study" : day(t.sessionDate)}
          {t.durationMinutes ? ` · ${trainingLength(t.durationMinutes)}` : ""}
          {t.ledBy ? ` · ${t.ledBy}` : ""}
          {extra}
        </span>
      </button>
    </li>
  );

  return (
    <div className="tbt">
      <div className="tbt-stats">
        <div><b>{mine.available.length}</b><span>to read</span></div>
        <div><b>{mine.planned.length}</b><span>coming up</span></div>
        <div><b>{done}</b><span>done</span></div>
      </div>
      <div className="tbt-cols">
        <div className="tbt-lists">
          <section>
            <h3>To read in your own time</h3>
            {mine.available.length ? <ul>{mine.available.map((t) => row(t))}</ul> : <p className="tbt-empty">Nothing waiting. You are up to date.</p>}
          </section>
          {mine.planned.length > 0 && (
            <section>
              <h3>Coming up</h3>
              <ul>{mine.planned.map((t) => row(t))}</ul>
            </section>
          )}
          <section>
            <h3>Done</h3>
            {done === 0 ? <p className="tbt-empty">Nothing recorded yet.</p> : (
              <ul>
                {mine.attended.map((t) => row(t, <span className="tbt-tag">Attended</span>))}
                {mine.selfStudied.filter((s) => !mine.attended.some((a) => a.id === s.id))
                  .map((t) => row(t, <span className="tbt-tag">Read {day(t.completedAt)}</span>))}
              </ul>
            )}
          </section>
        </div>

        <div className="tbt-panel" aria-live="polite">
          {!openId && <p className="tbt-empty">Choose a session to read it.</p>}
          {openId && loading && <p className="tbt-empty">Opening…</p>}
          {said && <p className={said.ok ? "tbt-ok" : "tbt-bad"} role="status">{said.text}</p>}
          {openId && !loading && session && (
            <article>
              <p className="tbt-eyebrow">
                {session.kind === "self-study" ? "Self-study" : session.status === "planned" ? "Planned" : "Session"} · {day(session.sessionDate)}
                {session.durationMinutes ? ` · ${trainingLength(session.durationMinutes)}` : ""}
              </p>
              <h2>{session.title}</h2>
              {session.ledBy && <p className="tbt-meta">Led by {session.ledBy}</p>}

              {session.outline ? (
                <>
                  {session.outline.summary && <p className="tbt-summary">{session.outline.summary}</p>}
                  <ol className="tbt-points">
                    {session.outline.points.map((p, i) => (
                      <li key={i}>
                        <h4>{p.heading}</h4>
                        <p>{p.body}</p>
                        {p.sources.length > 0 && (
                          <p className="tbt-meta">From: {p.sources.map((s, j) => <span key={s.url}>{j > 0 && ", "}<a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></span>)}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                  <div className="tbt-read">
                    {session.you?.attended ? <span className="tbt-tag">You attended this</span>
                      : session.you?.selfStudied ? <span className="tbt-tag">You have read this</span>
                      : <button type="button" className="tbt-btn" disabled={saving} onClick={read}>{saving ? "Saving…" : "I have read this"}</button>}
                  </div>
                </>
              ) : session.notes ? null : <p className="tbt-empty">There is nothing to read for this one yet.</p>}

              {session.notes && (
                <details className="tbt-record" open={!session.outline}>
                  <summary>Training record</summary>
                  <Markdown text={session.notes} />
                </details>
              )}

              {session.resources.length > 0 && (
                <section className="tbt-resources">
                  <h3>Resources</h3>
                  <ul>
                    {session.resources.map((r) => (
                      <li key={r.id}>
                        {r.kind === "note" ? <><strong>{r.title}</strong>{r.content && <p className="tbt-note">{r.content}</p>}</>
                          : <a href={r.file ? fileHref(r.file) : r.url ?? "#"} target="_blank" rel="noreferrer">{r.title}</a>}
                        <span className="tbt-meta"> · {r.kind === "file" ? "File" : r.kind === "link" ? "Link" : "Note"}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
