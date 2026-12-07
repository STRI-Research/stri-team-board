/**
 * Training, as Research Administration gives it to each team's app (v0.5.0).
 * Administration keeps the record; each app shows the signed-in person their
 * own: what they attended, what they read in their own time, what they could
 * read next, and what they are down for.
 */

export type TrainingKind = "scheduled" | "self-study";
export type TrainingStatus = "planned" | "completed";

export interface TrainingItem {
  id: string;
  title: string;
  /** The day it ran; for self-study, the day it was listed. */
  sessionDate: string;
  kind: TrainingKind;
  status: TrainingStatus;
  durationMinutes: number;
  ledBy: string | null;
  hasOutline: boolean;
}

export interface MyTraining {
  staffId: string;
  attended: TrainingItem[];
  selfStudied: (TrainingItem & { completedAt: string })[];
  /** Outlines they have neither attended nor read. */
  available: TrainingItem[];
  /** Planned sessions they are down for, from today. */
  planned: TrainingItem[];
}

export interface TrainingOutline {
  topic: string;
  summary: string;
  generatedAt: string;
  points: { heading: string; body: string; sources: { title: string; url: string }[] }[];
}

export interface TrainingResource {
  id: string;
  kind: "file" | "link" | "note";
  title: string;
  /** A web address to open as it is. */
  url: string | null;
  /** A file in Administration's private store: fetch it with `trainingFile` and serve it behind this app's sign-in. */
  file: string | null;
  content: string | null;
  mimeType: string | null;
}

export interface TrainingSession {
  id: string;
  title: string;
  sessionDate: string;
  kind: TrainingKind;
  status: TrainingStatus;
  durationMinutes: number;
  ledBy: string | null;
  /** The training record, as markdown. */
  notes: string | null;
  outline: TrainingOutline | null;
  resources: TrainingResource[];
  you: { attended: boolean; selfStudied: boolean; completedAt: string | null } | null;
}

export function trainingLength(minutes: number): string {
  if (!minutes) return "";
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}

// A small, safe reader for the training record's markdown: headings, bullets,
// numbered lists, paragraphs and **bold**. Rendered as React elements.
export type MdRun = { bold: boolean; text: string };
export type MdBlock = { kind: "h"; text: MdRun[] } | { kind: "p"; text: MdRun[] } | { kind: "ul"; items: MdRun[][] } | { kind: "ol"; items: MdRun[][] };

function runs(s: string): MdRun[] {
  return s.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
    .map((p) => (p.startsWith("**") && p.endsWith("**") && p.length > 4 ? { bold: true, text: p.slice(2, -2) } : { bold: false, text: p }));
}

export function markdownBlocks(md: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) blocks.push({ kind: "p", text: runs(para.join(" ")) }); para = []; };
  for (const raw of md.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const h = /^#{1,6}\s+(.*)$/.exec(line) ?? /^\*\*([^*]+)\*\*:?$/.exec(line);
    const ul = /^[-*•]\s+(.*)$/.exec(line);
    const ol = /^\d+[.)]\s+(.*)$/.exec(line);
    if (h) { flush(); blocks.push({ kind: "h", text: runs(h[1].replace(/\*\*/g, "")) }); continue; }
    if (ul || ol) {
      flush();
      const kind = ul ? "ul" : "ol";
      const last = blocks[blocks.length - 1];
      const item = runs((ul ?? ol)![1]);
      if (last && last.kind === kind) last.items.push(item); else blocks.push({ kind, items: [item] });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}
