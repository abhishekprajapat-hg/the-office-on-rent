import { normalizeStatusKey } from "./statusStyles.js";

/**
 * The five stages of forward motion a lead actually travels through.
 * Kept out of StatusStepper.jsx so that file only exports its component,
 * which is what Fast Refresh needs.
 */
export const LEAD_STEPS = [
  { key: "NEW", label: "New" },
  { key: "CONTACTED", label: "Contacted" },
  { key: "INTERESTED", label: "Interested" },
  { key: "SITE_VISIT", label: "Visit" },
  { key: "CLOSED", label: "Closed" },
];

/**
 * Maps any of the 14 lead statuses onto one of the five forward stages, or onto
 * a sideState for the statuses that are not forward motion at all.
 *
 * @param   {string} status Raw status from the API.
 * @returns {{ stepKey: string|null, sideState: string|null }}
 */
export const statusToStep = (status) => {
  const key = normalizeStatusKey(status);

  switch (key) {
    case "NEW":
      return { stepKey: "NEW", sideState: null };
    case "CONTACTED":
    case "FOLLOW_UP_1":
    case "FOLLOW_UP_2":
    case "FOLLOW_UP_3":
      return { stepKey: "CONTACTED", sideState: null };
    case "INTERESTED":
    case "QUALIFIED_LEAD":
    case "REQUESTED":
      return { stepKey: "INTERESTED", sideState: null };
    case "SITE_VISIT_SCHEDULED":
    case "SITE_VISIT":
    case "SITE_VISIT_OVERDUE":
    case "MISSING_IN_ACTION":
    case "NPC_1":
    case "NPC_2":
    case "NPC_3":
      // Still at the visit stage - these say how it is going, not where it is.
      return { stepKey: "SITE_VISIT", sideState: null };
    case "CLOSED":
      return { stepKey: "CLOSED", sideState: null };
    case "LOST":
    case "INVALID":
    case "REQUIREMENT_FULFILLED":
    case "OWNER":
    case "BROKER":
      return { stepKey: null, sideState: key };
    default:
      return { stepKey: null, sideState: null };
  }
};

/*
 * Homepage pipeline stages (CRM change request 7, 9 Dec 2026).
 *
 * The homepages used to count six exact statuses (NEW, CONTACTED, INTERESTED,
 * SITE_VISIT, REQUESTED, CLOSED), so a lead on Follow-up 1, Qualified, Visit
 * scheduled, NPC and so on was in no stage and the stages did not add up to the
 * total. Every status now belongs to exactly one stage; anything unknown goes
 * to "Lost, invalid & other", so the stages always sum to the total.
 */
export const DASHBOARD_STAGES = [
  { key: "NEW", label: "New", statuses: ["NEW"] },
  { key: "CONTACTED", label: "Contacted & follow-ups", statuses: ["CONTACTED", "FOLLOW_UP_1", "FOLLOW_UP_2", "FOLLOW_UP_3"] },
  { key: "INTERESTED", label: "Interested & qualified", statuses: ["QUALIFIED_LEAD", "INTERESTED"] },
  { key: "SITE_VISIT", label: "Site visit stage", statuses: ["SITE_VISIT_SCHEDULED", "SITE_VISIT", "SITE_VISIT_OVERDUE", "MISSING_IN_ACTION", "NPC_1", "NPC_2", "NPC_3"] },
  { key: "REQUESTED", label: "Closing requested", statuses: ["REQUESTED"] },
  { key: "CLOSED", label: "Closed", statuses: ["CLOSED"] },
  { key: "OTHER", label: "Lost, invalid & other", statuses: ["LOST", "INVALID", "REQUIREMENT_FULFILLED", "OWNER", "BROKER"] },
];

/* Same list as the server's LEAD_TERMINAL_STATUSES: a lead in one of these is no longer open. */
export const TERMINAL_LEAD_STATUSES = ["CLOSED", "LOST", "INVALID", "REQUIREMENT_FULFILLED"];

/* Statuses still being worked: every stage except Closed and "Lost, invalid & other". */
export const OPEN_STAGE_STATUSES = DASHBOARD_STAGES.filter((stage) => !["CLOSED", "OTHER"].includes(stage.key)).flatMap((stage) => stage.statuses);

const STAGE_BY_STATUS = new Map(DASHBOARD_STAGES.flatMap((stage) => stage.statuses.map((status) => [status, stage.key])));

export const dashboardStageOf = (status) => STAGE_BY_STATUS.get(normalizeStatusKey(status) || "NEW") || "OTHER";

/* { STATUS: count } (e.g. the lead summary's byStatus) -> stages with counts, summing to the total. */
export const groupStatusCounts = (byStatus = {}) => {
  const counts = Object.fromEntries(DASHBOARD_STAGES.map((stage) => [stage.key, 0]));
  Object.entries(byStatus || {}).forEach(([status, count]) => {
    counts[dashboardStageOf(status)] += Number(count) || 0;
  });
  return DASHBOARD_STAGES.map((stage) => ({ ...stage, count: counts[stage.key] }));
};

/* When a lead stopped being open: the close date for a closed deal, else its last update. */
export const leadResolvedAt = (lead) => {
  const status = normalizeStatusKey(lead?.status);
  if (!TERMINAL_LEAD_STATUSES.includes(status)) return null;
  const raw = status === "CLOSED" ? (lead?.brokerageClosedAt || lead?.updatedAt) : lead?.updatedAt;
  const date = raw ? new Date(raw) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};
