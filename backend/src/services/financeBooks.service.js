/*
 * The same period in the books (BillStack), beside the CRM's own figures
 * (14 Dec 2026, client PDF item 7). Read only, and never added to the CRM's
 * totals: the two record the same money, so adding them would count it twice.
 * TOOR's books and Goldhawk's are separate there, each with its own key.
 */
const remote = require("./billstack.service");
const { isBillstackEnabled } = require("../config/billstack");
const { getRevenueReport, resolveRange } = require("./revenue.service");
const logger = require("../config/logger");

const STREAMS = ["COWORKING", "ENTERPRISE", "BROKERAGE", "OTHER"];
const FIELDS = ["invoices", "invoiced", "taxable", "tax", "received", "tds", "outstanding", "overdue"];
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const addRows = (rows) => Object.fromEntries(FIELDS.map((field) => [field, round2(rows.reduce((sum, row) => sum + (Number(row?.[field]) || 0), 0))]));

const readableError = (error) => {
  if (error?.remoteStatus === 404) return "BillStack does not have the finance summary yet; it needs its next update.";
  return error?.statusCode ? error.message : "BillStack could not be read";
};

/*
 * What the CRM recorded for the same work, so a difference can be seen:
 * coworking payments, the enterprise client rent (billed) and brokerage received.
 */
const buildBooksView = ({ range, companies = [], crm = null }) => {
  const read = companies.filter((company) => company.summary);
  const streams = Object.fromEntries(STREAMS.map((stream) => [stream, addRows(read.map((company) => company.summary.streams[stream]))]));
  const total = addRows(STREAMS.map((stream) => streams[stream]));
  return {
    range: { from: range.from, to: range.to },
    configured: true,
    available: read.length > 0,
    complete: read.length === companies.length,
    companies: companies.map(({ name, summary, error }) => ({ name, available: Boolean(summary), error: error || "", total: summary ? summary.total : null })),
    streams,
    total,
    crm: crm ? {
      coworking: { invoiced: round2(crm.rental?.coworking?.invoiced), received: round2(crm.rental?.coworking?.collected) },
      enterprise: { invoiced: round2(crm.rental?.enterprise?.clientRent) },
      brokerage: { received: round2(crm.brokerage?.brokerageReceived) },
    } : null,
  };
};

const getFinanceBooks = async ({ companyId, query = {} }) => {
  const range = resolveRange(query);
  if (!isBillstackEnabled(companyId)) {
    return { range: { from: range.from, to: range.to }, configured: false, available: false, companies: [] };
  }
  const read = async (name, billingCompany) => {
    try {
      return { name, summary: await remote.getBooksSummary(companyId, { from: range.from, to: range.to }, { billingCompany }) };
    } catch (error) {
      logger.warn({ message: "BillStack books summary not read", company: name, error: error.message });
      return { name, error: readableError(error) };
    }
  };
  const hasGoldhawk = Boolean(String(process.env.BILLSTACK_GOLDHAWK_API_KEY || "").trim());
  const [companies, crm] = await Promise.all([
    Promise.all([read("The Office On Rent", "TOOR"), ...(hasGoldhawk ? [read("Goldhawk", "GOLDHAWK")] : [])]),
    getRevenueReport({ companyId, query }).catch(() => null),
  ]);
  return { ...buildBooksView({ range, companies, crm }), goldhawkConnected: hasGoldhawk };
};

module.exports = { STREAMS, FIELDS, buildBooksView, getFinanceBooks };
