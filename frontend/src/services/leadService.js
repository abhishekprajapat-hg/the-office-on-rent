import api from "./api";

export const getLeadPool = async (params = {}) => {
  const res = await api.get("/leads", { params });
  return res.data;
};

/*
 * The server always paginates, so this walks the pages for screens that need the
 * lead rows themselves. Each response is bounded and the walk stops at
 * MAX_LEAD_PAGES, which caps what one screen can pull.
 *
 * Never add up figures from an unfiltered walk: past 5,000 leads they come out
 * low. Ask the server to count (getLeadReport, getLeadSummary,
 * getLeadTeamSummary) or pass a filter that keeps the list small. Reports,
 * Finance, Leaderboard and My Team were moved over on 14 Dec 2026.
 */
const LEAD_PAGE_SIZE = 200;
const MAX_LEAD_PAGES = 25;

export const getAllLeads = async (params = {}) => {
  const first = await api.get("/leads", {
    params: { limit: LEAD_PAGE_SIZE, page: 1, ...params },
  });
  const rows = first.data?.leads || [];

  // An explicit page/limit from the caller means they are driving pagination
  // themselves, so hand back exactly the page they asked for.
  if (params.page !== undefined || params.limit !== undefined) return rows;

  let pageInfo = first.data?.pagination;
  let page = 1;
  while (pageInfo?.hasNextPage && page < MAX_LEAD_PAGES) {
    page += 1;
    const next = await api.get("/leads", {
      params: { limit: LEAD_PAGE_SIZE, page, ...params },
    });
    rows.push(...(next.data?.leads || []));
    pageInfo = next.data?.pagination;
  }

  /*
   * Audit, change request 7 (9 Dec 2026): past MAX_LEAD_PAGES the list stops,
   * and any page that totals these rows would undercount without a word. Mark
   * it so those pages can say so. (Moving those totals to the server is logged
   * in the change-request tracker.)
   */
  if (pageInfo?.hasNextPage) {
    rows.truncated = true;
    rows.totalCount = Number(pageInfo.totalCount || 0) || null;
  }
  return rows;
};

/* The warning a page shows when its figures come from a cut-off lead list. */
export const truncatedLeadsMessage = (rows) => (rows?.truncated
  ? `These figures cover only the first ${rows.length.toLocaleString("en-IN")}${rows.totalCount ? ` of ${rows.totalCount.toLocaleString("en-IN")}` : ""} leads, so they are too low. Narrow the date range or filters.`
  : "");

/*
 * Exact dashboard counts, computed by the server over the same scope and
 * filters as the lead list (so a dashboard number always matches the Leads
 * page, however many leads there are). Accepts the same filters as GET /leads,
 * e.g. { assignedTo }.
 */
/* Per-employee lead counts across every page (Pipeline "My team" tab). */
export const getLeadTeamSummary = async (params = {}) => {
  const res = await api.get("/leads/team-summary", { params });
  return res.data || null;
};

/*
 * Sales analytics figures for a period, counted in the database over the same
 * scope as the lead list. bounds / previousBounds: { start, end } as Dates.
 */
export const getLeadReport = async ({ bounds = {}, previousBounds = null } = {}) => {
  const iso = (date) => (date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined);
  const res = await api.get("/leads/report-summary", {
    params: {
      tzOffsetMinutes: new Date().getTimezoneOffset(),
      from: iso(bounds.start), to: iso(bounds.end),
      previousFrom: iso(previousBounds?.start), previousTo: iso(previousBounds?.end),
    },
  });
  return res.data?.report || null;
};

/* One person's pipeline synopsis: totals, worked-on and every status. params: { from, to } (YYYY-MM-DD, India days). */
export const getExecutiveSynopsis = async (userId, params = {}) => {
  const res = await api.get(`/leads/team-summary/${userId}`, { params });
  return res.data || null;
};

export const getLeadSummary = async (params = {}) => {
  const res = await api.get("/leads/summary", {
    params: { tzOffsetMinutes: new Date().getTimezoneOffset(), ...params },
  });
  return res.data?.summary || null;
};

export const getLeadById = async (leadId) => {
  const res = await api.get(`/leads/${leadId}`);
  return res.data?.lead || null;
};

export const getLeadPaymentRequests = async (params = {}) => {
  const res = await api.get("/leads/payment-requests", { params });
  return res.data?.requests || [];
};

