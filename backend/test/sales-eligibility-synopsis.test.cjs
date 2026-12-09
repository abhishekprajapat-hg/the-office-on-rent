const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");

/*
 * Change request 2 (9 Dec 2026).
 *   A. One rule for who works sales leads - My Team, the assign/transfer lists,
 *      the transfer and bulk-assign endpoints and auto assignment all use
 *      services/salesEligibility.service.js. Custom roles count only once
 *      "Works sales leads" is switched on.
 *   B. GET /leads/team-summary/:userId - one person's pipeline synopsis.
 */

const companyId = "aaaaaaaaaaaaaaaaaaaaaaaa";
let idCounter = 0;
const newId = () => (++idCounter).toString(16).padStart(24, "0");
const plain = (value) => JSON.parse(JSON.stringify(value));

const query = (value = null) => ({
  select() { return this; }, populate() { return this; }, sort() { return this; },
  lean() { return Promise.resolve(value); },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

const response = () => ({
  code: 200,
  body: null,
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});

const load = (relative, stubs) => {
  const filename = path.resolve(__dirname, relative);
  const localRequire = createRequire(filename);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
    module, exports: module.exports,
    require: (name) => stubs[name] || localRequire(name),
    process, console, Date, setTimeout, clearTimeout, setImmediate,
  }, { filename });
  return module.exports;
};

/* Custom roles: one switched on for sales, one left off. */
const salesRole = { _id: newId(), worksLeads: true };
const siteRole = { _id: newId(), worksLeads: false };
const customRoleStub = {
  find: (filter) => {
    assert.equal(filter.worksLeads.$ne, true);
    return query([siteRole].filter((role) => String(filter.companyId) === companyId).map((role) => ({ _id: role._id })));
  },
  findOne: (filter) => query([salesRole, siteRole].find((role) => String(role._id) === String(filter._id)) || null),
};
const eligibility = () => load("../src/services/salesEligibility.service.js", {
  "../models/CustomRole": customRoleStub,
  "../models/User": { find: () => query([]) },
});

const user = (role, extra = {}) => ({ _id: newId(), name: `${role} person`, role, companyId, isActive: true, ...extra });

/* ---------------------------------------------------------- A: who counts -- */

test("built-in sales roles count; production, community, coworking admin and partners do not", async () => {
  const { isSalesEligible } = eligibility();
  for (const role of ["ADMIN", "MANAGER", "INSIDE_EXECUTIVE", "EXECUTIVE", "FIELD_EXECUTIVE"]) {
    assert.equal(await isSalesEligible(user(role)), true, role);
  }
  for (const role of ["PRODUCTION_EXECUTIVE", "COMMUNITY_MANAGER", "COWORKING_ADMIN", "CHANNEL_PARTNER"]) {
    assert.equal(await isSalesEligible(user(role)), false, role);
  }
  assert.equal(await isSalesEligible(user("EXECUTIVE", { isActive: false })), false, "inactive");
});

test("a custom role counts only when 'Works sales leads' is on", async () => {
  const { isSalesEligible } = eligibility();
  assert.equal(await isSalesEligible(user("EXECUTIVE", { customRoleId: salesRole._id })), true);
  assert.equal(await isSalesEligible(user("EXECUTIVE", { customRoleId: siteRole._id })), false, "Site Supervisor built on Executive");
  assert.equal(await isSalesEligible(user("EXECUTIVE", { customRoleId: newId() })), true, "deleted custom role -> built-in role decides");
});

test("the list filter keeps sales roles and drops custom roles that are switched off", async () => {
  const { salesEligibleUserFilter } = eligibility();
  const filter = plain(await salesEligibleUserFilter(companyId));
  assert.deepEqual(filter.role.$in, ["ADMIN", "MANAGER", "INSIDE_EXECUTIVE", "EXECUTIVE", "FIELD_EXECUTIVE"]);
  assert.equal(filter.isActive, true);
  assert.deepEqual(filter.customRoleId.$nin, [String(siteRole._id)]);
  // Narrowing never widens past the sales roles.
  const narrowed = plain(await salesEligibleUserFilter(companyId, { roles: ["EXECUTIVE", "PRODUCTION_EXECUTIVE"] }));
  assert.deepEqual(narrowed.role.$in, ["EXECUTIVE"]);
});

/* --------------------------------------------------- A: transfer refuses -- */

