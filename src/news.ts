/**
 * News and H&S, as Research Administration gives it to each team's app
 * (v0.6.0). Administration keeps the record: the day's notes, reactions, and
 * standing announcements. Every app shows the ticker, and its people post a
 * note for the day and react, as they could in the Planner.
 */

export type NewsKind = "news" | "hs";

/** One card on the ticker. */
export interface TickerItem {
  id: string;
  /** A day's note (people react to it), or a standing announcement. */
  source: "note" | "announcement";
  kind: NewsKind;
  /** The ticker's face: the first 140 characters, cut at a word. */
  title: string;
  more: boolean;
  body: string;
  author: string | null;
  /** An image in Administration's private store: serve it with `newsFile` behind this app's sign-in. */
  imageFile: string | null;
  /** ESTATE-TEMP(T20): an image still at its Planner address, until the production copy moves it. */
  imageUrl: string | null;
  /** A training session (open it on this app's Training page) or a web page. */
  link: { trainingId: string; title: string | null } | { url: string } | null;
  /** Flash the card. */
  highlight: boolean;
  recurring: boolean;
  up: number;
  down: number;
  /** The signed-in person's own thumbs on a note. */
  you: "up" | "down" | null;
}

export interface NewsReaction { emoji: string; count: number; names: string[]; mine: boolean }

/** A day's note, as a team's app shows it. */
export interface NewsNote {
  id: string;
  body: string;
  date: string;
  kind: NewsKind;
  author: string | null;
  /** The app it was posted from, or null when posted in Administration. */
  via: string | null;
  createdAt: string;
  /** The signed-in person wrote it (and so may delete it). */
  mine: boolean;
  reactions: NewsReaction[];
}

export interface NewsDay {
  date: string;
  /** Whether Administration's AI can turn a dictation into notes (`suggestNotes`). */
  ai: boolean;
  notes: NewsNote[];
}

/** The emoji people react with (the Planner's palette). The ticker's thumbs are 👍 and 👎. */
export const NEWS_REACTIONS = ["👍", "❤️", "😀", "🎉", "🙏", "💪", "👀", "🌞"] as const;

/** Today in London, YYYY-MM-DD. */
export function londonToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
}

export function shiftDay(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * A thumbs vote on a ticker card, applied to its counts before the server
 * answers: the old vote comes off, the new one goes on.
 */
export function applyVote(item: TickerItem, vote: "up" | "down" | null): TickerItem {
  const next = { ...item };
  if (item.you === "up") next.up = Math.max(0, next.up - 1);
  if (item.you === "down") next.down = Math.max(0, next.down - 1);
  if (vote === "up") next.up++;
  if (vote === "down") next.down++;
  next.you = vote;
  return next;
}
