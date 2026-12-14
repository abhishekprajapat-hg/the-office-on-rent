/*
 * Figures for Reports > Sales analytics, counted in the database.
 *
 * The page used to download every lead and add them up in the browser, which
 * stopped at 5,000 leads. This counts over exactly the viewer's own lead scope
 * (the same one GET /leads uses), however many leads there are.
 *
 * What each figure means:
 *   received    leads created in the period
 *   closed      deals whose closing date is in the period (utils/leadClosing)
 *   revenue     Brokerage Received on those deals
 *   visits      leads received in the period that are at a site-visit stage now
 *   transferred leads handed from one person to another in the period
 *   lost        lost / invalid leads by the date they were marked, the other
 *               reasons by the date the lead came in
 */
const Lead = require("../models/Lead");
const User = require("../models/User");
const { closedOnExpr } = require("../utils/leadClosing");
const { createHttpError } = require("../utils/httpError");

const VISIT_STATUSES = ["SITE_VISIT", "SITE_VISIT_SCHEDULED", "SITE_VISIT_OVERDUE"];
const DATED_LOST_STATUSES = ["LOST", "INVALID"];
const LOST_STATUSES = ["NPC_1", "NPC_2", "NPC_3", "MISSING_IN_ACTION", "SITE_VISIT_OVERDUE", ...DATED_LOST_STATUSES];
const TRANSFER_ACTION = "MANUAL_TRANSFER";
const REPORT_MONTHS = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

const parseInstant = (value, label) => {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw createHttpError(400, `${label} is not a valid date`);
  return date;
};

const parseReportRanges = (query = {}) => {
  const current = { from: parseInstant(query.from, "from"), to: parseInstant(query.to, "to") };
  const previous = { from: parseInstant(query.previousFrom, "previousFrom"), to: parseInstant(query.previousTo, "previousTo") };
  if (current.from && current.to && current.from > current.to) throw createHttpError(400, "Start date cannot be after end date");
  return { current, previous: previous.from || previous.to ? previous : null };
};

const within = (expr, { from, to }) => ({
  $and: [
    { $eq: [{ $type: expr }, "date"] },
    ...(from ? [{ $gte: [expr, from] }] : []),
    ...(to ? [{ $lte: [expr, to] }] : []),
  ],
});
const inPeriod = (expr, range) => ({ $match: { $expr: within(expr, range) } });
const isStatus = (list) => ({ $in: ["$status", list] });
const ownerExpr = { $ifNull: ["$assignedTo", { $ifNull: ["$assignedExecutive", "$createdBy"] }] };
const monthOf = (expr, timezone) => ({ $dateToString: { format: "%Y-%m", date: expr, timezone } });

const closedFacet = (range) => [
  { $match: { status: "CLOSED" } },
  inPeriod(closedOnExpr, range),
  {
    $group: {
      _id: null,
      count: { $sum: 1 },
      revenue: { $sum: { $ifNull: ["$brokerageReceived", 0] } },
      withoutBrokerage: { $sum: { $cond: [{ $gt: [{ $ifNull: ["$brokerageReceived", 0] }, 0] }, 0, 1] } },
      averageDays: { $avg: { $max: [0, { $divide: [{ $subtract: [closedOnExpr, "$createdAt"] }, DAY_MS] }] } },
    },
  },
];
const receivedFacet = (range) => [
  inPeriod("$createdAt", range),
  { $group: { _id: null, count: { $sum: 1 }, visits: { $sum: { $cond: [isStatus(VISIT_STATUSES), 1, 0] } } } },
];