const leadController = ({ users = [], aggregate } = {}) => {
  const usersById = new Map(users.map((row) => [String(row._id), row]));
  const pipelines = [];
  const controller = load("../src/controllers/lead.controller.js", {
    "../services/access.service": {
      resolveAccessProfile: async () => ({ enforcePageAccess: false, permissions: [], dataScope: "OWN" }),
    },
    "../services/salesEligibility.service": eligibility(),
    "../models/User": {
      findOne: (filter) => {
        const row = usersById.get(String(filter._id));
        const ok = row && String(row.companyId) === String(filter.companyId)
          && (filter.isActive === undefined || row.isActive === filter.isActive);
        return query(ok ? row : null);
      },
      find: () => query([]),
      updateOne: async () => {},
    },
    "../models/Lead": {
      findOne: async () => ({ _id: newId(), status: "NEW", assignmentHistory: [], save: async () => { throw new Error("must not save"); } }),
      find: (filter) => ({ cast: () => filter }),
      aggregate: async (pipeline) => { pipelines.push(pipeline); return aggregate ? aggregate(pipeline, pipelines.length) : []; },
      schema: { path: () => ({ enumValues: ["NEW", "CONTACTED", "FOLLOW_UP_1", "QUALIFIED_LEAD", "INTERESTED", "INVALID", "CLOSED"] }) },
    },
  });
  return { controller, pipelines };
};

test("a lead cannot be transferred to someone outside sales", async () => {
  const admin = user("ADMIN");
  const production = user("PRODUCTION_EXECUTIVE", { name: "Ravi" });
  const supervisor = user("EXECUTIVE", { name: "Site Sup", customRoleId: siteRole._id });
  const { controller } = leadController({ users: [admin, production, supervisor] });
  for (const target of [production, supervisor]) {
    const res = response();
    await controller.assignLead({ user: admin, params: { leadId: newId() }, body: { assignedTo: target._id, reason: "test" } }, res);
    assert.equal(res.code, 400, target.name);
    assert.match(res.body.message, /does not work sales leads/);
  }
});

/* ------------------------------------------------------------ B: synopsis -- */

test("an executive cannot open someone else's synopsis", async () => {
  const exec = user("EXECUTIVE");
  const other = user("EXECUTIVE");
  const { controller } = leadController({ users: [exec, other] });
  const res = response();
  await controller.getExecutiveSynopsis({ user: exec, params: { userId: other._id }, query: {} }, res);
  assert.equal(res.code, 403);
});

test("synopsis lists every status (zeros too), counts each lead once and keeps passed-on leads apart", async () => {
  const admin = user("ADMIN");
  const exec = user("EXECUTIVE", { name: "Asha" });
  const { controller, pipelines } = leadController({
    users: [admin, exec],
    aggregate: (pipeline, n) => (n === 1
      ? [{
        byStatus: [{ _id: "NEW", count: 400 }, { _id: "INTERESTED", count: 250 }, { _id: "FOLLOW_UP_1", count: 600 }, { _id: "CLOSED", count: 12 }],
        totals: [{ current: 1262, worked: 862, overdueFollowUps: 31 }],
      }]
      : [{ passedOn: 40 }]),
  });
  const res = response();
  await controller.getExecutiveSynopsis({ user: admin, params: { userId: exec._id }, query: { from: "2026-12-01", to: "2026-12-31" } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  const body = plain(res.body);
  assert.deepEqual(body.totals, { current: 1262, worked: 862, notWorked: 400, overdueFollowUps: 31, passedOn: 40, handled: 1302 });
  assert.deepEqual(body.statuses.map((row) => row.status), ["NEW", "CONTACTED", "FOLLOW_UP_1", "QUALIFIED_LEAD", "INTERESTED", "INVALID", "CLOSED"]);
  assert.equal(body.statuses.find((row) => row.status === "CONTACTED").count, 0);
  assert.equal(body.statuses.reduce((sum, row) => sum + row.count, 0), body.totals.current, "status split adds up to the leads they hold");
  assert.equal(body.user.salesEligible, true);

  // Current leads: only theirs, filtered by when they were handed over (IST day bounds).
  const current = plain(pipelines[0]);
  assert.equal(String(current[0].$match.$and[1].assignedTo), String(exec._id));
  const period = current.find((stage) => stage.$match?._assignedAt).$match._assignedAt;
  assert.equal(period.$gte, "2026-11-30T18:30:00.000Z");
  assert.equal(period.$lt, "2026-12-31T18:30:00.000Z");
  // Passed on: someone else holds it now, and this person once handed it over.
  const passed = plain(pipelines[1])[0].$match.$and;
  assert.equal(String(passed[1].assignedTo.$ne), String(exec._id));
  assert.equal(String(passed[2]["assignmentHistory.fromUser"]), String(exec._id));
});

test("synopsis rejects a period that ends before it starts", async () => {
  const admin = user("ADMIN");
  const exec = user("EXECUTIVE");
  const { controller } = leadController({ users: [admin, exec] });
  const res = response();
  await controller.getExecutiveSynopsis({ user: admin, params: { userId: exec._id }, query: { from: "2026-12-10", to: "2026-12-01" } }, res);
  assert.equal(res.code, 400);
});
