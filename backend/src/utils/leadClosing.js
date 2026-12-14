/*
 * When a deal closed, and what it earned - one rule for every page.
 *
 * 14 Dec 2026 (client PDF, item 7): the homepage and Finance > Revenue dated a
 * deal by its closing date, while Reports, the Finance tiles and the
 * Leaderboard used the lead's last edit (so correcting an old deal moved it into
 * this month) and some counted the property's price as revenue. Now:
 *   - closing date = brokerageClosedAt; the last update only for old deals that
 *     have no closing date recorded;
 *   - revenue = Brokerage Received (Revenue Module rule), nothing else.
 *
 * Not changed: Targets and the Performance score count deals among the leads
 * created in the month, at a fixed Rs 50,000 a deal. They feed increment
 * reviews, so the company has to decide that rule.
 */
const closedOnExpr = { $ifNull: ["$brokerageClosedAt", "$updatedAt"] };

const closedOn = (lead) => {
  const raw = lead?.brokerageClosedAt || lead?.updatedAt || lead?.createdAt;
  const date = raw ? new Date(raw) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

// Query conditions for deals closed between two dates; add to a scope with $and.
const closedBetween = (from = null, to = null) => {
  const range = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (!Object.keys(range).length) return { status: "CLOSED" };
  return {
    status: "CLOSED",
    $or: [{ brokerageClosedAt: range }, { brokerageClosedAt: null, updatedAt: range }],
  };
};

module.exports = { closedOnExpr, closedOn, closedBetween };
