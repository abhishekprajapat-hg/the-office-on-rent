/*
 * Enterprise leasing - the arithmetic (2.5 - 2.10), kept free of the database
 * so every rule can be tested on its own.
 *
 *   buildSchedule       expected amounts from one agreement's own terms
 *   obligationView      settled / adjusted / balance / status of one item
 *   depositLedger       one side's deposit position from its entries
 *   fitOutSummary       budget vs actual and vendor amounts outstanding
 *   officeMetrics       operating contribution and payback (estimates)
 *   officeAlerts        dates and amounts that need someone's attention
 *
 * The two sides are never netted together: a tenant's non-payment leaves the
 * owner payable outstanding, and a vacant office still shows its owner rent.
 */
const E = require("../constants/enterprise.constants");

const DAY = 86400000;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const startOfDay = (d) => { const x = new Date(d); x.setUTCHours(0, 0, 0, 0); return x; };
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);
const addDays = (d, n) => new Date(startOfDay(d).getTime() + n * DAY);
const addMonths = (d, n) => {
  const x = startOfDay(d);
  const day = x.getUTCDate();
  const target = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target;
};
const iso = (d) => (d ? startOfDay(d).toISOString().slice(0, 10) : "");
const daysInMonth = (d) => { const x = startOfDay(d); return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); };

/* ------------------------------------------------- tenure and notice -- */

/*
 * Agreement tenure / lock-in as years and months (4.3): 11 months, 1 year 11
 * months, 9 years. The last day is the day before the same date that many
 * months on (1 Jan 2026 + 11 months -> 30 Nov 2026).
 */
