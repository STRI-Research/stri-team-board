"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { londonToday, NEWS_REACTIONS, shiftDay, type NewsDay, type NewsKind, type NewsNote } from "../news";

export interface NewsPageProps {
  /** The day to start on, from `administration().newsDay(actor, date)`. */
  initial: NewsDay;
  /** Another day's notes (through this app's server, as the person). */
  loadDay: (date: string) => Promise<NewsDay>;
  /** Post a note as the person. Throw an Error whose message says why not. Leave it out (v0.10.0:
   *  every team app but Administration) and the page only reads: notes are posted in Administration. */
  post?: (input: { body: string; kind: NewsKind; date: string }) => Promise<void>;
  /** Delete one of the person's own notes. Left out with `post`. */
  remove?: (id: string) => Promise<void>;
  /** Administration's news page, offered when `post` is left out. */
  postHref?: string;
  /** Put the person's emoji on a note, or take it off; returns the note. */
  react: (id: string, emoji: string) => Promise<NewsNote>;
  /** One to three notes from a dictation (Administration's AI); offered when the day says `ai`. */
  suggest?: (transcript: string) => Promise<string[]>;
}

const longDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const time = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

type Recognition = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };

/**
 * The day's news and H&S in any team's app: step through the days, post a
 * note for today or a later day (typed, dictated, or drafted by AI), react,
 * and delete your own. Standing announcements are kept in Administration.
 */
