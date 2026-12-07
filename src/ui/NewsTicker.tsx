"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { applyVote, type TickerItem } from "../news";

export interface NewsTickerProps {
  /** The day's ticker, from `administration().newsTicker(actor)`. */
  items: TickerItem[];
  /** Where this app serves an announcement's image (a route behind its own sign-in that calls `newsFile`). */
  imageHref: (path: string) => string;
  /** Where this app opens a training session (its Training page, with the session open). */
  trainingHref: (id: string) => string;
  /** The signed-in person's thumbs on a note. Leave out for a ticker without votes. Throw to undo. */
  onVote?: (noteId: string, vote: "up" | "down" | null) => Promise<void>;
  /** Shown when there is nothing on the ticker. */
  emptyText?: string;
  /** Where the bar remembers being folded away (localStorage), per app. */
  storageKey?: string;
  /** Cards scrolled per second. */
  speed?: number;
}

/**
 * The news bar under every team's board, as the Planner had it: H&S first in
 * red, standing announcements and flashing cards ahead, then the day's news.
 * It scrolls, pauses under the pointer or keyboard focus, and stands still
 * for anyone who has asked their system for less motion. Clicking a card
 * opens its training session or link; the thumbs are the person's own.
 */
export function NewsTicker({ items: given, imageHref, trainingHref, onVote, emptyText, storageKey = "stri-news-ticker", speed = 65 }: NewsTickerProps) {
  const [items, setItems] = useState(given);
  const [folded, setFolded] = useState(false);
  const [still, setStill] = useState(false);
  useEffect(() => setItems(given), [given]);
  useEffect(() => {
    try { setFolded(window.localStorage.getItem(`${storageKey}:folded`) === "1"); } catch { /* private mode */ }
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    setStill(!!mq?.matches);
    const on = (e: MediaQueryListEvent) => setStill(e.matches);
    mq?.addEventListener?.("change", on);
    return () => mq?.removeEventListener?.("change", on);
  }, [storageKey]);

  function fold(next: boolean) {
    setFolded(next);
    try { window.localStorage.setItem(`${storageKey}:folded`, next ? "1" : "0"); } catch { /* private mode */ }
  }

  async function vote(item: TickerItem, v: "up" | "down" | null) {
    if (!onVote) return;
    const before = items;
    setItems((xs) => xs.map((x) => (x.id === item.id ? applyVote(x, v) : x)));
    try { await onVote(item.id, v); } catch { setItems(before); }
  }

  return (
    <section className="tbn" aria-label="News and H&S" data-folded={folded || undefined}>
      {folded ? (
        <button type="button" className="tbn-unfold" onClick={() => fold(false)} aria-expanded="false">
          News and H&amp;S · {items.length ? `${items.length} item${items.length === 1 ? "" : "s"}` : "nothing today"} <span aria-hidden>▾</span>
        </button>
      ) : (
        <>
          {items.length === 0 ? (
            <p className="tbn-empty">{emptyText ?? "Nothing on the ticker today."}</p>
          ) : still ? (
            <ul className="tbn-row tbn-row--still">
              {items.map((i) => <li key={i.id}><Card item={i} imageHref={imageHref} trainingHref={trainingHref} onVote={onVote ? (v) => vote(i, v) : undefined} /></li>)}
            </ul>
          ) : (
            <Marquee items={items} speed={speed} render={(i) => <Card item={i} imageHref={imageHref} trainingHref={trainingHref} onVote={onVote ? (v) => vote(i, v) : undefined} />} />
          )}
          <button type="button" className="tbn-fold" onClick={() => fold(true)} aria-expanded="true" aria-label="Fold the news bar away" title="Fold away">▴</button>
        </>
      )}
    </section>
  );
}

function Marquee({ items, speed, render }: { items: TickerItem[]; speed: number; render: (i: TickerItem) => ReactNode }) {
  const track = useRef<HTMLUListElement>(null);
  const paused = useRef(false);
  // Enough copies that one copy is wider than the bar: the wrap at one
  // copy's width then lands the next copy exactly where the first began.
  const copies = Math.max(3, Math.ceil(16 / Math.max(1, items.length)));

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let offset = 0, last = performance.now(), raf = 0;
    el.style.transform = "translate3d(0,0,0)";
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (!paused.current) {
        offset -= speed * dt;
        const width = el.scrollWidth / copies;
        while (width > 0 && offset <= -width) offset += width;
        el.style.transform = `translate3d(${offset.toFixed(2)}px,0,0)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [items, copies, speed]);

  const pause = (p: boolean) => () => { paused.current = p; };
  return (
    <div className="tbn-window" onMouseEnter={pause(true)} onMouseLeave={pause(false)} onFocus={pause(true)} onBlur={pause(false)}>
      <ul ref={track} className="tbn-row">
        {Array.from({ length: copies }, (_, c) => items.map((i) => (
          // Only the first copy is read out or reached by keyboard; the rest are the loop.
          <li key={`${c}-${i.id}`} aria-hidden={c > 0 || undefined} inert={c > 0 || undefined}>{render(i)}</li>
        )))}
      </ul>
    </div>
  );
}

function Card({ item: i, imageHref, trainingHref, onVote }: {
  item: TickerItem; imageHref: (p: string) => string; trainingHref: (id: string) => string; onVote?: (v: "up" | "down" | null) => void;
}) {
  // ESTATE-TEMP(T20): `imageUrl` is an image still at its Planner address.
  const img = i.imageFile ? imageHref(i.imageFile) : i.imageUrl;
  const face = (
    <>
      {img
        ? <img className="tbn-img" src={img} alt="" />
        : <span className="tbn-icon" aria-hidden>{i.kind === "hs" ? "⚠" : i.recurring ? "📣" : "📰"}</span>}
      <span className="tbn-text">
        <span className="tbn-title">{i.kind === "hs" && <span className="tbn-sr">Health and safety: </span>}{i.title}</span>
        {i.author && <span className="tbn-by">{i.author}</span>}
      </span>
    </>
  );
  const href = i.link ? ("trainingId" in i.link ? trainingHref(i.link.trainingId) : i.link.url) : null;
  const outside = !!i.link && "url" in i.link;
  return (
    <div className={`tbn-card tbn-card--${i.kind}${i.highlight ? " tbn-card--flash" : ""}`} title={i.more ? i.body : undefined}>
      {href
        ? <a className="tbn-face" href={href} {...(outside ? { target: "_blank", rel: "noreferrer" } : {})}>{face}</a>
        : <span className="tbn-face">{face}</span>}
      {onVote && i.source === "note" && (
        <span className="tbn-votes">
          <button type="button" aria-pressed={i.you === "up"} onClick={() => onVote(i.you === "up" ? null : "up")} title="Useful" aria-label={`Useful (${i.up})`}>👍 {i.up}</button>
          <button type="button" aria-pressed={i.you === "down"} onClick={() => onVote(i.you === "down" ? null : "down")} title="Not useful" aria-label={`Not useful (${i.down})`}>👎 {i.down}</button>
        </span>
      )}
    </div>
  );
}
