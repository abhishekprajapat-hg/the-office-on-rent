/*
 * Co-working notice periods (Enhancement Nov 2026, 11). The booking board
 * keeps a client's notice on their cabins (board state); this sweep alerts
 * the Admin, Managers and the employee who recorded it on the day a notice starts, once, so the cabin can
 * be planned for re-letting. Enterprise notices are handled by the
 * Enterprise reminder sweep.
 */
const CoworkingBoardState = require("../models/CoworkingBoardState");
const NoticeAlertLog = require("../models/NoticeAlertLog");

const day = (d) => String(d || "").slice(0, 10);
const todayIso = (today) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())).toISOString().slice(0, 10);

/* Notices that have started (within the last week) and are still in force, one per client. */
const startedNotices = (cabins = [], today = new Date()) => {
  const t = todayIso(today);
  const weekAgo = new Date(Date.parse(t) - 7 * 86400000).toISOString().slice(0, 10);
  const byClient = new Map();
  cabins.forEach((cabin) => {
    const n = cabin?.contract?.notice;
    if (!n?.activationDate || !cabin.client || ["WITHDRAWN", "COMPLETED"].includes(n.status)) return;
    const start = day(n.activationDate);
    if (start > t || start < weekAgo) return;
    const key = `coworking:${cabin.client.id || cabin.client.name}:${start}`;
    const row = byClient.get(key) || { key, clientName: cabin.client.name, activationDate: start, expectedVacatingDate: day(n.expectedVacatingDate), cabins: [], responsible: [] };
    row.cabins.push(cabin.label || cabin.code);
    // The employee who recorded the notice is the responsible one for it (11).
    if (/^[a-f0-9]{24}$/i.test(String(n.recordedById || "")) && !row.responsible.includes(String(n.recordedById))) row.responsible.push(String(n.recordedById));
    byClient.set(key, row);
  });
  return [...byClient.values()];
};

const runCoworkingNoticeAlerts = async ({ today = new Date() } = {}) => {
  const push = require("./push.service");
  const User = require("../models/User");
  const boards = await CoworkingBoardState.find({}).select("companyId state").lean();
  let sent = 0;
  for (const board of boards) {
    const notices = startedNotices(board.state?.cabins || [], today);
    if (!notices.length) continue;
    // eslint-disable-next-line no-await-in-loop
    const users = await User.find({ companyId: board.companyId, role: { $in: ["ADMIN", "MANAGER"] }, isActive: { $ne: false } }).select("_id").lean();
    for (const n of notices) {
      // eslint-disable-next-line no-await-in-loop
      const staff = n.responsible.length ? await User.find({ _id: { $in: n.responsible }, companyId: board.companyId, isActive: { $ne: false } }).select("_id").lean() : [];
      const to = [...new Set([...users, ...staff].map((u) => String(u._id)))];
      const message = `${n.clientName}'s notice period has started (${n.cabins.join(", ")}); expected to vacate ${n.expectedVacatingDate}`;
      try {
        // eslint-disable-next-line no-await-in-loop
        await NoticeAlertLog.create({ companyId: board.companyId, key: n.key, module: "COWORKING", message, sentTo: to });
      } catch (error) {
        if (error.code === 11000) continue;
        throw error;
      }
      sent += 1;
      push.sendToUsers(to, { title: "Co-working notice period started", body: message, url: "/coworking/booking-board", tag: `coworking-notice-${n.key}` }).catch(() => {});
    }
  }
  return { sent };
};

module.exports = { startedNotices, runCoworkingNoticeAlerts };