const buildLeadReportPipeline = (match, ranges, clock) => {
  const { current, previous } = ranges;
  return [
    { $match: match },
    {
      $facet: {
        received: receivedFacet(current),
        closed: closedFacet(current),
        ...(previous ? { previousReceived: receivedFacet(previous), previousClosed: closedFacet(previous) } : {}),
        transferred: [
          {
            $match: {
              assignmentHistory: {
                $elemMatch: {
                  action: TRANSFER_ACTION,
                  ...(current.from || current.to
                    ? { createdAt: { ...(current.from ? { $gte: current.from } : {}), ...(current.to ? { $lte: current.to } : {}) } }
                    : {}),
                },
              },
            },
          },
          { $count: "count" },
        ],
        sources: [
          inPeriod("$createdAt", current),
          { $group: { _id: { $ifNull: ["$source", "OTHER"] }, count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
        ],
        ownersReceived: [
          inPeriod("$createdAt", current),
          { $group: { _id: ownerExpr, leads: { $sum: 1 }, visits: { $sum: { $cond: [isStatus(VISIT_STATUSES), 1, 0] } } } },
        ],
        ownersClosed: [
          { $match: { status: "CLOSED" } },
          inPeriod(closedOnExpr, current),
          { $group: { _id: ownerExpr, closed: { $sum: 1 } } },
        ],
        lost: [
          { $match: { status: { $in: LOST_STATUSES } } },
          inPeriod({ $cond: [isStatus(DATED_LOST_STATUSES), "$updatedAt", "$createdAt"] }, current),
          { $group: { _id: "$status", count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
        ],
        monthsReceived: [
          inPeriod("$createdAt", { from: clock.since }),
          { $group: { _id: monthOf("$createdAt", clock.timezone), count: { $sum: 1 } } },
        ],
        monthsClosed: [
          { $match: { status: "CLOSED" } },
          inPeriod(closedOnExpr, { from: clock.since }),
          { $group: { _id: monthOf(closedOnExpr, clock.timezone), count: { $sum: 1 } } },
        ],
      },
    },
  ];
};

const shapePeriod = (receivedRows, closedRows) => {
  const received = receivedRows?.[0] || {};
  const closed = closedRows?.[0] || {};
  return {
    received: Number(received.count || 0),
    visits: Number(received.visits || 0),
    closed: Number(closed.count || 0),
    revenue: Number(closed.revenue || 0),
    closedWithoutBrokerage: Number(closed.withoutBrokerage || 0),
    averageDaysToClose: Number(closed.averageDays || 0),
  };
};

const shapeLeadReport = (facet = {}, { clock, usersById = new Map(), hasPrevious = false } = {}) => {
  const people = new Map();
  const person = (id) => {
    const key = id ? String(id) : "unassigned";
    if (!people.has(key)) {
      const user = usersById.get(key);
      people.set(key, {
        key, name: user?.name || (id ? "Former employee" : "Unassigned"), profileImageUrl: user?.profileImageUrl || "", leads: 0, visits: 0, closed: 0,
      });
    }
    return people.get(key);
  };
  (facet.ownersReceived || []).forEach((row) => Object.assign(person(row._id), { leads: row.leads, visits: row.visits }));
  (facet.ownersClosed || []).forEach((row) => { person(row._id).closed = row.closed; });

  const received = new Map((facet.monthsReceived || []).map((row) => [row._id, row.count]));
  const closed = new Map((facet.monthsClosed || []).map((row) => [row._id, row.count]));
  return {
    current: shapePeriod(facet.received, facet.closed),
    previous: hasPrevious ? shapePeriod(facet.previousReceived, facet.previousClosed) : null,
    transferred: Number(facet.transferred?.[0]?.count || 0),
    sources: (facet.sources || []).map((row) => ({ source: String(row._id || "OTHER"), count: row.count })),
    people: [...people.values()].sort((a, b) => b.closed - a.closed || b.visits - a.visits || b.leads - a.leads || a.name.localeCompare(b.name)),
    lost: (facet.lost || []).map((row) => ({ status: String(row._id), count: row.count })),
    monthly: clock.months.slice(-REPORT_MONTHS).map((month) => ({
      month: month.key, label: month.label, received: received.get(month.key) || 0, closed: closed.get(month.key) || 0,
    })),
    generatedAt: clock.now.toISOString(),
  };
};

// match: the viewer's lead scope, already cast to the schema's types.
const getLeadReport = async ({ match, companyId, query = {}, clock }) => {
  const ranges = parseReportRanges(query);
  const [facet] = await Lead.aggregate(buildLeadReportPipeline(match, ranges, clock));
  const ids = [...new Set([...(facet?.ownersReceived || []), ...(facet?.ownersClosed || [])].map((row) => row._id).filter(Boolean).map(String))];
  const users = ids.length ? await User.find({ _id: { $in: ids }, companyId }).select("_id name profileImageUrl").lean() : [];
  return shapeLeadReport(facet, { clock, usersById: new Map(users.map((user) => [String(user._id), user])), hasPrevious: Boolean(ranges.previous) });
};

module.exports = { parseReportRanges, buildLeadReportPipeline, shapeLeadReport, getLeadReport };