export function NewsPage({ initial, loadDay, post, remove, react, suggest, postHref }: NewsPageProps) {
  const today = londonToday();
  const [day, setDay] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<NewsKind>("news");
  const [forDate, setForDate] = useState(initial.date);
  const [ideas, setIdeas] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [palette, setPalette] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const [canDictate, setCanDictate] = useState(false);
  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setCanDictate(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    return () => rec.current?.stop();
  }, []);

  async function go(date: string) {
    setLoading(true);
    setSaid(null);
    try {
      const d = await loadDay(date);
      setDay(d);
      if (!open) setForDate(date);
    } catch (e) {
      setSaid({ ok: false, text: e instanceof Error ? e.message : "Could not load that day." });
    } finally {
      setLoading(false);
    }
  }

  async function doing(job: () => Promise<void>, ok?: string) {
    setBusy(true);
    setSaid(null);
    try {
      await job();
      if (ok) setSaid({ ok: true, text: ok });
    } catch (e) {
      setSaid({ ok: false, text: e instanceof Error ? e.message : "That did not save. Try again." });
    } finally {
      setBusy(false);
    }
  }

  const close = () => { setOpen(false); setBody(""); setIdeas(null); setKind("news"); setForDate(day.date); };

  const send = (texts: string[]) => doing(async () => {
    for (const t of texts.filter((x) => x.trim())) await post!({ body: t.trim(), kind, date: forDate });
    close();
    await go(day.date);
  }, texts.length > 1 ? `Posted ${texts.length} notes.` : "Posted.");

  function dictate() {
    if (listening) { rec.current?.stop(); return; }
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-GB"; r.continuous = true; r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript.trim();
        if (e.results[i].isFinal && t) setBody((b) => (b ? `${b} ${t}` : t));
      }
    };
    r.onend = () => setListening(false);
    r.onerror = (e) => { if (e.error === "not-allowed") setSaid({ ok: false, text: "The browser was not allowed to use the microphone." }); };
    rec.current = r;
    r.start();
    setListening(true);
  }

  async function toggle(n: NewsNote, emoji: string) {
    setPalette(null);
    try {
      const fresh = await react(n.id, emoji);
      setDay((d) => ({ ...d, notes: d.notes.map((x) => (x.id === n.id ? fresh : x)) }));
    } catch (e) {
      setSaid({ ok: false, text: e instanceof Error ? e.message : "That did not save." });
    }
  }

  const rel = day.date === today ? "Today" : day.date === shiftDay(today, -1) ? "Yesterday" : day.date === shiftDay(today, 1) ? "Tomorrow" : day.date > today ? "Coming up" : "Past";

  return (
    <div className="tbw">
      <div className="tbw-head">
        <button type="button" className="tbw-btn" onClick={() => go(shiftDay(day.date, -1))} aria-label="The day before" disabled={loading}>←</button>
        <h2>{longDay(day.date)}</h2>
        <button type="button" className="tbw-btn" onClick={() => go(shiftDay(day.date, 1))} aria-label="The day after" disabled={loading}>→</button>
        <span className={`tbw-tag${day.date === today ? " tbw-tag--now" : ""}`}>{rel}</span>
        {day.date !== today && <button type="button" className="tbw-link" onClick={() => go(today)}>Back to today</button>}
      </div>

      {post ? (
      <div className="tbw-card">
        {!open ? (
          <button type="button" className="tbw-open" onClick={() => { setForDate(day.date < today ? today : day.date); setOpen(true); }}>+ Post a note for today or a later day</button>
        ) : (
          <form className="tbw-compose" onSubmit={(e: FormEvent) => { e.preventDefault(); void send([body]); }}>
            <div className="tbw-bar">
              <span className="tbw-switch" role="tablist" aria-label="Kind">
                <button type="button" role="tab" aria-selected={kind === "news"} onClick={() => setKind("news")}>News</button>
                <button type="button" role="tab" aria-selected={kind === "hs"} className="tbw-hs" onClick={() => setKind("hs")}>⚠ H&amp;S</button>
              </span>
              <label>For <input type="date" value={forDate} min={today} onChange={(e) => setForDate(e.target.value)} aria-label="The day it is for" /></label>
              {canDictate && <button type="button" className={`tbw-btn${listening ? " tbw-btn--live" : ""}`} aria-pressed={listening} onClick={dictate}>{listening ? "Stop dictating" : "Dictate"}</button>}
              {suggest && day.ai && (
                <button type="button" className="tbw-btn" disabled={busy || !body.trim()}
                  onClick={() => doing(async () => setIdeas(await suggest(body)))}>Polish with AI</button>
              )}
              <button type="button" className="tbw-link tbw-push" onClick={close}>Cancel</button>
            </div>
            <textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} aria-label="Note" autoFocus
              placeholder="Drying day today: keep an eye on moisture levels. / Delivery due at 3pm." />
            {ideas && ideas.length > 0 && (
              <div className="tbw-ideas">
                <p className="tbw-eyebrow">Suggestions: edit, post or skip</p>
                {ideas.map((t, i) => (
                  <div key={i} className="tbw-idea">
                    <textarea rows={2} value={t} aria-label={`Suggestion ${i + 1}`} onChange={(e) => setIdeas(ideas.map((v, j) => (j === i ? e.target.value : v)))} />
                    <span>
                      <button type="button" className="tbw-link" disabled={busy || !t.trim()} onClick={() => doing(async () => {
                        await post!({ body: t.trim(), kind, date: forDate });
                        setIdeas((xs) => xs && xs.filter((_, j) => j !== i));
                        await go(day.date);
                      }, "Posted.")}>Post</button>
                      <button type="button" className="tbw-link" onClick={() => setIdeas(ideas.filter((_, j) => j !== i))}>Skip</button>
                    </span>
                  </div>
                ))}
                <button type="button" className="tbw-btn" disabled={busy} onClick={() => void send(ideas)}>Post all</button>
              </div>
            )}
            <div className="tbw-bar">
              <button type="submit" className="tbw-btn tbw-btn--primary" disabled={busy || !body.trim()}>{busy ? "Posting…" : "Post note"}</button>
            </div>
          </form>
        )}
        {said && <p className={said.ok ? "tbw-ok" : "tbw-bad"} role="status">{said.text}</p>}
      </div>
      ) : (
        <p className="tbw-card tbw-readonly">
          News and H&amp;S are posted in Administration.{postHref && <> <a className="tbw-link" href={postHref} target="_blank" rel="noopener">Post one there</a></>}
        </p>
      )}

      <div className="tbw-card" aria-busy={loading || undefined}>
        <p className="tbw-eyebrow">{day.notes.length === 1 ? "1 note" : `${day.notes.length} notes`}</p>
        {day.notes.length === 0 ? <p className="tbw-empty">No notes for this day.</p> : (
          <ul className="tbw-notes">
            {day.notes.map((n) => (
              <li key={n.id} className={`tbw-note tbw-note--${n.kind}`}>
                {n.kind === "hs" && <span className="tbw-kind">⚠ H&amp;S</span>}
                <p className="tbw-body">{n.body}</p>
                <p className="tbw-meta">
                  {n.author ?? "Administration"} · {time(n.createdAt)}
                  {n.mine && remove && <> · <button type="button" className="tbw-link tbw-del" disabled={busy}
                    onClick={() => { if (confirm("Delete your note?")) void doing(async () => { await remove(n.id); await go(day.date); }, "Deleted."); }}>Delete</button></>}
                </p>
                <div className="tbw-reacts">
                  {n.reactions.map((r) => (
                    <button key={r.emoji} type="button" className="tbw-react" aria-pressed={r.mine} title={r.names.join(", ")} onClick={() => toggle(n, r.emoji)}>
                      <span aria-hidden>{r.emoji}</span> {r.count}<span className="tbw-sr"> from {r.names.join(", ")}</span>
                    </button>
                  ))}
                  <button type="button" className="tbw-react tbw-react--add" aria-expanded={palette === n.id} onClick={() => setPalette(palette === n.id ? null : n.id)}>+ React</button>
                  {palette === n.id && (
                    <span className="tbw-palette" role="group" aria-label="Reactions">
                      {NEWS_REACTIONS.map((e) => <button key={e} type="button" onClick={() => toggle(n, e)} aria-label={`React ${e}`}>{e}</button>)}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