export const createLead = async (payload) => {
  const res = await api.post("/leads", payload);
  return res.data?.lead;
};

/*
 * assignment (Admin / Manager only; ignored for everyone else, whose uploads
 * are always assigned to themselves):
 *   { mode: "AUTO" }                 balanced auto assignment
 *   { mode: "USER", userId: "..." }  every new lead to one person
 */
export const bulkUploadLeads = async (rows = [], assignment = null) => {
  const res = await api.post("/leads/bulk", { rows, ...(assignment ? { assignment } : {}) }, { timeout: 120000 });
  return res.data || {};
};

export const updateLeadStatus = async (leadId, payload) => {
  const res = await api.patch(`/leads/${leadId}/status`, payload);
  return res.data?.lead;
};

export const completeLeadFollowUp = async (leadId) => {
  const res = await api.patch(`/leads/${leadId}/follow-up/complete`);
  return res.data?.lead || null;
};

export const assignLead = async (leadId, payloadOrUserId) => {
  const payload =
    typeof payloadOrUserId === "object" && payloadOrUserId !== null
      ? payloadOrUserId
      : { assignedTo: payloadOrUserId };
  const res = await api.patch(`/leads/${leadId}/assign`, payload);
  return res.data?.lead;
};

export const addLeadRelatedProperty = async (leadId, inventoryId) => {
  const res = await api.patch(`/leads/${leadId}/properties`, { inventoryId });
  return res.data?.lead || null;
};

export const selectLeadRelatedProperty = async (leadId, inventoryId) => {
  const res = await api.patch(`/leads/${leadId}/properties/${inventoryId}/select`);
  return res.data?.lead || null;
};

// Admin: deletes. Manager: answers 202 { approvalRequired } and waits for an Admin.
export const deleteLead = async (leadId) => {
  const res = await api.delete(`/leads/${leadId}`);
  return res.data || null;
};

export const removeLeadRelatedProperty = async (leadId, inventoryId) => {
  const res = await api.delete(`/leads/${leadId}/properties/${inventoryId}`);
  return res.data?.lead || null;
};

export const getLeadActivity = async (leadId, params = {}, options = {}) => {
  const res = await api.get(`/leads/${leadId}/activity`, { params });
  if (options.withMeta) {
    return {
      activities: res.data?.activities || [],
      pagination: res.data?.pagination || null,
    };
  }

  return res.data?.activities || [];
};

export const getLeadActivityWithMeta = async (leadId, params = {}) => {
  const res = await api.get(`/leads/${leadId}/activity`, { params });
  return {
    activities: res.data?.activities || [],
    pagination: res.data?.pagination || null,
  };
};

export const getLeadDiary = async (leadId, params = {}, options = {}) => {
  const res = await api.get(`/leads/${leadId}/diary`, { params });
  if (options.withMeta) {
    return {
      entries: res.data?.entries || [],
      pagination: res.data?.pagination || null,
    };
  }

  return res.data?.entries || [];
};

export const addLeadDiaryEntry = async (leadId, note) => {
  const res = await api.post(`/leads/${leadId}/diary`, { note });
  return res.data?.entry || null;
};

export const updateLeadDiaryEntry = async (leadId, entryId, note) => {
  const res = await api.patch(`/leads/${leadId}/diary/${entryId}`, { note });
  return res.data?.entry || null;
};

// Lead touch time and Meta reconciliation (requirements 16 Oct 2026, section 08).
export const logLeadTouch = async (leadId, payload) => (await api.post(`/leads/${leadId}/touch`, payload)).data;
export const getLeadTouchReport = async (params = {}) => (await api.get("/leads/touch-report", { params })).data;
export const getMetaLeadFailures = async (params = {}) => (await api.get("/leads/meta-failures", { params })).data;
export const resolveMetaLeadFailure = async (id, note) => (await api.patch(`/leads/meta-failures/${id}`, { note })).data;

// The lead's WhatsApp (the company's WhatsApp app): chat, messages from the CRM, follow-up, agreement.
export const getLeadWhatsApp = async (leadId) => (await api.get(`/leads/${leadId}/whatsapp`)).data;
export const sendLeadWhatsApp = async (leadId, purpose) => (await api.post(`/leads/${leadId}/whatsapp/send`, { purpose })).data;
export const setLeadWhatsAppConsent = async (leadId, given) => (await api.post(`/leads/${leadId}/whatsapp/consent`, { given })).data;
