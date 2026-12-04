/**
 * The shapes the board works in. A tool maps its own tables onto these; the
 * board never sees a tool's database.
 */

/** The five Research teams (Sam, 3 Dec 2026). No "Other". */
export const TEAMS = ["Administration", "Grounds", "Trials", "Laboratory", "Software"] as const;
export type Team = (typeof TEAMS)[number];

export function isTeam(v: unknown): v is Team {
  return typeof v === "string" && (TEAMS as readonly string[]).includes(v);
}

/** A person as Administration publishes them (GET /api/v1/staff). */
export interface BoardPerson {
  /** Administration's id. The one id every tool shares for a person. */
  id: string;
  suiteUserId?: string | null;
  name: string;
  knownAs?: string | null;
  active: boolean;
  teams: Array<{ team: string; teamRole: string }>;
  sortOrder?: number;
  startDate?: string | null;
  endDate?: string | null;
}

export type JobStatus = "Scheduled" | "In Progress" | "Completed" | "Cancelled";

/**
 * One job. The rule the board keeps (replacing the Planner's three): **a job
 * carries its team**. It is on this board when `team` is this board's team,
 * whoever it is assigned to.
 */
export interface BoardJob {
  id: string;
  team: Team;
  /** Administration person id, or null for the team's planned work row. */
  assigneeId: string | null;
  /** yyyy-mm-dd, or null for a job not yet given a day. */
  date: string | null;
  status: JobStatus;
  /** What the card says. For a job made from a template, the template's name. */
  label: string;
  /** The template it was made from, if any (the tool's own job list). */
  templateId?: string | null;
  notes?: string;
  /** Planned hours, counted against the day. */
  hours?: number | null;
  /** Anything the tool wants back in its own handlers (trial ids, plots...). */
  meta?: Record<string, unknown>;
}

/** A change the board asks the tool's store to make. */
export interface JobPatch {
  assigneeId?: string | null;
  date?: string | null;
  status?: JobStatus;
  label?: string;
  templateId?: string | null;
  notes?: string;
  hours?: number | null;
}

export interface NewJob extends JobPatch {
  team: Team;
  label: string;
}

/** A standard job a tool offers when adding or changing one (the Planner's
 *  job templates). */
export interface JobTemplateOption {
  id: string;
  name: string;
  category?: string | null;
  /** Usual hours, filled in when picked. */
  hours?: number | null;
}

/** Who is away (from Administration once absences move there). Neutral only:
 *  the reason never reaches a board. */
export type AwayState = "away" | "remote" | "offsite";
/** Keyed `${personId}::${yyyy-mm-dd}`. */
export type AwayMap = Map<string, AwayState>;