const monthsFrom = (years, months) => (Number(years) || 0) * 12 + (Number(months) || 0);
const splitMonths = (total) => ({ years: Math.floor((Number(total) || 0) / 12), months: (Number(total) || 0) % 12 });
const tenureLabel = (total) => {
  if (!total) return "";
  const { years, months } = splitMonths(total);
  return [years ? `${years} year${years > 1 ? "s" : ""}` : "", months ? `${months} month${months > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ");
};
const endAfterMonths = (start, months) => (start && Number(months) > 0 ? addDays(addMonths(start, Number(months)), -1) : null);

/* Expected vacating date from the notice start and its length (11): the last day of notice. */
const noticeEndDate = (activationDate, { months = null, days = null } = {}) => {
  if (!activationDate) return null;
  if (Number(months) > 0) return endAfterMonths(activationDate, Number(months));
  if (Number(days) > 0) return addDays(activationDate, Number(days) - 1);
  return null;
};

/* Indian financial year (April to March) a date falls in, e.g. "2026-27". */
const financialYearOf = (d) => {
  const x = startOfDay(d);
  const start = x.getUTCMonth() >= 3 ? x.getUTCFullYear() : x.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
};
const financialYearRange = (fy) => {
  const start = Number(String(fy).slice(0, 4));
  if (!start) return null;
  return { from: new Date(Date.UTC(start, 3, 1)), to: new Date(Date.UTC(start + 1, 2, 31)) };
};

/* -------------------------------------------------------- escalation -- */

/*
 * A repeating escalation (4.2): percent on the rent in force, every N months
 * from the first effective date, up to the agreement end (or 10 years when
 * open-ended). Generated rows are marked auto; rows typed in by hand stay.
 */
const expandEscalationRule = (agreement) => {
  const rule = agreement.escalationRule || {};
  const percent = Number(rule.percent);
  const every = Number(rule.everyMonths);
  if (!(percent > 0) || !(every > 0) || !rule.firstEffectiveDate) return [];
  const ends = [agreement.endDate, agreement.billingEndDate].filter(Boolean).map(startOfDay);
  const last = ends.length ? new Date(Math.min(...ends.map((d) => d.getTime()))) : addMonths(rule.firstEffectiveDate, 120);
  const out = [];
  for (let k = 0; k < 120; k += 1) {
    const date = addMonths(rule.firstEffectiveDate, k * every);
    if (date > last) break;
    out.push({ effectiveDate: date, method: "PERCENT", value: percent, base: "CURRENT_RENT", note: `${percent}% every ${tenureLabel(every)}`, auto: true });
  }
  return out;
};
/*
 * Hand-entered escalations plus the rule's generated ones. Escalations that
 * have already taken effect are history (4.2): they stay exactly as they were
 * even if the rule changes; only future rule rows are rebuilt.
 */
const mergeEscalations = (agreement, { today = new Date() } = {}) => {
  const t = startOfDay(today);
  const past = (agreement.escalations || []).filter((e) => e.auto && e.effectiveDate && startOfDay(e.effectiveDate) <= t);
  const pastDays = new Set(past.map((e) => iso(e.effectiveDate)));
  // No history yet (the rule is new): the rule fills in its past dates too.
  const fromRule = expandEscalationRule(agreement).filter((e) => (past.length ? startOfDay(e.effectiveDate) > t : true) && !pastDays.has(iso(e.effectiveDate)));
  return [
    ...(agreement.escalations || []).filter((e) => !e.auto),
    ...past,
    ...fromRule,
  ].sort((a, b) => new Date(a.effectiveDate) - new Date(b.effectiveDate));
};

/* ------------------------------------------------------------- rent -- */

/* The rent in force on a date: the base rent with every escalation dated on or before it, in order. */
const rentOn = (agreement, date) => {
  let rent = Number(agreement.baseRent) || 0;
  const when = startOfDay(date).getTime();
  [...(agreement.escalations || [])]
    .filter((e) => e.effectiveDate && startOfDay(e.effectiveDate).getTime() <= when)
    .sort((a, b) => new Date(a.effectiveDate) - new Date(b.effectiveDate))
    .forEach((e) => {
      const v = Number(e.value) || 0;
      if (e.method === "PERCENT") rent += (e.base === "BASE_RENT" ? Number(agreement.baseRent) || 0 : rent) * v / 100;
      else if (e.method === "AMOUNT") rent += v;
      else if (e.method === "NEW_RENT") rent = v;
    });
  return round2(rent);
};

/* The future escalation schedule: each date with the rent before and after. */
const escalationSchedule = (agreement) => [...(agreement.escalations || [])]
  .filter((e) => e.effectiveDate)
  .sort((a, b) => new Date(a.effectiveDate) - new Date(b.effectiveDate))
  .map((e) => ({ effectiveDate: e.effectiveDate, method: e.method, value: e.value, rentBefore: rentOn(agreement, addDays(e.effectiveDate, -1)), rentAfter: rentOn(agreement, e.effectiveDate), note: e.note || "", auto: Boolean(e.auto) }));

/* Monthly maintenance in rupees (4.1): fixed amount, or rate per sq ft x area. */
const maintenanceMonthly = (m = {}) => {
  if (m?.method === "FIXED") return round2(Number(m.amount) || 0);
  if (m?.method === "PER_SQFT") return round2((Number(m.rate) || 0) * (Number(m.area) || 0));
  return 0;
};

/* --------------------------------------------------------- schedule -- */

const scheduleEnd = (agreement, today) => {
  // Physical handover does not determine the contractual billing stop date.
  const ends = [agreement.endDate, agreement.billingEndDate].filter(Boolean).map(startOfDay);
  if (ends.length) return new Date(Math.min(...ends.map((d) => d.getTime())));
  const anchor = agreement.rentCommencementDate || agreement.commencementDate || today;
  return addDays(addMonths(new Date(Math.max(startOfDay(anchor).getTime(), startOfDay(today).getTime())), E.OPEN_ENDED_SCHEDULE_MONTHS), -1);
};

const dueDateFor = (periodStart, rentDueDay) => {
  if (!rentDueDay) return startOfDay(periodStart);
  const ps = startOfDay(periodStart);
  const inMonth = (offset) => {
    const month = new Date(Date.UTC(ps.getUTCFullYear(), ps.getUTCMonth() + offset, 1));
    const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), Math.min(rentDueDay, last)));
  };
  let due = inMonth(0);
  if (due < ps) due = inMonth(1);
  return due;
};

/* Monthly periods from start to end; the last one is cut at the end date and pro-rated by days. */
const monthlyPeriods = (start, end) => {
  const out = [];
  if (!start || !end || startOfDay(start) > startOfDay(end)) return out;
  for (let k = 0; k < 600; k += 1) {
    const periodStart = addMonths(start, k);
    if (periodStart > startOfDay(end)) break;
    const fullEnd = addDays(addMonths(start, k + 1), -1);
    const periodEnd = fullEnd > startOfDay(end) ? startOfDay(end) : fullEnd;
    const fullDays = daysBetween(periodStart, fullEnd) + 1;
    const days = daysBetween(periodStart, periodEnd) + 1;
    out.push({ periodStart, periodEnd, fraction: days >= fullDays ? 1 : days / fullDays });
  }
  return out;
};

/*
 * Every expected amount from one agreement, from its own dates and terms:
 *   rent       from rent commencement, at the rent in force on each period's
 *              start (escalations as saved), pro-rated for a short last period;
 *   maintenance a FIXED monthly charge from commencement; INCLUDED adds nothing;
 *              ACTUAL and OTHER are entered against bills, not scheduled;
 *   other      monthly or one-time charges as saved.
 * GST (if the agreement sets it) is added on top; TDS (if set) is the expected
 * withholding. Nothing here assumes a tax rate.
 */
const buildSchedule = (agreement, { today = new Date() } = {}) => {
  const items = [];
  const end = scheduleEnd(agreement, today);
  const gst = agreement.gstApplicable === false ? 0 : Number(agreement.gstPercent) || 0;
  const tds = Number(agreement.tdsPercent) || 0;
  const push = (chargeType, label, p, gross) => {
    const g = round2(gross);
    if (g <= 0) return;
    items.push({
      scheduleKey: `${chargeType}:${label}:${iso(p.periodStart)}`,
      chargeType, label,
      periodStart: p.periodStart, periodEnd: p.periodEnd,
      dueDate: p.dueDate || dueDateFor(p.periodStart, agreement.rentDueDay),
      gross: g,
      taxAmount: round2((g * gst) / 100),
      tdsExpected: round2((g * tds) / 100),
    });
  };
  const rentStart = agreement.rentCommencementDate || agreement.commencementDate;
  if (rentStart && Number(agreement.baseRent) > 0) {
    monthlyPeriods(rentStart, end).forEach((p) => {
      const days = daysBetween(p.periodStart, p.periodEnd) + 1;
      const divisor = agreement.proration === "FULL_PERIOD" ? days : days / p.fraction;
      let gross = 0;
      for (let offset = 0; offset < days; offset += 1) {
        const date = addDays(p.periodStart, offset);
        if ((agreement.rentFreePeriods || []).some((r) => date >= startOfDay(r.startDate) && date <= startOfDay(r.endDate))) continue;
        gross += rentOn(agreement, agreement.escalationTiming === "PERIOD_START" ? p.periodStart : date) / divisor;
      }
      push("RENT", "Rent", p, gross);
    });
  }
  const chargeStart = agreement.commencementDate || agreement.rentCommencementDate;
  const maintenance = maintenanceMonthly(agreement.maintenance);
  if (chargeStart && maintenance > 0) {
    monthlyPeriods(chargeStart, end).forEach((p) => push("MAINTENANCE", "Maintenance", p, maintenance * p.fraction));
  }
  (agreement.otherCharges || []).forEach((c) => {
    if (c.frequency === "ONE_TIME") {
      const due = c.dueDate || chargeStart;
      if (due) push(c.chargeType || "OTHER", c.label, { periodStart: startOfDay(due), periodEnd: startOfDay(due), dueDate: startOfDay(due) }, Number(c.amount));
    } else if (chargeStart) {
      monthlyPeriods(chargeStart, end).forEach((p) => push(c.chargeType || "OTHER", c.label, p, Number(c.amount) * p.fraction));
    }
  });
  return items.sort((a, b) => a.dueDate - b.dueDate || a.scheduleKey.localeCompare(b.scheduleKey));
};

/*
 * Which existing rows a regenerated schedule may touch. A row is kept exactly
 * as it is once anything has happened to it - money, an adjustment, a dispute,
 * a promise - or once it has fallen due. Only untouched future rows follow an
 * amendment, so earlier periods are never silently rewritten (2.5).
 */
const isLocked = (ob, today = new Date()) => Boolean(
  (ob.settlements || []).length || (ob.adjustments || []).length || ob.disputed || (ob.promises || []).length || (ob.followUps || []).length
  || startOfDay(ob.dueDate) <= startOfDay(today) || !ob.generated,
);

const planRegeneration = (existing = [], generated = [], { today = new Date() } = {}) => {
  const byKey = new Map(existing.filter((o) => o.scheduleKey).map((o) => [o.scheduleKey, o]));
  const create = [];
  const update = [];
  const keep = [];
  generated.forEach((g) => {
    const ob = byKey.get(g.scheduleKey);
    // New rows are created for past periods too: an agreement entered late still gets its full history.
    if (!ob) { create.push(g); return; }
    byKey.delete(g.scheduleKey);
    if (isLocked(ob, today)) { keep.push(ob); return; }
    if (round2(ob.gross) !== g.gross || round2(ob.taxAmount) !== g.taxAmount || round2(ob.tdsExpected) !== g.tdsExpected || iso(ob.dueDate) !== iso(g.dueDate) || iso(ob.periodEnd) !== iso(g.periodEnd)) update.push({ _id: ob._id, ...g });
    else keep.push(ob);
  });
  // Rows the new terms no longer produce: removed only if untouched and in the future.
  const remove = [];
  byKey.forEach((ob) => { if (ob.generated && !isLocked(ob, today)) remove.push(ob); else keep.push(ob); });
  return { create, update, remove, keep };
};

/* --------------------------------------------------------- one item -- */

const obligationView = (ob, today = new Date()) => {
  const paidCash = round2((ob.settlements || []).reduce((a, s) => a + (Number(s.cash) || 0), 0));
  const paidTds = round2((ob.settlements || []).reduce((a, s) => a + (Number(s.tds) || 0), 0));
  const adjusted = round2((ob.adjustments || []).reduce((a, s) => a + (Number(s.amount) || 0), 0));
  const totalDue = round2((Number(ob.gross) || 0) + (Number(ob.taxAmount) || 0));
  const settled = round2(paidCash + paidTds);
  const balance = round2(totalDue - settled - adjusted);
  const due = startOfDay(ob.dueDate);
  const t = startOfDay(today);
  const daysOverdue = balance > 0.009 && due < t ? daysBetween(due, t) : 0;
  let status;
  if (balance <= 0.009) status = settled > 0 ? "PAID" : "WAIVED_ADJUSTED";
  else if (ob.disputed) status = "DISPUTED";
  else if (settled > 0 || adjusted > 0) status = "PARTIALLY_PAID";
  else if (due < t) status = "OVERDUE";
  else if (daysBetween(t, due) <= E.ALERT_WINDOWS.dueSoon) status = "DUE";
  else status = "UPCOMING";
  const promises = [...(ob.promises || [])].sort((a, b) => new Date(b.at) - new Date(a.at));
  const followUps = [...(ob.followUps || [])].sort((a, b) => new Date(b.at) - new Date(a.at));
  // TDS short-withheld or over-withheld against the agreement's expectation, once fully settled.
  const tdsDifference = status === "PAID" ? round2((Number(ob.tdsExpected) || 0) - paidTds) : null;
  return {
    ...ob,
    totalDue, paidCash, paidTds, settled, adjusted, balance, status, daysOverdue,
    overdue: daysOverdue > 0,
    latestPromise: promises[0] || null,
    lastFollowUp: followUps[0] || null,
    nextFollowUpAt: followUps[0]?.nextFollowUpAt || null,
    tdsDifference,
  };
};

/*
 * Checks one transaction's allocations against the items' balances: each
 * allocation fits the item's balance, cash and TDS allocated never exceed what
 * the transaction carried, and every item is on the same office and side.
 */
const validateAllocations = ({ transaction, allocations = [], obligations = [] }) => {
  const byId = new Map(obligations.map((o) => [String(o._id), o]));
  let cash = 0;
  let tds = 0;
  const seen = new Set();
  allocations.forEach((a) => {
    const key = String(a.obligationId);
    if (seen.has(key)) throw Object.assign(new Error("An item is listed twice in this payment"), { statusCode: 400 });
    seen.add(key);
    const ob = byId.get(key);
    if (!ob) throw Object.assign(new Error("A payment can only settle items of this office"), { statusCode: 400 });
    if (ob.direction !== transaction.direction) throw Object.assign(new Error("A payment can't settle items on the other side"), { statusCode: 400 });
    if (String(ob.officeId) !== String(transaction.officeId)) throw Object.assign(new Error("A payment can only settle items of its own office"), { statusCode: 400 });
    const c = round2(a.cash);
    const t = round2(a.tds);
    if (c < 0 || t < 0 || c + t <= 0) throw Object.assign(new Error("Each allocation needs an amount"), { statusCode: 400 });
    const view = obligationView(ob);
    if (round2(c + t) > round2(view.balance) + 0.009) throw Object.assign(new Error(`${ob.label || ob.chargeType} (${iso(ob.dueDate)}) has only ${view.balance} outstanding`), { statusCode: 400 });
    cash += c;
    tds += t;
  });
  if (round2(cash) > round2(transaction.amount) + 0.009) throw Object.assign(new Error("More cash is allocated than the payment carried"), { statusCode: 400 });
  if (round2(tds) > round2(transaction.tdsAmount || 0) + 0.009) throw Object.assign(new Error("More TDS is allocated than was withheld on this payment"), { statusCode: 400 });
  return { cash: round2(cash), tds: round2(tds), unallocatedCash: round2(transaction.amount - cash), unallocatedTds: round2((transaction.tdsAmount || 0) - tds) };
};

const transactionView = (tx) => {
  const cash = round2((tx.allocations || []).reduce((a, x) => a + (Number(x.cash) || 0), 0));
  const tds = round2((tx.allocations || []).reduce((a, x) => a + (Number(x.tds) || 0), 0));
  return { ...tx, allocatedCash: cash, allocatedTds: tds, unallocatedCash: round2((tx.amount || 0) - cash), unallocatedTds: round2((tx.tdsAmount || 0) - tds) };
};

/* ---------------------------------------------------------- deposits -- */

/*
 * One side's deposit position. Owner side: what the company paid the landlord
 * and what has come back; tenant side: what the company collected and what it
 * has returned. Deductions and adjustments are their own entries. A deposit
 * stays outstanding until it is refunded, adjusted or settled by an entry.
 */
const depositLedger = (entries = [], side, required = null, agreementId = undefined) => {
  // agreementId may be a list: a renewal carries the deposit of the agreements it renews (13).
  const ids = Array.isArray(agreementId) ? agreementId.map((x) => String(x || "")) : null;
  const rows = entries.filter((e) => e.side === side && (agreementId === undefined || (ids ? ids.includes(String(e.agreementId || "")) : String(e.agreementId || "") === String(agreementId || "")))).sort((a, b) => new Date(a.date) - new Date(b.date));
  const sum = (type) => round2(rows.filter((e) => e.entryType === type).reduce((a, e) => a + (Number(e.amount) || 0), 0));
  const requiredEntry = [...rows].reverse().find((e) => e.entryType === "REQUIRED");
  const requiredAmount = round2(requiredEntry ? requiredEntry.amount : (required || 0));
  const inAmount = side === "OWNER" ? sum("PAID") : sum("COLLECTED");
  const refunded = sum("REFUND");
  const deducted = sum("DEDUCTION");
  const adjusted = sum("ADJUSTMENT");
  const held = round2(inAmount - refunded - deducted - adjusted);
  const expected = [...rows].reverse().find((e) => e.expectedSettlementDate)?.expectedSettlementDate || null;
  return {
    side,
    required: requiredAmount,
    paidOrCollected: inAmount,
    shortfall: round2(Math.max(0, requiredAmount - inAmount)),
    refunded, deducted, adjusted,
    // Still with the landlord (owner side) / still owed back to the tenant (tenant side).
    outstanding: Math.max(0, held),
    expectedSettlementDate: expected,
    entries: rows,
  };
};

/* ------------------------------------------------------------ fit-out -- */

const fitOutSummary = (office = {}, expenses = []) => {
  const rows = expenses.filter((e) => e.kind === "EXPENSE");
  const actual = round2(rows.reduce((a, e) => a + (Number(e.amount) || 0), 0));
  const paid = round2(rows.reduce((a, e) => a + Math.min(Number(e.amountPaid) || 0, Number(e.amount) || 0), 0));
  const lines = (office.fitOutBudgetLines || []).filter((l) => l && l.category);
  const linesTotal = round2(lines.reduce((a, l) => a + (Number(l.amount) || 0), 0));
  // The approved total; with only head-wise budgets, their sum is the budget (9).
  const budget = office.fitOutBudget === null || office.fitOutBudget === undefined ? (lines.length ? linesTotal : null) : round2(office.fitOutBudget);
  const byCategory = {};
  rows.forEach((e) => { byCategory[e.category || "OTHER"] = round2((byCategory[e.category || "OTHER"] || 0) + (Number(e.amount) || 0)); });
  // An electricity connection the company paid for is part of the setup investment (5.1).
  // If its bill is already entered as a fit-out expense, it is not added a second time.
  const connectionBills = byCategory.ELECTRICITY_CONNECTION || 0;
  const connectionExtra = office.electricityConnection === "NO" && !connectionBills ? round2(Number(office.electricityConnectionCost) || 0) : 0;
  const electricityConnection = round2(connectionBills + connectionExtra);
  const heads = [...new Set([...lines.map((l) => l.category), ...Object.keys(byCategory)])];
  const categories = heads.map((c) => {
    const b = lines.find((l) => l.category === c);
    const spent = round2((byCategory[c] || 0) + (c === "ELECTRICITY_CONNECTION" ? connectionExtra : 0));
    return { category: c, budget: b ? round2(b.amount) : null, actual: spent, variance: b ? round2(b.amount - spent) : null, bills: rows.filter((e) => (e.category || "OTHER") === c).reduce((a, e) => a + (e.attachments || []).length, 0) };
  });
  if (connectionExtra && !heads.includes("ELECTRICITY_CONNECTION")) categories.push({ category: "ELECTRICITY_CONNECTION", budget: null, actual: connectionExtra, variance: null, bills: 0 });
  const withoutBill = rows.filter((e) => !(e.attachments || []).length).length;
  return {
    budget,
    budgetLinesTotal: linesTotal,
    approval: office.fitOutBudgetApproval?.at ? { byName: office.fitOutBudgetApproval.byName, at: office.fitOutBudgetApproval.at } : null,
    categories,
    withoutBill,
    actual,
    electricityConnection,
    totalInvestment: round2(actual + connectionExtra),
    totalVariance: budget === null ? null : round2(budget - (actual + connectionExtra)),
    variance: budget === null ? null : round2(budget - actual),
    overBudget: budget !== null && actual > budget,
    vendorPaid: paid,
    vendorOutstanding: round2(actual - paid),
    byCategory,
    items: rows.length,
  };
};

/* ------------------------------------------------------------ metrics -- */

/*
 * Management estimates (2.9), labelled as such: monthly operating
 * contribution = tenant rent receivable - owner rent payable for the month.
 * Maintenance and other pass-through items are left out, as are deposits.
 * Payback = actual fit-out / monthly contribution, when that is positive.
 */
const agreementEffective = (a, today = new Date()) => Boolean(a && ["ACTIVE", "NOTICE"].includes(a.status)
  && (!a.commencementDate || startOfDay(a.commencementDate) <= startOfDay(today))
  && (!a.endDate || startOfDay(a.endDate) >= startOfDay(today))
  && (!a.billingEndDate || startOfDay(a.billingEndDate) >= startOfDay(today)));
const currentRent = (a, today) => agreementEffective(a, today)
  && (!a.rentCommencementDate || startOfDay(a.rentCommencementDate) <= startOfDay(today))
  && !(a.rentFreePeriods || []).some((r) => startOfDay(today) >= startOfDay(r.startDate) && startOfDay(today) <= startOfDay(r.endDate)) ? rentOn(a, today) : 0;

/* Monthly recurring charges (other than rent and maintenance) on an effective agreement. */
const monthlyOtherCharges = (a, today) => (agreementEffective(a, today)
  ? round2((a.otherCharges || []).filter((c) => c.frequency !== "ONE_TIME").reduce((s, c) => s + (Number(c.amount) || 0), 0)) : 0);
const currentMaintenance = (a, today) => (agreementEffective(a, today) ? maintenanceMonthly(a.maintenance) : 0);

/*
 * What holding the office costs for one month (8.1): landlord rent, building
 * maintenance, electricity the company pays while it is empty, and other
 * recurring costs. Each line follows the contract on that date - a rent-free
 * month costs no rent, and electricity stops once the tenant takes possession.
 */
const monthlyHoldingCost = ({ office = {}, ownerAgreement = null, tenantAgreement = null, date = new Date() } = {}) => {
  const rent = currentRent(ownerAgreement, date);
  const maintenance = currentMaintenance(ownerAgreement, date);
  const handover = electricityHandover(tenantAgreement);
  const handedOver = handover && handover <= startOfDay(date);
  const electricity = office.electricity?.applicable && !handedOver ? round2(Number(office.electricity.monthlyAmount) || 0) : 0;
  const other = round2((Number(office.otherMonthlyExpense) || 0) + monthlyOtherCharges(ownerAgreement, date));
  return { rent, maintenance, electricity, other, total: round2(rent + maintenance + electricity + other) };
};

/* The day electricity becomes the tenant's (5.2): as the agreement says, else possession, else commencement. */
const electricityHandover = (a) => {
  const d = a?.electricityHandoverDate || a?.possessionDate || a?.commencementDate;
  return d && a?.status !== "DRAFT" ? startOfDay(d) : null;
};

/* The office's statuses as dated periods; an office without history has its current status since it was created. */
const statusPeriods = (office = {}, today = new Date()) => {
  const rows = [...(office.statusHistory || [])].filter((h) => h.status && h.from).sort((a, b) => new Date(a.from) - new Date(b.from));
  if (!rows.length) return [{ status: office.operationalStatus, from: startOfDay(office.createdAt || today), to: null }];
  return rows.map((h, i) => ({ status: h.status, from: startOfDay(h.from), to: h.to ? startOfDay(h.to) : rows[i + 1] ? addDays(rows[i + 1].from, -1) : null }));
};

/*
 * Vacancy holding cost (8.1): every day the office sat in a holding status
 * (fit-out, ready, under maintenance, between tenants) costs that day's share
 * of the month's holding cost. Uses the real status dates (8.2), clipped to a
 * date range when one is given.
 */
const vacancyCost = ({ office = {}, ownerAgreement = null, tenantAgreement = null, ledger = [], from = null, to = null, today = new Date() } = {}) => {
  const end = startOfDay(to && startOfDay(to) < startOfDay(today) ? to : today);
  // A recorded electricity bill for a month replaces the monthly estimate (5.2).
  const billFor = new Map();
  ledger.filter((l) => l.kind === "ELECTRICITY" && (l.billingMonth || l.date)).forEach((l) => {
    const k = iso(l.billingMonth || l.date).slice(0, 7);
    billFor.set(k, round2((billFor.get(k) || 0) + (Number(l.amount) || 0)));
  });
  const lines = { rent: 0, maintenance: 0, electricity: 0, other: 0 };
  let days = 0;
  let vacantSince = null;
  const periods = [];
  statusPeriods(office, today).forEach((p) => {
    if (!E.HOLDING_STATUSES.includes(p.status)) return;
    const a = from && startOfDay(from) > p.from ? startOfDay(from) : p.from;
    const b = p.to && p.to < end ? p.to : end;
    // 8.2: each status period is costed on its own dates and contract terms (rent-free days, electricity hand-over).
    const row = { status: p.status, from: a, to: p.to ? b : null, days: 0, rentFreeDays: 0, rent: 0, maintenance: 0, electricity: 0, other: 0 };
    for (let d = a; d <= b && days < 20000; d = addDays(d, 1)) {
      const m = monthlyHoldingCost({ office, ownerAgreement, tenantAgreement, date: d });
      const actual = billFor.get(iso(d).slice(0, 7));
      if (actual !== undefined && office.electricity?.applicable && m.electricity >= 0) {
        const handover = electricityHandover(tenantAgreement);
        const handedOver = handover && handover <= d;
        if (!handedOver) m.electricity = actual;
      }
      const share = 1 / daysInMonth(d);
      Object.keys(lines).forEach((k) => { lines[k] += m[k] * share; row[k] += m[k] * share; });
      if (ownerAgreement && agreementEffective(ownerAgreement, d) && m.rent === 0) row.rentFreeDays += 1;
      days += 1; row.days += 1;
    }
    if (row.days > 0) periods.push(row);
    if (!p.to) vacantSince = p.from;
  });
  Object.keys(lines).forEach((k) => { lines[k] = round2(lines[k]); });
  const byStatus = periods.map((r) => {
    const out = { ...r }; ["rent", "maintenance", "electricity", "other"].forEach((k) => { out[k] = round2(r[k]); });
    out.total = round2(out.rent + out.maintenance + out.electricity + out.other);
    return out;
  });
  const currentlyVacant = E.HOLDING_STATUSES.includes(office.operationalStatus);
  // The vacancy running now: the holding periods back-to-back up to today (e.g. Vacant -> Fit-out -> Ready).
  const current = { days: 0, accumulated: 0, since: null };
  if (currentlyVacant) {
    for (let i = byStatus.length - 1; i >= 0; i -= 1) {
      const r = byStatus[i];
      const next = byStatus[i + 1];
      if (next && addDays(r.to || end, 1).getTime() !== startOfDay(next.from).getTime()) break;
      current.days += r.days; current.accumulated = round2(current.accumulated + r.total); current.since = r.from;
    }
  }
  current.months = round2(current.days / 30.4375);
  return {
    byStatus,
    current,
    days,
    months: round2(days / 30.4375),
    accumulated: round2(lines.rent + lines.maintenance + lines.electricity + lines.other),
    lines,
    currentlyVacant,
    vacantSince: currentlyVacant ? vacantSince : null,
    monthly: monthlyHoldingCost({ office, ownerAgreement, tenantAgreement, date: today }),
  };
};

/*
 * Operating contribution for the current month (10.3), an estimate:
 * tenant rent + maintenance + recurring charges billed to the tenant, less
 * landlord rent, maintenance, recurring charges and the office's other
 * recurring costs; while the office earns nothing, electricity the company
 * pays is a cost too. A vacant office shows minus its holding cost. Taxes
 * (GST, TDS), deposits and fit-out are kept out - they are not operating items.
 */
const officeMetrics = ({ office = {}, ownerAgreement = null, tenantAgreement = null, fitOut = null, setupCosts = 0, today = new Date() } = {}) => {
  const ownerRent = currentRent(ownerAgreement, today);
  const tenantRent = currentRent(tenantAgreement, today);
  const revenue = round2(tenantRent + currentMaintenance(tenantAgreement, today) + monthlyOtherCharges(tenantAgreement, today));
  const holding = monthlyHoldingCost({ office, ownerAgreement, tenantAgreement, date: today });
  const earning = tenantRent > 0;
  const expenses = round2(holding.rent + holding.maintenance + holding.other + (earning ? 0 : holding.electricity));
  const contribution = round2(revenue - expenses);
  const investment = round2((fitOut?.totalInvestment ?? fitOut?.actual ?? 0) + (Number(setupCosts) || 0));
  return {
    ownerRentMonthly: ownerRent,
    tenantRentMonthly: tenantRent,
    revenueMonthly: revenue,
    expensesMonthly: expenses,
    holdingCostMonthly: holding.total,
    holdingBreakdown: holding,
    operatingContributionMonthly: contribution,
    totalInvestment: investment,
    paybackMonths: contribution > 0 && investment > 0 ? round2(investment / contribution) : null,
    basis: "Estimate for the current month: tenant rent, maintenance and recurring charges less landlord rent, maintenance and recurring costs (and electricity while empty). GST, TDS, deposits and fit-out are excluded. Not statutory profit.",
  };
};

/*
 * Office-wise statement for a date range (10.4). Accrual figures come from the
 * expected items (by period), cash from recorded payments, and the rest from
 * the office's own entries. The groups never mix: revenue and operating
 * expenses make contribution; GST and TDS, deposits and capital investment are
 * reported on their own lines and are never counted as income or cost.
 */
const officeStatement = ({ office = {}, ownerAgreement = null, tenantAgreement = null, obligations = [], transactions = [], ledger = [], from = null, to = null, today = new Date() } = {}) => {
  const f = from ? startOfDay(from) : null;
  const t = to ? startOfDay(to) : null;
  const inRange = (d) => Boolean(d) && (!f || startOfDay(d) >= f) && (!t || startOfDay(d) <= t);
  const when = (o) => o.periodStart || o.dueDate;
  const obs = obligations.filter((o) => inRange(when(o)));
  const sum = (rows, fn) => round2(rows.reduce((a, r) => a + (Number(fn(r)) || 0), 0));
  const side = (dir, types) => obs.filter((o) => o.direction === dir && (!types || types.includes(o.chargeType)));
  const rev = side("RECEIVABLE");
  const pay = side("PAYABLE");
  const revenue = {
    rent: sum(side("RECEIVABLE", ["RENT"]), (o) => o.gross),
    maintenance: sum(side("RECEIVABLE", ["MAINTENANCE"]), (o) => o.gross),
    other: sum(rev.filter((o) => !["RENT", "MAINTENANCE"].includes(o.chargeType)), (o) => o.gross),
  };
  revenue.total = round2(revenue.rent + revenue.maintenance + revenue.other);
  const led = (kind, dateKey = "date") => ledger.filter((l) => l.kind === kind && inRange(l[dateKey] || l.date));
  const electricityBills = led("ELECTRICITY", "billingMonth");
  const agreementExpenses = led("AGREEMENT_EXPENSE");
  // Other recurring costs typed on the office are an estimate per month in range.
  const monthsInRange = (() => {
    const a = f && startOfDay(f) > startOfDay(office.createdAt || f) ? f : startOfDay(office.createdAt || f || today);
    const b = t && t < startOfDay(today) ? t : startOfDay(today);
    if (b < a) return 0;
    // Calendar months: a whole month counts 1, a part month its share of that month's days.
    let months = 0;
    for (let m = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)); m <= b; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) {
      const mEnd = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0));
      const s0 = a > m ? a : m; const e0 = b < mEnd ? b : mEnd;
      if (e0 >= s0) months += (daysBetween(s0, e0) + 1) / daysInMonth(m);
    }
    return months;
  })();
  const expenses = {
    rent: sum(side("PAYABLE", ["RENT"]), (o) => o.gross),
    maintenance: sum(side("PAYABLE", ["MAINTENANCE"]), (o) => o.gross),
    electricity: sum(electricityBills, (l) => l.amount),
    otherCharges: sum(pay.filter((o) => !["RENT", "MAINTENANCE"].includes(o.chargeType)), (o) => o.gross),
    otherRecurring: round2((Number(office.otherMonthlyExpense) || 0) * monthsInRange),
  };
  expenses.total = round2(expenses.rent + expenses.maintenance + expenses.electricity + expenses.otherCharges + expenses.otherRecurring);
  const contribution = round2(revenue.total - expenses.total);
  const registration = {
    owner: sum(agreementExpenses.filter((l) => l.side === "OWNER"), (l) => l.amount),
    tenant: sum(agreementExpenses.filter((l) => l.side === "TENANT"), (l) => l.amount),
  };
  registration.total = round2(registration.owner + registration.tenant);
  const fitOutRows = led("EXPENSE");
  // Not counted twice when the connection bill is also entered as a fit-out expense.
  const connection = office.electricityConnection === "NO" && !(ledger || []).some((l) => l.kind === "EXPENSE" && l.category === "ELECTRICITY_CONNECTION") && (!f || inRange(office.createdAt || today)) ? round2(Number(office.electricityConnectionCost) || 0) : 0;
  const investment = { fitOut: sum(fitOutRows, (l) => l.amount), electricityConnection: connection };
  investment.total = round2(investment.fitOut + investment.electricityConnection);
  const tax = {
    gstCollected: sum(rev, (o) => o.taxAmount),
    gstPaid: sum(pay, (o) => o.taxAmount),
    tdsByTenantsExpected: sum(rev, (o) => o.tdsExpected),
    tdsByTenantsRecorded: sum(rev, (o) => o.paidTds),
    tdsWeDeductExpected: sum(pay, (o) => o.tdsExpected),
    tdsWeDeductRecorded: sum(pay, (o) => o.paidTds),
  };
  const txs = transactions.filter((x) => inRange(x.date));
  const cash = {
    received: sum(txs.filter((x) => x.direction === "RECEIVABLE"), (x) => x.amount),
    paid: sum(txs.filter((x) => x.direction === "PAYABLE"), (x) => x.amount),
    electricityPaid: sum(electricityBills, (l) => l.amountPaid),
  };
  const deps = led("DEPOSIT");
  const dep = (s, types) => sum(deps.filter((l) => l.side === s && types.includes(l.entryType)), (l) => l.amount);
  const deposits = {
    paidToLandlord: dep("OWNER", ["PAID"]), refundedByLandlord: dep("OWNER", ["REFUND"]),
    collectedFromTenant: dep("TENANT", ["COLLECTED"]), refundedToTenant: dep("TENANT", ["REFUND"]),
  };
  const vacancy = vacancyCost({ office, ownerAgreement, tenantAgreement, ledger, from: f, to: t, today });
  return {
    from: f, to: t,
    revenue, expenses, contribution, registration, investment, tax, cash, deposits,
    vacancy: { days: vacancy.days, months: vacancy.months, cost: vacancy.accumulated, lines: vacancy.lines },
    // Contribution less one-time agreement costs and the capital put in: where the office stands so far.
    profitLoss: round2(contribution - registration.total - investment.total),
    // Rent billed to tenants vs cash actually received, net of what tenants withheld as TDS.
    netRentReceivable: round2(revenue.total + tax.gstCollected - tax.tdsByTenantsExpected),
    netPayableToLandlord: round2(expenses.rent + expenses.maintenance + expenses.otherCharges + tax.gstPaid - tax.tdsWeDeductExpected),
  };
};

/*
 * Reconciliation (15): every dashboard / statement total worked out again
 * straight from the stored rows - expected items, payments and ledger entries -
 * so a difference shows at once. Also checks that cash allocated on payments
 * equals cash settled on the items, and that office figures add up to the
 * portfolio.
 */
const reconcile = ({ statement = {}, officeStatements = [], obligations = [], transactions = [], ledger = [], from = null, to = null } = {}) => {
  const f = from ? startOfDay(from) : null;
  const t = to ? startOfDay(to) : null;
  const inRange = (d) => Boolean(d) && (!f || startOfDay(d) >= f) && (!t || startOfDay(d) <= t);
  const sum = (rows, fn) => round2(rows.reduce((a, r) => a + (Number(fn(r)) || 0), 0));
  const obs = obligations.filter((o) => inRange(o.periodStart || o.dueDate));
  const dir = (d) => obs.filter((o) => o.direction === d);
  const txs = transactions.filter((x) => inRange(x.date));
  const led = (kind, key = "date") => ledger.filter((l) => l.kind === kind && inRange(l[key] || l.date));
  const st = statement;
  const checks = [
    ["Billed to tenants (rent, maintenance, charges)", st.revenue?.total, sum(dir("RECEIVABLE"), (o) => o.gross), "Expected items"],
    ["Payable to landlords (rent, maintenance, charges)", round2((st.expenses?.rent || 0) + (st.expenses?.maintenance || 0) + (st.expenses?.otherCharges || 0)), sum(dir("PAYABLE"), (o) => o.gross), "Expected items"],
    ["GST collected", st.tax?.gstCollected, sum(dir("RECEIVABLE"), (o) => o.taxAmount), "Expected items"],
    ["GST paid", st.tax?.gstPaid, sum(dir("PAYABLE"), (o) => o.taxAmount), "Expected items"],
    ["Cash received", st.cash?.received, sum(txs.filter((x) => x.direction === "RECEIVABLE"), (x) => x.amount), "Payments"],
    ["Cash paid to landlords", st.cash?.paid, sum(txs.filter((x) => x.direction === "PAYABLE"), (x) => x.amount), "Payments"],
    ["Electricity bills", st.expenses?.electricity, sum(led("ELECTRICITY", "billingMonth"), (l) => l.amount), "Electricity entries"],
    ["Registration & agreement expenses", st.registration?.total, sum(led("AGREEMENT_EXPENSE"), (l) => l.amount), "Expense entries"],
    ["Fit-out spend", st.investment?.fitOut, sum(led("EXPENSE"), (l) => l.amount), "Expense entries"],
    ["Deposits paid to landlords", st.deposits?.paidToLandlord, sum(led("DEPOSIT").filter((l) => l.side === "OWNER" && l.entryType === "PAID"), (l) => l.amount), "Deposit entries"],
    ["Deposits collected from tenants", st.deposits?.collectedFromTenant, sum(led("DEPOSIT").filter((l) => l.side === "TENANT" && l.entryType === "COLLECTED"), (l) => l.amount), "Deposit entries"],
    // Integrity: the two sides of every payment agree (all time).
    ["Cash allocated on payments = cash settled on items", sum(transactions, (x) => (x.allocations || []).reduce((a, y) => a + (Number(y.cash) || 0), 0)), sum(obligations, (o) => (o.settlements || []).reduce((a, y) => a + (Number(y.cash) || 0), 0)), "Payments vs items"],
    ["TDS allocated on payments = TDS settled on items", sum(transactions, (x) => (x.allocations || []).reduce((a, y) => a + (Number(y.tds) || 0), 0)), sum(obligations, (o) => (o.settlements || []).reduce((a, y) => a + (Number(y.tds) || 0), 0)), "Payments vs items"],
    // Arithmetic identities.
    ["Contribution = revenue − operating expenses", st.contribution, round2((st.revenue?.total || 0) - (st.expenses?.total || 0)), "Identity"],
    ["Profit / loss = contribution − registration − investment", st.profitLoss, round2((st.contribution || 0) - (st.registration?.total || 0) - (st.investment?.total || 0)), "Identity"],
  ];
  if (officeStatements.length) checks.push(["Offices add up to the portfolio (contribution)", st.contribution, sum(officeStatements, (o) => o.contribution), "Office statements"]);
  const rows = checks.map(([label, shown, source, basis]) => {
    const a = round2(shown || 0); const b = round2(source || 0);
    return { label, shown: a, source: b, difference: round2(a - b), ok: Math.abs(a - b) < 0.5, basis };
  });
  const unallocated = sum(txs, (x) => (Number(x.amount) || 0) - (x.allocations || []).reduce((a, y) => a + (Number(y.cash) || 0), 0));
  return { ok: rows.every((r) => r.ok), checks: rows, unallocatedCash: unallocated, notes: ["Other recurring costs are a monthly estimate from the office setting and are not in any transaction.", unallocated > 0.5 ? "Some payments are not yet allocated to rent items; they count in cash but not against any bill." : ""].filter(Boolean) };
};

/* Add several statements into one portfolio statement. */
const addStatements = (rows = []) => {
  const out = {};
  const addInto = (target, src) => {
    Object.entries(src || {}).forEach(([k, v]) => {
      if (typeof v === "number") target[k] = round2((target[k] || 0) + v);
      else if (v && typeof v === "object" && !(v instanceof Date)) { target[k] = target[k] || {}; addInto(target[k], v); }
    });
  };
  rows.forEach((r) => addInto(out, r));
  return out;
};

/*
 * TDS and GST by side and financial year (6.2, 7): gross, tax, TDS expected
 * and recorded, and the net cash that should move. Kept apart from revenue.
 */
const taxSummary = (obligations = [], records = []) => {
  const groups = new Map();
  obligations.forEach((o) => {
    const fy = financialYearOf(o.periodStart || o.dueDate);
    const key = `${o.direction}:${fy}`;
    const g = groups.get(key) || { side: o.direction === "PAYABLE" ? "LANDLORD" : "TENANT", financialYear: fy, gross: 0, gst: 0, tdsExpected: 0, tdsRecorded: 0 };
    g.gross += Number(o.gross) || 0; g.gst += Number(o.taxAmount) || 0; g.tdsExpected += Number(o.tdsExpected) || 0; g.tdsRecorded += Number(o.paidTds ?? 0) || 0;
    groups.set(key, g);
  });
  return [...groups.values()].map((g) => {
    const recs = records.filter((r) => r.kind === "TAX" && r.financialYear === g.financialYear && (r.side === (g.side === "LANDLORD" ? "OWNER" : "TENANT")));
    return {
      ...g,
      gross: round2(g.gross), gst: round2(g.gst), tdsExpected: round2(g.tdsExpected), tdsRecorded: round2(g.tdsRecorded),
      net: round2(g.gross + g.gst - g.tdsExpected),
      records: recs.length,
      pendingRecords: recs.filter((r) => ["PENDING", "MISMATCH"].includes(r.taxStatus)).length,
    };
  }).sort((a, b) => b.financialYear.localeCompare(a.financialYear) || a.side.localeCompare(b.side));
};

/* Quarter of the Indian financial year: Q1 Apr-Jun ... Q4 Jan-Mar (TDS returns and Form 16A run by quarter). */
const quarterOf = (d) => `Q${Math.floor(((startOfDay(d).getUTCMonth() + 9) % 12) / 3) + 1}`;

/*
 * TDS by financial year and quarter (6.2): gross rent and charges, TDS the
 * agreement expects, TDS actually deducted on recorded payments, the net cash
 * received (or paid), and the certificate / challan status for that quarter.
 * Example: rent Rs 50,000, TDS 10% = Rs 5,000, net cash Rs 45,000.
 */
/* A tax record's period is a quarter ("Q2") or a month ("2026-08"); does it fall in this FY quarter? */
const periodInQuarter = (period, fy, quarter) => {
  const p = String(period || "").trim().toUpperCase();
  if (/^Q[1-4]/.test(p)) return p.startsWith(quarter);
  if (/^\d{4}-\d{2}$/.test(p)) { const m = new Date(`${p}-01T00:00:00Z`); return financialYearOf(m) === fy && quarterOf(m) === quarter; }
  return false;
};
const DONE = ["DEPOSITED", "CERTIFICATE_RECEIVED", "VERIFIED", "FILED"];

const tdsQuarters = (obligations = [], records = []) => {
  const map = new Map();
  obligations.filter((o) => Number(o.tdsExpected) > 0 || Number(o.paidTds) > 0).forEach((o) => {
    const when = o.periodStart || o.dueDate;
    const side = o.direction === "PAYABLE" ? "OWNER" : "TENANT";
    const fy = financialYearOf(when);
    const q = quarterOf(when);
    const key = `${side}:${fy}:${q}`;
    const r = map.get(key) || { side, financialYear: fy, quarter: q, gross: 0, tdsExpected: 0, tdsDeducted: 0, netCash: 0 };
    r.gross += Number(o.gross) || 0; r.tdsExpected += Number(o.tdsExpected) || 0; r.tdsDeducted += Number(o.paidTds) || 0; r.netCash += Number(o.paidCash) || 0;
    map.set(key, r);
  });
  return [...map.values()].map((r) => {
    const recs = records.filter((x) => x.kind === "TAX" && x.taxType === "TDS" && x.side === r.side && x.financialYear === r.financialYear && periodInQuarter(x.period, r.financialYear, r.quarter));
    // Landlord side (7.1): our TDS is deposited month by month - count the months with a challan done.
    const monthsDeposited = new Set(recs.filter((x) => /^\d{4}-\d{2}$/.test(String(x.period || "")) && DONE.includes(x.taxStatus)).map((x) => x.period)).size;
    const order = ["VERIFIED", "FILED", "CERTIFICATE_RECEIVED", "DEPOSITED", "MISMATCH", "PENDING"];
    const best = recs.map((x) => x.taxStatus).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] || "";
    return {
      ...r,
      gross: round2(r.gross), tdsExpected: round2(r.tdsExpected), tdsDeducted: round2(r.tdsDeducted), netCash: round2(r.netCash),
      netReceivable: round2(r.gross - r.tdsExpected),
      tdsDifference: round2(r.tdsExpected - r.tdsDeducted),
      certificateStatus: best || "NONE", certificates: recs.reduce((a, x) => a + (x.attachments || []).length, 0), records: recs.length, monthsDeposited,
    };
  }).sort((a, b) => b.financialYear.localeCompare(a.financialYear) || b.quarter.localeCompare(a.quarter) || a.side.localeCompare(b.side));
};

/*
 * GST by month on both sides (7.2): taxable amount, GST, total with GST, and
 * how much of the GST has come in from tenants (collected) or gone out to
 * landlords (paid), in proportion to what was settled on each bill. Kept
 * apart from revenue and expenses - GST is never income or cost here.
 */
const gstMonths = (obligations = [], records = []) => {
  const map = new Map();
  obligations.filter((o) => Number(o.taxAmount) > 0).forEach((o) => {
    const when = startOfDay(o.periodStart || o.dueDate);
    const month = iso(when).slice(0, 7);
    const side = o.direction === "PAYABLE" ? "OWNER" : "TENANT";
    const key = `${side}:${month}`;
    const r = map.get(key) || { side, month, financialYear: financialYearOf(when), taxable: 0, gst: 0, total: 0, gstSettled: 0, dueDate: o.dueDate };
    const total = (Number(o.gross) || 0) + (Number(o.taxAmount) || 0);
    const settled = Math.min(total, (Number(o.paidCash) || 0) + (Number(o.paidTds) || 0) + (Number(o.adjusted) || 0));
    r.taxable += Number(o.gross) || 0; r.gst += Number(o.taxAmount) || 0; r.total += total;
    r.gstSettled += total > 0 ? (Number(o.taxAmount) || 0) * (settled / total) : 0;
    map.set(key, r);
  });
  return [...map.values()].map((r) => {
    const recs = records.filter((x) => x.kind === "TAX" && x.taxType === "GST" && x.side === r.side && (x.period === r.month || (x.financialYear === r.financialYear && periodInQuarter(x.period, r.financialYear, quarterOf(new Date(`${r.month}-01T00:00:00Z`))))));
    const order = ["VERIFIED", "FILED", "DEPOSITED", "CERTIFICATE_RECEIVED", "MISMATCH", "PENDING"];
    const gst = round2(r.gst);
    const gstSettled = round2(r.gstSettled);
    return {
      ...r, taxable: round2(r.taxable), gst, total: round2(r.total), gstSettled,
      status: gstSettled >= gst - 0.5 ? (r.side === "TENANT" ? "COLLECTED" : "PAID") : gstSettled > 0 ? "PART" : (startOfDay(r.dueDate) > startOfDay(new Date()) ? "NOT_DUE" : "PENDING"),
      recordStatus: recs.map((x) => x.taxStatus).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] || "NONE",
      records: recs.length, files: recs.reduce((a, x) => a + (x.attachments || []).length, 0),
    };
  }).sort((a, b) => b.month.localeCompare(a.month) || a.side.localeCompare(b.side));
};

/*
 * One row per tenant occupancy of an office (12.2): each tenant agreement is
 * its own period, and ending one never touches the others.
 */
const occupancyPeriod = (a, today = new Date()) => {
  const from = a.possessionDate || a.commencementDate || a.rentCommencementDate || null;
  const endedOn = a.occupancyEndedAt || a.vacatingDate || (["TERMINATED", "EXPIRED"].includes(a.status) ? (a.billingEndDate || a.endDate) : null);
  const expired = a.endDate && startOfDay(a.endDate) < startOfDay(today) && !["RENEWED"].includes(a.status);
  const to = endedOn || (expired ? a.endDate : null);
  let status = "ACTIVE";
  if (a.status === "DRAFT") status = "DRAFT";
  else if (to && startOfDay(to) < startOfDay(today)) status = "PREVIOUS";
  else if (a.status === "RENEWED") status = "PREVIOUS";
  else if (from && startOfDay(from) > startOfDay(today)) status = "UPCOMING";
  else if (a.status === "NOTICE" || a.notice?.status === "ACTIVE") status = "NOTICE";
  return { from, to: to || null, expectedEnd: to ? null : (a.notice?.expectedVacatingDate || a.noticeExpiryDate || a.endDate || null), status };
};

/* ------------------------------------------------------------- alerts -- */

const within = (date, today, days) => date && daysBetween(today, date) >= 0 && daysBetween(today, date) <= days;

/*
 * What needs attention for one office, from the dates and amounts saved on
 * its own agreements: dues, overdue items, expiry, escalations, lock-in and
 * notice deadlines (kept apart), tenant notice, missing documents, deposits to
 * settle and owner rent running while the office is vacant.
 */
const officeAlerts = ({ office, ownerAgreement, tenantAgreement, obligations = [], deposits = {}, missingDocuments = 0, ledger = [], today = new Date() }) => {
  const t = startOfDay(today);
  const out = [];
  const add = (type, severity, message, date = null, amount = null) => out.push({ type, severity, message, date, amount, officeId: office?._id, officeName: office?.name || "" });
  const views = obligations.map((o) => (o.status ? o : obligationView(o, today)));
  const overdue = (dir) => views.filter((v) => v.direction === dir && v.daysOverdue > 0 && v.status !== "DISPUTED");
  const dueSoon = views.filter((v) => v.balance > 0 && within(v.dueDate, t, E.ALERT_WINDOWS.dueSoon));
  const sumBal = (rows) => round2(rows.reduce((a, r) => a + r.balance, 0));
  if (overdue("RECEIVABLE").length) add("OVERDUE_COLLECTION", "high", `${overdue("RECEIVABLE").length} tenant item(s) overdue`, null, sumBal(overdue("RECEIVABLE")));
  if (overdue("PAYABLE").length) add("OVERDUE_PAYABLE", "high", `${overdue("PAYABLE").length} landlord item(s) overdue`, null, sumBal(overdue("PAYABLE")));
  dueSoon.forEach((v) => add(v.direction === "PAYABLE" ? "PAYABLE_DUE" : "RECEIVABLE_DUE", "medium", `${v.direction === "PAYABLE" ? "Pay landlord" : "Collect from tenant"}: ${v.label || v.chargeType}`, v.dueDate, v.balance));
  [["Owner lease", ownerAgreement], ["Tenant agreement", tenantAgreement]].forEach(([name, a]) => {
    if (!a || !["ACTIVE", "NOTICE"].includes(a.status)) return;
    // Already renewed (13): its end is not an expiry to act on, and no notice / renewal decision is pending.
    const renewed = Boolean(a.renewedByAgreementId);
    if (!renewed && within(a.endDate, t, E.ALERT_WINDOWS.leaseExpiry)) add("LEASE_EXPIRY", "high", `${name} ends`, a.endDate);
    (a.escalations || []).forEach((e) => { if (within(e.effectiveDate, t, E.ALERT_WINDOWS.escalation)) add("ESCALATION", "medium", `${name}: rent escalation`, e.effectiveDate); });
    const lockIn = a.lockInEndDate || (a.lockInMonths && (a.commencementDate || a.rentCommencementDate) ? addMonths(a.commencementDate || a.rentCommencementDate, a.lockInMonths) : null);
    if (within(lockIn, t, E.ALERT_WINDOWS.lockIn)) add("LOCK_IN_END", "medium", `${name}: lock-in ends`, lockIn);
    // The last day to give notice so the agreement ends on its end date.
    const noticeBy = a.noticeDeadlineDate || (a.endDate && a.noticePeriodMonths ? addMonths(a.endDate, -a.noticePeriodMonths) : null);
    if (!renewed && within(noticeBy, t, E.ALERT_WINDOWS.noticeDeadline)) add("NOTICE_DEADLINE", "high", `${name}: last day to give notice / decide on renewal`, noticeBy);
    if (a.noticeExpiryDate && daysBetween(t, a.noticeExpiryDate) >= 0) add("NOTICE_RUNNING", "high", `${name}: notice period ends`, a.noticeExpiryDate);
    if (!renewed && within(a.renewalDecisionDate, t, E.ALERT_WINDOWS.noticeDeadline)) add("RENEWAL_DECISION", "high", `${name}: renewal decision due`, a.renewalDecisionDate);
  });
  // Notice period (11): on the day it starts, and the vacancy it leads to.
  const n = tenantAgreement?.notice;
  if (n?.activationDate && ["SCHEDULED", "ACTIVE"].includes(n.status)) {
    const since = daysBetween(n.activationDate, t);
    if (since >= 0 && since <= 7) add("NOTICE_ACTIVATED", "high", "Tenant notice period has started - plan re-letting", n.activationDate);
  }
  const vacating = tenantAgreement && ["ACTIVE", "NOTICE"].includes(tenantAgreement.status) && !tenantAgreement.occupancyEndedAt
    ? (n?.expectedVacatingDate && ["SCHEDULED", "ACTIVE"].includes(n.status) ? n.expectedVacatingDate : tenantAgreement.vacatingDate || (tenantAgreement.renewedByAgreementId ? null : tenantAgreement.endDate)) : null;
  if (within(vacating, t, E.UPCOMING_VACANCY_DAYS)) add("UPCOMING_VACANCY", "medium", "Upcoming vacancy - tenant expected to vacate", vacating);
  // Electricity bills the company owes (5.2).
  ledger.filter((l) => l.kind === "ELECTRICITY" && l.paymentStatus !== "PAID" && l.dueDate).forEach((l) => {
    const late = daysBetween(l.dueDate, t);
    if (late > 0 || within(l.dueDate, t, E.ALERT_WINDOWS.dueSoon)) add("ELECTRICITY_DUE", late > 0 ? "high" : "medium", late > 0 ? "Electricity bill overdue" : "Electricity bill due", l.dueDate, round2((Number(l.amount) || 0) - (Number(l.amountPaid) || 0)));
  });
  const pendingTax = ledger.filter((l) => l.kind === "TAX" && ["PENDING", "MISMATCH"].includes(l.taxStatus));
  if (pendingTax.length) add("TAX_PENDING", "medium", `${pendingTax.length} TDS / GST record(s) pending or mismatched`);
  if (missingDocuments > 0) add("MISSING_DOCUMENTS", "medium", `${missingDocuments} tenant document(s) pending or rejected`);
  ["OWNER", "TENANT"].forEach((side) => {
    const d = deposits[side];
    if (!d) return;
    if (d.shortfall > 0) add("DEPOSIT_SHORTFALL", "medium", side === "OWNER" ? "Deposit to landlord not fully paid" : "Tenant deposit not fully collected", null, d.shortfall);
    if (d.outstanding > 0 && d.expectedSettlementDate && startOfDay(d.expectedSettlementDate) <= t) add("DEPOSIT_SETTLEMENT", "high", side === "OWNER" ? "Landlord deposit refund is due" : "Tenant deposit refund is due", d.expectedSettlementDate, d.outstanding);
  });
  const tenantActive = agreementEffective(tenantAgreement, today);
  const ownerRent = currentRent(ownerAgreement, today);
  // During a notice period the outgoing tenant still pays, so that is not a vacancy.
  if (ownerRent > 0 && (!tenantActive || E.HOLDING_STATUSES.includes(office?.operationalStatus))) {
    const holding = monthlyHoldingCost({ office: office || {}, ownerAgreement, tenantAgreement, date: today });
    add("VACANT_EXPOSURE", "high", `Office earning no rent while the landlord lease runs - holding cost ${holding.total.toLocaleString("en-IN")} a month`, null, holding.total);
  }
  const order = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => order[a.severity] - order[b.severity] || (a.date ? new Date(a.date) : Infinity) - (b.date ? new Date(b.date) : Infinity));
};

module.exports = {
  reconcile,
  periodInQuarter,
  gstMonths,
  quarterOf,
  tdsQuarters,
  electricityHandover,
  daysInMonth,
  monthsFrom,
  splitMonths,
  tenureLabel,
  endAfterMonths,
  noticeEndDate,
  financialYearOf,
  financialYearRange,
  expandEscalationRule,
  mergeEscalations,
  maintenanceMonthly,
  monthlyHoldingCost,
  statusPeriods,
  vacancyCost,
  officeStatement,
  addStatements,
  taxSummary,
  occupancyPeriod,
  agreementEffective,
  currentRent,
  round2,
  startOfDay,
  addMonths,
  addDays,
  daysBetween,
  rentOn,
  escalationSchedule,
  monthlyPeriods,
  dueDateFor,
  buildSchedule,
  isLocked,
  planRegeneration,
  obligationView,
  validateAllocations,
  transactionView,
  depositLedger,
  fitOutSummary,
  officeMetrics,
  officeAlerts,
};
