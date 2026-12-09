/*
 * Who works sales leads (CRM change request 2A, 9 Dec 2026).
 *
 * One rule, used by every list and check that hands out leads: the Pipeline's
 * My Team cards, the assign/transfer pickers (web and mobile), the transfer and
 * bulk-assign endpoints, and automatic assignment. Before this, the picker list
 * was "every active employee", so production, maintenance and site staff showed
 * up beside the sales team.
 *
 * Eligible = active, holds a built-in sales role (Admin, Manager, Inside
 * Executive, Executive, Field Executive), and - if they hold a custom role -
 * that role has "Works sales leads" switched on.
 *
 * The custom-role switch matters because a custom role created from the Create
 * User form is based on Executive unless told otherwise, so a "Site Supervisor"
 * or "Maintenance Staff" role would otherwise count as sales. The switch is off
 * by default: a custom role is in sales only once an admin or manager says so.
 * A user whose custom role has since been deleted is treated by their built-in
 * role alone.
 */
const CustomRole = require("../models/CustomRole");
const User = require("../models/User");
const { MANUAL_LEAD_TRANSFER_TARGET_ROLES } = require("../constants/role.constants");

const SALES_ROLES = MANUAL_LEAD_TRANSFER_TARGET_ROLES;

/* Ids of this company's live custom roles that do NOT work sales leads. */
const nonSalesCustomRoleIds = async (companyId) => {
  if (!companyId) return [];
  const rows = await CustomRole.find({ companyId, isActive: true, worksLeads: { $ne: true } }).select("_id").lean();
  return rows.map((row) => row._id);
};

/*
 * Mongo filter for sales-eligible users of a company. Pass `roles` to narrow
 * further (e.g. auto-assignment only uses executives); it is intersected with
 * the sales roles, never widened.
 */
const salesEligibleUserFilter = async (companyId, { roles = SALES_ROLES, activeOnly = true } = {}) => {
  const allowed = roles.filter((role) => SALES_ROLES.includes(role));
  const blocked = await nonSalesCustomRoleIds(companyId);
  return {
    companyId,
    ...(activeOnly ? { isActive: true } : {}),
    role: { $in: allowed },
    ...(blocked.length ? { customRoleId: { $nin: blocked } } : {}),
  };
};

/* True if this user may own sales leads. `user` needs role, isActive, customRoleId, companyId. */
const isSalesEligible = async (user) => {
  if (!user || user.isActive === false || !SALES_ROLES.includes(user.role)) return false;
  if (!user.customRoleId) return true;
  const role = await CustomRole.findOne({ _id: user.customRoleId, companyId: user.companyId, isActive: true })
    .select("worksLeads").lean();
  return !role || role.worksLeads === true;
};

/* Set of user-id strings, out of `userIds`, that are sales-eligible. One query each way. */
const salesEligibleIdSet = async (companyId, userIds = []) => {
  if (!userIds.length) return new Set();
  const filter = await salesEligibleUserFilter(companyId, { activeOnly: false });
  const rows = await User.find({ ...filter, _id: { $in: userIds } }).select("_id").lean();
  return new Set(rows.map((row) => String(row._id)));
};

const notSalesMessage = (name) => `${name || "This person"} does not work sales leads, so leads cannot be assigned to them`;

module.exports = {
  SALES_ROLES,
  nonSalesCustomRoleIds,
  salesEligibleUserFilter,
  isSalesEligible,
  salesEligibleIdSet,
  notSalesMessage,
};
