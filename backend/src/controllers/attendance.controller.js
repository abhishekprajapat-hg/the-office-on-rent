const AttendanceModel = require("../models/Attendance");
const AttendancePolicy = require("../models/AttendancePolicy");
const LeaveRequestModel = require("../models/LeaveRequest");
const AttendanceRegularizationModel = require("../models/AttendanceRegularization");
const User = require("../models/User");
const { validateBreakTimeline } = require("../utils/attendanceBreaks");
const {
  MAIN_OFFICE_NAME,
  matchOfficeGeofence,
  resolveCheckInOffices,
} = require("../utils/attendanceGeofence");
const logger = require("../config/logger");
const {
  USER_ROLES,
  MANAGEMENT_ROLES,
} = require("../constants/role.constants");
const { getDescendantUsers } = require("../services/hierarchy.service");
const {
  parsePagination,
  buildPaginationMeta,
} = require("../utils/queryOptions");

const Attendance = AttendanceModel;
const { ATTENDANCE_STATUS, ATTENDANCE_SOURCE } = AttendanceModel;
const LeaveRequest = LeaveRequestModel;
const { LEAVE_TYPES, LEAVE_STATUS } = LeaveRequestModel;
const AttendanceRegularization = AttendanceRegularizationModel;
const { REGULARIZATION_STATUS } = AttendanceRegularizationModel;

const ATTENDANCE_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DEFAULT_TIMEZONE = String(process.env.ATTENDANCE_TIMEZONE || "Asia/Kolkata").trim() || "Asia/Kolkata";

// Daily report gate for checkout (requirements 16 Oct 2026, 1.1). Roles with
// no report form (Admin, Channel Partner) are never held back.
const isDailyReportMissing = async ({ user, attendanceDate }) => {
  const { resolveDailyReportFormKey } = require("../constants/dailyReport.constants");
  if (!resolveDailyReportFormKey(user)) return false;
  const DailyReport = require("../models/DailyReport");
  const found = await DailyReport.exists({ companyId: user.companyId, userId: user._id, reportDate: attendanceDate });
  return !found;
};
const BREAK_NOTE_MAX_LENGTH = 240;
const REASON_MAX_LENGTH = 500;
const MAX_HISTORY_WINDOW_DAYS = Number.parseInt(
  process.env.ATTENDANCE_MAX_HISTORY_DAYS || "",
  10,
) || 120;
const MAX_LEAVE_SPAN_DAYS = Number.parseInt(
  process.env.ATTENDANCE_MAX_LEAVE_SPAN_DAYS || "",
  10,
) || 45;
const DAY_MS = 24 * 60 * 60 * 1000;
const HALF_DAY_PRODUCTIVE_MINUTES = 4 * 60;
const FULL_DAY_PRODUCTIVE_MINUTES = (7 * 60) + 30;
const AUTO_CHECKOUT_WORKED_MINUTES = 10 * 60;
// Fallback only: the company's own cutoff lives on its attendance policy
// (lateCheckInCutoffMinutes), which an admin or manager sets from the UI.
const LATE_CHECK_IN_CUTOFF_MINUTES = (10 * 60) + 30; // 10:30 AM
const DEFAULT_OFFICE_RADIUS_METERS = Math.min(
  5000,
  Math.max(10, Number.parseInt(process.env.ATTENDANCE_OFFICE_RADIUS_METERS || "200", 10) || 200),
);
const MAX_GEOFENCE_ACCURACY_BUFFER_METERS = Math.min(
  500,
  Math.max(
    0,
    Number.parseInt(process.env.ATTENDANCE_MAX_ACCURACY_BUFFER_METERS || "150", 10) || 150,
  ),
);
const DEFAULT_GEOFENCE_ENABLED =
  String(process.env.ATTENDANCE_GEOFENCE_ENABLED || "").trim().toLowerCase() === "true";
const LIVE_ATTENDANCE_STATUS = Object.freeze({
  WORKING: "WORKING",
  BREAK: "BREAK",
});
const DEFAULT_POLICY = Object.freeze({
  timezone: DEFAULT_TIMEZONE,
  shiftStartMinutes: 10 * 60,
  shiftEndMinutes: 19 * 60,
  graceMinutes: 60,
  halfDayMinutes: 240,
  fullDayMinutes: 450,
  weeklyOffDays: [0],
  halfDayCheckInCutoffMinutes: 840,
  lateCheckInCutoffMinutes: LATE_CHECK_IN_CUTOFF_MINUTES,
  holidays: [],
  allowCheckoutDuringBreak: true,
  geofenceEnabled: DEFAULT_GEOFENCE_ENABLED,
  officeLatitude: Number.parseFloat(process.env.ATTENDANCE_OFFICE_LATITUDE || ""),
  officeLongitude: Number.parseFloat(process.env.ATTENDANCE_OFFICE_LONGITUDE || ""),
  officeRadiusMeters: DEFAULT_OFFICE_RADIUS_METERS,
  notes: "",
});

const ADMIN_ATTENDANCE_VIEW_ROLES = new Set([
  USER_ROLES.ADMIN,
  ...MANAGEMENT_ROLES,
]);

const REVIEWABLE_LEAVE_STATUS = new Set(["APPROVED", "REJECTED"]);
const REVIEWABLE_REGULARIZATION_STATUS = new Set(["APPROVED", "REJECTED"]);

const dateKeyFormatterCache = new Map();
const timePartsFormatterCache = new Map();

const getDateKeyFormatter = (timezone) => {
  const tz = String(timezone || DEFAULT_TIMEZONE).trim() || DEFAULT_TIMEZONE;
  if (!dateKeyFormatterCache.has(tz)) {
    dateKeyFormatterCache.set(
      tz,
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }),
    );
  }
  return dateKeyFormatterCache.get(tz);
};

const getTimePartsFormatter = (timezone) => {
  const tz = String(timezone || DEFAULT_TIMEZONE).trim() || DEFAULT_TIMEZONE;
  if (!timePartsFormatterCache.has(tz)) {
    timePartsFormatterCache.set(
      tz,
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    );
  }
  return timePartsFormatterCache.get(tz);
};

const toTrimmedString = (value) => String(value || "").trim();

const toSafeDate = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
};

const toInteger = (value, fallback = 0) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toPositiveInteger = (value, fallback = 0) => {
  const parsed = toInteger(value, fallback);
  return parsed < 0 ? fallback : parsed;
};

const clampInteger = (value, min, max) => Math.min(max, Math.max(min, value));

const toCoordinate = (value, min, max) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  return parsed;
};

const parseAttendanceLocation = (value = {}) => {
  const latitude = toCoordinate(value?.latitude ?? value?.lat, -90, 90);
  const longitude = toCoordinate(value?.longitude ?? value?.lng, -180, 180);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const accuracy = Number.parseFloat(value?.accuracy);
  return {
    latitude,
    longitude,
    accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null,
  };
};

const validateAttendanceGeofence = ({ policy, location, actionLabel, userId }) => {
  if (!policy.geofenceEnabled) return null;

  const offices = resolveCheckInOffices(policy, userId);
  if (!offices.length) {
    return {
      status: 400,
      message: "Office geofence is enabled but office coordinates are not configured",
    };
  }

  if (!location) {
    return {
      status: 400,
      message: `Location permission is required for ${actionLabel}`,
    };
  }

  const { match, nearest, accuracyBufferMeters } = matchOfficeGeofence({
    offices,
    location,
    maxAccuracyBufferMeters: MAX_GEOFENCE_ACCURACY_BUFFER_METERS,
  });

  if (!match) {
    const { office } = nearest;
    return {
      status: 403,
      message: offices.length > 1
        ? `You are outside all ${offices.length} offices you can check in from. The nearest, ${office.name}, allows ${office.radiusMeters} m.`
        : `You are outside the office geofence. Allowed range is ${office.radiusMeters} m.`,
      distanceMeters: nearest.distanceMeters,
      effectiveDistanceMeters: nearest.effectiveDistanceMeters,
      accuracyMeters: location.accuracy,
    };
  }

  return {
    location: {
      ...location,
      distanceMeters: match.distanceMeters,
      effectiveDistanceMeters: match.effectiveDistanceMeters,
      accuracyBufferMeters,
      officeName: match.office.name,
    },
  };
};

const toDateKeyInTimezone = (input, timezone = DEFAULT_TIMEZONE) => {
  const date = toSafeDate(input);
  if (!date) return "";

  const parts = getDateKeyFormatter(timezone).formatToParts(date);
  const byType = parts.reduce((acc, item) => {
    acc[item.type] = item.value;
    return acc;
  }, {});

  if (!byType.year || !byType.month || !byType.day) return "";
  return `${byType.year}-${byType.month}-${byType.day}`;
};

const toMinutesOfDayInTimezone = (input, timezone = DEFAULT_TIMEZONE) => {
  const date = toSafeDate(input);
  if (!date) return 0;

  const parts = getTimePartsFormatter(timezone).formatToParts(date);
  const hour = toInteger(parts.find((item) => item.type === "hour")?.value, 0);
  const minute = toInteger(parts.find((item) => item.type === "minute")?.value, 0);
  return clampInteger(hour, 0, 23) * 60 + clampInteger(minute, 0, 59);
};

const toUtcMsFromDateKey = (dateKey) => {
  const [yearRaw, monthRaw, dayRaw] = String(dateKey || "").split("-");
  const year = Number.parseInt(yearRaw, 10);
  const month = Number.parseInt(monthRaw, 10);
  const day = Number.parseInt(dayRaw, 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return Number.NaN;
  }
  return Date.UTC(year, month - 1, day);
};

const getDaySpanInclusive = (fromDateKey, toDateKey) => {
  const fromMs = toUtcMsFromDateKey(fromDateKey);
  const toMs = toUtcMsFromDateKey(toDateKey);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) {
    return 0;
  }
  return Math.floor((toMs - fromMs) / DAY_MS) + 1;
};

const buildDateKeysInRange = (fromDateKey, toDateKey) => {
  const span = getDaySpanInclusive(fromDateKey, toDateKey);
  if (!span) return [];
  const rows = [];
  let cursorMs = toUtcMsFromDateKey(fromDateKey);

  for (let index = 0; index < span; index += 1) {
    const date = new Date(cursorMs);
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    rows.push(`${year}-${month}-${day}`);
    cursorMs += DAY_MS;
  }

  return rows;
};

/*
 * Attendance summary built from the actual records for a date range.
 *
 * A working day with no attendance record and no approved leave is an absent
 * day - the daily board already shows it that way - so it is added as an
 * ABSENT row here too. Before this, only days that happened to have an ABSENT
 * record were counted, and a day nobody checked in at all went uncounted.
 * Weekly offs, today (not over yet) and days before the person joined are
 * never marked absent.
 */
const PRESENT_LIKE_STATUSES = [
  ATTENDANCE_STATUS.PRESENT,
  ATTENDANCE_STATUS.LATE,
  ATTENDANCE_STATUS.MISSED_CHECK_OUT,
  LIVE_ATTENDANCE_STATUS.WORKING,
  LIVE_ATTENDANCE_STATUS.BREAK,
];

// A person's own weekly off (if they have one) or the company's, plus company
// holidays (requirements 16 Oct 2026, 4.3/4.4).
const isWeeklyOffDateKey = (dateKey, policy, weeklyOffSchedule = null) =>
  require("../services/workCalendar").isOffDate(dateKey, {
    schedule: weeklyOffSchedule,
    policy: { ...policy, weeklyOffDays: policy?.weeklyOffDays || DEFAULT_POLICY.weeklyOffDays },
  });

const buildAttendanceSummary = ({
  attendanceMap,
  range,
  policy,
  joinedOn = null,
  now = new Date(),
  idPrefix = "absent",
  weeklyOffSchedule = null,
}) => {
  const timezone = policy?.timezone || DEFAULT_TIMEZONE;
  const todayKey = toDateKeyInTimezone(now, timezone);
  // Start counting from the joining date - but never after the first day the
  // person actually has a record (account dates can be later than real joining,
  // e.g. when older attendance was imported).
  const recordKeys = [...attendanceMap.keys()].filter(Boolean).sort();
  let joinedKey = joinedOn ? toDateKeyInTimezone(joinedOn, timezone) : "";
  if (joinedKey && recordKeys.length && recordKeys[0] < joinedKey) joinedKey = recordKeys[0];
  const firstKey = joinedKey && joinedKey > range.from ? joinedKey : range.from;
  const lastKey = range.to < todayKey ? range.to : todayKey;

  let workingDaysElapsed = 0;
  if (firstKey <= lastKey) {
    buildDateKeysInRange(firstKey, lastKey).forEach((dateKey) => {
      if (isWeeklyOffDateKey(dateKey, policy, weeklyOffSchedule)) return;
      // A week off set by hand is a day off like the company's own weekly off:
      // not a working day, so neither absent nor in the attendance percentage.
      if ([ATTENDANCE_STATUS.WEEK_OFF, ATTENDANCE_STATUS.HOLIDAY].includes(attendanceMap.get(dateKey)?.status)) return;
      if (dateKey === todayKey) {
        // Today is not over: it counts as a working day only once there is a record.
        if (attendanceMap.has(dateKey)) workingDaysElapsed += 1;
        return;
      }
      workingDaysElapsed += 1;
      if (attendanceMap.has(dateKey)) return;
      attendanceMap.set(dateKey, {
        _id: `${idPrefix}:${dateKey}`,
        attendanceDate: dateKey,
        checkInAt: null,
        checkOutAt: null,
        workedMinutes: 0,
        workedHours: 0,
        totalBreakMinutes: 0,
        totalBreakHours: 0,
        breakSessions: [],
        activeBreakStartedAt: null,
        isOnBreak: false,
        isLateCheckIn: false,
        status: ATTENDANCE_STATUS.ABSENT,
        source: "NO_RECORD",
        checkInNote: "",
        checkOutNote: "",
        createdAt: null,
        updatedAt: null,
      });
    });
  }

  const attendance = [...attendanceMap.values()].sort((left, right) =>
    String(right.attendanceDate || "").localeCompare(String(left.attendanceDate || "")));

  const countWhere = (predicate) => attendance.filter(predicate).length;
  const isLate = (row) => Boolean(row.isLateCheckIn) || row.status === ATTENDANCE_STATUS.LATE;
  const presentDays = countWhere((row) => PRESENT_LIKE_STATUSES.includes(row.status));
  const halfDays = countWhere((row) => row.status === ATTENDANCE_STATUS.HALF_DAY);
  const absentDays = countWhere((row) => row.status === ATTENDANCE_STATUS.ABSENT);
  const unrecordedAbsentDays = countWhere((row) => row.source === "NO_RECORD");
  const leaveDays = countWhere((row) => row.status === ATTENDANCE_STATUS.LEAVE);
  const weekOffDays = countWhere((row) => row.status === ATTENDANCE_STATUS.WEEK_OFF);
  const holidayDays = countWhere((row) => row.status === ATTENDANCE_STATUS.HOLIDAY);
  const pendingDays = countWhere((row) => row.status === ATTENDANCE_STATUS.PENDING);
  const lateDays = countWhere(isLate);
  // Half days that also started late, so punctuality never counts one day twice.
  const lateHalfDays = countWhere((row) => row.status === ATTENDANCE_STATUS.HALF_DAY && isLate(row));
  const checkedInDays = countWhere((row) => Boolean(row.checkInAt));
  const onTimeDays = countWhere((row) => Boolean(row.checkInAt) && !isLate(row));
  const totalWorkedMinutes = attendance.reduce((sum, row) => sum + Number(row.workedMinutes || 0), 0);
  const totalBreakMinutes = attendance.reduce((sum, row) => sum + Number(row.totalBreakMinutes || 0), 0);
  const attendedDays = presentDays + halfDays * 0.5;

  return {
    attendance,
    summary: {
      totalDays: attendance.length,
      workingDays: workingDaysElapsed,
      presentDays,
      lateDays,
      lateHalfDays,
      onTimeDays,
      halfDays,
      absentDays,
      unrecordedAbsentDays,
      leaveDays,
      weekOffDays,
      holidayDays,
      pendingDays,
      attendancePercent: workingDaysElapsed
        ? Math.min(100, Math.round((attendedDays / workingDaysElapsed) * 100))
        : 0,
      punctualityPercent: checkedInDays ? Math.round((onTimeDays / checkedInDays) * 100) : 0,
      lateCheckInCutoffMinutes: toPolicyView(policy || DEFAULT_POLICY).lateCheckInCutoffMinutes,
      totalWorkedMinutes,
      totalWorkedHours: Math.round((totalWorkedMinutes / 60) * 100) / 100,
      totalBreakMinutes,
      totalBreakHours: Math.round((totalBreakMinutes / 60) * 100) / 100,
    },
  };
};

const resolveMonthRange = (monthKey) => {
  if (!MONTH_KEY_PATTERN.test(monthKey)) return null;
  const [yearRaw, monthRaw] = monthKey.split("-");
  const year = Number.parseInt(yearRaw, 10);
  const month = Number.parseInt(monthRaw, 10);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return null;

  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${yearRaw}-${monthRaw}-01`,
    to: `${yearRaw}-${monthRaw}-${String(lastDay).padStart(2, "0")}`,
  };
};

const resolveRangeFromQuery = (query = {}) => {
  const rawFrom = toTrimmedString(query.from);
  const rawTo = toTrimmedString(query.to);
  const rawMonth = toTrimmedString(query.month);

  if (rawMonth && !rawFrom && !rawTo) {
    const rangeFromMonth = resolveMonthRange(rawMonth);
    if (!rangeFromMonth) {
      return { error: "month must be in YYYY-MM format" };
    }
    return rangeFromMonth;
  }

  const today = toDateKeyInTimezone(new Date(), DEFAULT_TIMEZONE);
  const from = rawFrom || rawTo || today;
  const to = rawTo || rawFrom || today;

  if (!ATTENDANCE_DATE_PATTERN.test(from) || !ATTENDANCE_DATE_PATTERN.test(to)) {
    return { error: "from and to must be in YYYY-MM-DD format" };
  }

  if (from > to) {
    return { error: "from cannot be greater than to" };
  }

  const daySpan = getDaySpanInclusive(from, to);
  if (!daySpan) {
    return { error: "Invalid date range" };
  }
  if (daySpan > MAX_HISTORY_WINDOW_DAYS) {
    return {
      error: `Date range cannot exceed ${MAX_HISTORY_WINDOW_DAYS} days`,
    };
  }

  return { from, to };
};

const toMinutesBetween = (startAt, endAt) => {
  const start = toSafeDate(startAt);
  const end = toSafeDate(endAt);
  if (!start || !end) return 0;
  if (end <= start) return 0;
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / (60 * 1000)));
};

const toBreakNote = (value) => toTrimmedString(value).slice(0, BREAK_NOTE_MAX_LENGTH);
const toReason = (value) => toTrimmedString(value).slice(0, REASON_MAX_LENGTH);

const normalizeBreakSessions = (
  sessions = [],
  { closeOpenAt = null, includeOpenTill = null } = {},
) => {
  const closeReference = toSafeDate(closeOpenAt);
  const includeReference = toSafeDate(includeOpenTill);
  const source = Array.isArray(sessions) ? sessions : [];

  let closedBreakMinutes = 0;
  let effectiveBreakMinutes = 0;
  let activeBreakStartedAt = null;

  const normalizedSessions = source
    .map((session) => {
      const start = toSafeDate(session?.startAt);
      if (!start) return null;

      let end = toSafeDate(session?.endAt);
      if (!end && closeReference) {
        end = closeReference;
      }
      if (end && end <= start) {
        end = null;
      }

      const closedDuration = end ? toMinutesBetween(start, end) : 0;
      let liveDuration = closedDuration;

      if (!end) {
        if (!activeBreakStartedAt) {
          activeBreakStartedAt = start;
        }
        if (includeReference && includeReference > start) {
          liveDuration = toMinutesBetween(start, includeReference);
        } else {
          liveDuration = 0;
        }
      }

      closedBreakMinutes += closedDuration;
      effectiveBreakMinutes += liveDuration;

      return {
        startAt: start,
        endAt: end || null,
        durationMinutes: closedDuration,
        breakType: session?.breakType || "UTILITY",
        expectedMinutes: session?.expectedMinutes ?? null,
        startNote: toBreakNote(session?.startNote),
        endNote: toBreakNote(session?.endNote),
        correctedBy: session?.correctedBy || null,
        correctedByName: session?.correctedByName || "",
        correctedByRole: session?.correctedByRole || "",
        correctedAt: session?.correctedAt || null,
        correctionReason: session?.correctionReason || "",
      };
    })
    .filter(Boolean);

  return {
    sessions: normalizedSessions,
    closedBreakMinutes,
    effectiveBreakMinutes,
    activeBreakStartedAt,
  };
};

const getActiveBreakIndex = (sessions = []) => {
  if (!Array.isArray(sessions) || !sessions.length) return -1;
  for (let index = sessions.length - 1; index >= 0; index -= 1) {
    const session = sessions[index];
    if (toSafeDate(session?.startAt) && !toSafeDate(session?.endAt)) {
      return index;
    }
  }
  return -1;
};

const toWorkedMinutes = (checkInAt, checkOutAt) => {
  const inTime = toSafeDate(checkInAt);
  const outTime = toSafeDate(checkOutAt);
  if (!inTime || !outTime) return 0;
  if (outTime <= inTime) return 0;
  return Math.max(0, Math.round((outTime.getTime() - inTime.getTime()) / (60 * 1000)));
};

const normalizeWeeklyOffDays = (value) => {
  const source = Array.isArray(value) ? value : [];
  const seen = new Set();
  const rows = [];
  source.forEach((item) => {
    const day = toInteger(item, -1);
    if (day < 0 || day > 6) return;
    if (seen.has(day)) return;
    seen.add(day);
    rows.push(day);
  });
  return rows.sort((left, right) => left - right);
};

const toOfficeView = (office = {}) => ({
  _id: office._id ? String(office._id) : "",
  name: toTrimmedString(office.name).slice(0, 80),
  latitude: toCoordinate(office.latitude, -90, 90),
  longitude: toCoordinate(office.longitude, -180, 180),
  radiusMeters: clampInteger(toInteger(office.radiusMeters, DEFAULT_OFFICE_RADIUS_METERS), 10, 5000),
  userIds: (Array.isArray(office.userIds) ? office.userIds : []).map(String),
});

const toPolicyView = (policy = null) => {
  const source = policy || {};
  const timezone = toTrimmedString(source.timezone) || DEFAULT_POLICY.timezone;
  const shiftStartMinutes = clampInteger(
    toInteger(source.shiftStartMinutes, DEFAULT_POLICY.shiftStartMinutes),
    0,
    1439,
  );
  const shiftEndMinutes = clampInteger(
    toInteger(source.shiftEndMinutes, DEFAULT_POLICY.shiftEndMinutes),
    0,
    1439,
  );
  const graceMinutes = clampInteger(
    toInteger(source.graceMinutes, DEFAULT_POLICY.graceMinutes),
    0,
    180,
  );
  const halfDayMinutes = clampInteger(
    toInteger(source.halfDayMinutes, DEFAULT_POLICY.halfDayMinutes),
    0,
    1000,
  );
  const fullDayMinutes = clampInteger(
    toInteger(source.fullDayMinutes, DEFAULT_POLICY.fullDayMinutes),
    0,
    1000,
  );
  const weeklyOffDays = normalizeWeeklyOffDays(source.weeklyOffDays);
  const officeLatitude = toCoordinate(source.officeLatitude, -90, 90);
  const officeLongitude = toCoordinate(source.officeLongitude, -180, 180);

  return {
    timezone,
    shiftStartMinutes,
    shiftEndMinutes,
    graceMinutes,
    halfDayMinutes,
    fullDayMinutes,
    weeklyOffDays: weeklyOffDays.length ? weeklyOffDays : [...DEFAULT_POLICY.weeklyOffDays],
    halfDayCheckInCutoffMinutes: source.halfDayCheckInCutoffMinutes === null
      ? null
      : clampInteger(toInteger(source.halfDayCheckInCutoffMinutes, DEFAULT_POLICY.halfDayCheckInCutoffMinutes), 0, 1439),
    lateCheckInCutoffMinutes: clampInteger(
      toInteger(source.lateCheckInCutoffMinutes, DEFAULT_POLICY.lateCheckInCutoffMinutes),
      0,
      1439,
    ),
    holidays: require("../services/workCalendar").normalizeHolidays(source.holidays),
    allowCheckoutDuringBreak:
      Object.prototype.hasOwnProperty.call(source || {}, "allowCheckoutDuringBreak")
        ? Boolean(source.allowCheckoutDuringBreak)
        : DEFAULT_POLICY.allowCheckoutDuringBreak,
    geofenceEnabled: Object.prototype.hasOwnProperty.call(source || {}, "geofenceEnabled")
      ? Boolean(source.geofenceEnabled)
      : DEFAULT_POLICY.geofenceEnabled,
    officeLatitude,
    officeLongitude,
    officeRadiusMeters: clampInteger(
      toInteger(source.officeRadiusMeters, DEFAULT_POLICY.officeRadiusMeters),
      10,
      5000,
    ),
    offices: (Array.isArray(source.offices) ? source.offices : []).map(toOfficeView),
    notes: toTrimmedString(source.notes).slice(0, 500),
  };
};

// What an employee is sent: only the offices they may check in from, and not
// who else may.
const toPersonalPolicyView = (policy, userId) => ({
  ...policy,
  offices: policy.offices
    .filter((office) => office.userIds.includes(String(userId)))
    .map(({ _id, name, latitude, longitude, radiusMeters }) => ({
      _id, name, latitude, longitude, radiusMeters,
    })),
});

const resolvePolicyForCompany = async (companyId) => {
  if (!companyId) return toPolicyView(DEFAULT_POLICY);
  const policy = await AttendancePolicy.findOne({ companyId }).lean();
  return toPolicyView(policy || DEFAULT_POLICY);
};

const resolveAttendanceStatus = ({
  attendanceDate,
  checkInAt,
  workedMinutes,
  policy,
}) => {
  const safePolicy = toPolicyView(policy || DEFAULT_POLICY);
  const effectiveWorkedMinutes = Math.max(0, Number(workedMinutes || 0));

  if (!checkInAt) {
    return ATTENDANCE_STATUS.ABSENT;
  }

  // Thresholds come from the company's attendance policy (Admin > Attendance
  // policy); the defaults are the company rule of 4 h for a half day and
  // 7 h 30 m for a full day of productive time.
  const halfDayMinutes = safePolicy.halfDayMinutes > 0
    ? safePolicy.halfDayMinutes
    : HALF_DAY_PRODUCTIVE_MINUTES;
  const fullDayMinutes = Math.max(
    halfDayMinutes,
    safePolicy.fullDayMinutes > 0 ? safePolicy.fullDayMinutes : FULL_DAY_PRODUCTIVE_MINUTES,
  );

  if (effectiveWorkedMinutes < halfDayMinutes) {
    return ATTENDANCE_STATUS.ABSENT;
  }

  if (effectiveWorkedMinutes < fullDayMinutes) {
    return ATTENDANCE_STATUS.HALF_DAY;
  }

  // Requirements 16 Oct 2026, 4.2: arriving at or after the half-day cutoff
  // (2:00 PM by default, inclusive) is a half day however long the person then
  // stays - and payroll never also charges it as a late arrival.
  if (isAfterHalfDayCutoff(checkInAt, safePolicy)) {
    return ATTENDANCE_STATUS.HALF_DAY;
  }

  return ATTENDANCE_STATUS.PRESENT;
};

function isAfterHalfDayCutoff(checkInAt, policy) {
  const cutoff = policy?.halfDayCheckInCutoffMinutes;
  if (cutoff === null || cutoff === undefined || !checkInAt) return false;
  return toMinutesOfDayInTimezone(checkInAt, policy.timezone || DEFAULT_TIMEZONE) >= cutoff;
}

const getMonthSpanInclusive = (fromMonthKey, toMonthKey) => {
  if (!MONTH_KEY_PATTERN.test(fromMonthKey) || !MONTH_KEY_PATTERN.test(toMonthKey)) return 0;
  const [fromYearRaw, fromMonthRaw] = fromMonthKey.split("-");
  const [toYearRaw, toMonthRaw] = toMonthKey.split("-");
  const fromYear = Number.parseInt(fromYearRaw, 10);
  const fromMonth = Number.parseInt(fromMonthRaw, 10);
  const toYear = Number.parseInt(toYearRaw, 10);
  const toMonth = Number.parseInt(toMonthRaw, 10);
  if (
    !Number.isFinite(fromYear)
    || !Number.isFinite(fromMonth)
    || !Number.isFinite(toYear)
    || !Number.isFinite(toMonth)
  ) {
    return 0;
  }
  const diff = ((toYear - fromYear) * 12) + (toMonth - fromMonth);
  return diff < 0 ? 0 : diff + 1;
};

const toMonthKeyFromDate = (value, timezone = DEFAULT_TIMEZONE) =>
  toDateKeyInTimezone(value, timezone).slice(0, 7);

const isLateCheckInTime = (checkInAt, policy = DEFAULT_POLICY) => {
  const safeCheckInAt = toSafeDate(checkInAt);
  if (!safeCheckInAt) return false;
  const safePolicy = toPolicyView(policy || DEFAULT_POLICY);
  return toMinutesOfDayInTimezone(safeCheckInAt, safePolicy.timezone)
    > safePolicy.lateCheckInCutoffMinutes;
};

const applyWorkingSnapshot = (
  attendance,
  {
    referenceTime = new Date(),
    closeOpenBreakAt = null,
    explicitBreakMinutes = null,
  } = {},
) => {
  const checkInAt = toSafeDate(attendance?.checkInAt);
  if (!checkInAt) {
    attendance.breakSessions = [];
    attendance.totalBreakMinutes = 0;
    attendance.workedMinutes = 0;
    return;
  }

  const snapshotEnd = toSafeDate(attendance?.checkOutAt) || toSafeDate(referenceTime) || new Date();
  const normalizedBreaks = normalizeBreakSessions(attendance?.breakSessions, {
    closeOpenAt: closeOpenBreakAt,
    includeOpenTill: snapshotEnd,
  });

  attendance.breakSessions = normalizedBreaks.sessions;
  const grossWorkedMinutes = toWorkedMinutes(checkInAt, snapshotEnd);
  const effectiveBreakMinutes = attendance?.checkOutAt
    ? normalizedBreaks.closedBreakMinutes
    : normalizedBreaks.effectiveBreakMinutes;
  const appliedBreakMinutes = Number.isFinite(explicitBreakMinutes)
    ? Math.max(0, Number(explicitBreakMinutes))
    : effectiveBreakMinutes;

  attendance.totalBreakMinutes = attendance?.checkOutAt
    ? (Number.isFinite(explicitBreakMinutes)
      ? Math.max(0, Number(explicitBreakMinutes))
      : normalizedBreaks.closedBreakMinutes)
    : appliedBreakMinutes;
  attendance.workedMinutes = Math.max(0, grossWorkedMinutes - appliedBreakMinutes);
};

const resolveLiveAttendanceStatus = ({
  isOnBreak,
}) => {
  if (isOnBreak) {
    return LIVE_ATTENDANCE_STATUS.BREAK;
  }

  return LIVE_ATTENDANCE_STATUS.WORKING;
};

const toAttendanceView = (row, policy = DEFAULT_POLICY) => {
  const normalizedBreaks = normalizeBreakSessions(row?.breakSessions, {
    includeOpenTill: new Date(),
  });
  const isOnBreak = Boolean(normalizedBreaks.activeBreakStartedAt);
  const referenceEnd = row?.checkOutAt || new Date();
  const grossWorkedMinutes = toWorkedMinutes(row?.checkInAt, referenceEnd);
  const breakMinutes = row?.checkOutAt
    ? Number(row?.totalBreakMinutes || normalizedBreaks.closedBreakMinutes || 0)
    : normalizedBreaks.effectiveBreakMinutes;
  const isManualStatus = row?.source === ATTENDANCE_SOURCE.MANUAL;
  const resolvedWorkedMinutes = isManualStatus
    ? Number(row?.workedMinutes || 0)
    : row?.checkOutAt
    ? Number(row?.workedMinutes || 0)
    : Math.max(0, grossWorkedMinutes - breakMinutes);
  const isLateCheckIn = isLateCheckInTime(row?.checkInAt, policy);
  const status = isManualStatus
    ? (row?.status || ATTENDANCE_STATUS.PENDING)
    : row?.checkInAt
    ? (row?.checkOutAt
      ? resolveAttendanceStatus({
        attendanceDate: row.attendanceDate,
        checkInAt: row.checkInAt,
        workedMinutes: resolvedWorkedMinutes,
        policy,
      })
      : resolveLiveAttendanceStatus({
        isOnBreak,
      }))
    : (row?.status || ATTENDANCE_STATUS.PENDING);

  return {
    _id: row._id || null,
    attendanceDate: row.attendanceDate || "",
    checkInAt: row.checkInAt || null,
    checkOutAt: row.checkOutAt || null,
    workedMinutes: resolvedWorkedMinutes,
    workedHours: Math.round((resolvedWorkedMinutes / 60) * 100) / 100,
    totalBreakMinutes: breakMinutes,
    totalBreakHours: Math.round((breakMinutes / 60) * 100) / 100,
    breakSessions: normalizedBreaks.sessions.map((session) => {
      const liveDurationMinutes = session.endAt
        ? Number(session.durationMinutes || 0)
        : toMinutesBetween(session.startAt, new Date());
      return {
        correctedBy: session.correctedBy,
        correctedByName: session.correctedByName,
        correctedByRole: session.correctedByRole,
        correctedAt: session.correctedAt,
        correctionReason: session.correctionReason,
        startAt: session.startAt || null,
        endAt: session.endAt || null,
        durationMinutes: liveDurationMinutes,
        closedDurationMinutes: Number(session.durationMinutes || 0),
        breakType: session.breakType || "UTILITY",
        expectedMinutes: session.expectedMinutes ?? null,
        startNote: session.startNote || "",
        endNote: session.endNote || "",
      };
    }),
    activeBreakStartedAt: normalizedBreaks.activeBreakStartedAt,
    breakAudit: row.breakAudit || [],
    isOnBreak,
    isLateCheckIn,
    status,
    source: row.source || ATTENDANCE_SOURCE.WEB,
    checkInNote: row.checkInNote || "",
    checkOutNote: row.checkOutNote || "",
    checkInLocation: row.checkInLocation || null,
    checkOutLocation: row.checkOutLocation || null,
    createdAt: row.createdAt || null,
    updatedAt: row.updatedAt || null,
  };
};

const addMinutes = (date, minutes) =>
  new Date(date.getTime() + (Math.max(0, Number(minutes || 0)) * 60 * 1000));

const resolveAutoCheckoutAt = (
  attendance,
  referenceTime = new Date(),
  targetWorkedMinutes = AUTO_CHECKOUT_WORKED_MINUTES,
) => {
  const checkInAt = toSafeDate(attendance?.checkInAt);
  const reference = toSafeDate(referenceTime) || new Date();
  if (!checkInAt || attendance?.checkOutAt || reference <= checkInAt) return null;

  const normalizedBreaks = normalizeBreakSessions(attendance?.breakSessions).sessions
    .filter((session) => toSafeDate(session.startAt) && toSafeDate(session.startAt) > checkInAt)
    .sort((left, right) => toSafeDate(left.startAt) - toSafeDate(right.startAt));

  let workedMinutes = 0;
  let workCursor = checkInAt;

  for (const session of normalizedBreaks) {
    const breakStart = toSafeDate(session.startAt);
    if (breakStart > reference) break;

    const workWindowEnd = breakStart > workCursor ? breakStart : workCursor;
    const workWindowMinutes = toMinutesBetween(workCursor, workWindowEnd);
    if (workedMinutes + workWindowMinutes >= targetWorkedMinutes) {
      return addMinutes(workCursor, targetWorkedMinutes - workedMinutes);
    }
    workedMinutes += workWindowMinutes;

    const breakEnd = toSafeDate(session.endAt);
    if (!breakEnd || breakEnd > reference) return null;
    if (breakEnd > workCursor) {
      workCursor = breakEnd;
    }
  }

  const finalWorkMinutes = toMinutesBetween(workCursor, reference);
  if (workedMinutes + finalWorkMinutes >= targetWorkedMinutes) {
    return addMinutes(workCursor, targetWorkedMinutes - workedMinutes);
  }

  return null;
};

const applyAutoCheckoutIfDue = async (
  attendance,
  policy = DEFAULT_POLICY,
  referenceTime = new Date(),
) => {
  if (!attendance?.checkInAt || attendance.checkOutAt) return false;

  const autoCheckoutAt = resolveAutoCheckoutAt(attendance, referenceTime);
  if (!autoCheckoutAt) {
    applyWorkingSnapshot(attendance, { referenceTime });
    return false;
  }

  attendance.checkOutAt = autoCheckoutAt;
  applyWorkingSnapshot(attendance, {
    referenceTime: autoCheckoutAt,
    closeOpenBreakAt: autoCheckoutAt,
  });
  attendance.workedMinutes = AUTO_CHECKOUT_WORKED_MINUTES;
  attendance.status = resolveAttendanceStatus({
    attendanceDate: attendance.attendanceDate,
    checkInAt: attendance.checkInAt,
    workedMinutes: attendance.workedMinutes,
    policy,
  });
  attendance.checkOutNote = attendance.checkOutNote || "Auto checked out after 10 working hours";
  attendance.metadata = {
    ...(attendance.metadata || {}),
    autoCheckOutAt: referenceTime,
    autoCheckOutReason: "10_WORKING_HOURS_EXCLUDING_BREAK",
  };

  await attendance.save();
  return true;
};

const autoCheckoutDueAttendanceRows = async ({
  companyId,
  userIds = [],
  attendanceDate = null,
  fromDate = null,
  toDate = null,
  policy = DEFAULT_POLICY,
  referenceTime = new Date(),
}) => {
  if (!companyId) return 0;

  const query = {
    companyId,
    checkInAt: { $ne: null },
    checkOutAt: null,
  };

  if (userIds.length) {
    query.userId = { $in: userIds };
  }
  if (attendanceDate) {
    query.attendanceDate = attendanceDate;
  } else if (fromDate && toDate) {
    query.attendanceDate = { $gte: fromDate, $lte: toDate };
  }

  const rows = await Attendance.find(query);
  let updatedCount = 0;
  for (const attendance of rows) {
    // eslint-disable-next-line no-await-in-loop
    const updated = await applyAutoCheckoutIfDue(attendance, policy, referenceTime);
    if (updated) updatedCount += 1;
  }
  return updatedCount;
};

const toUserView = (user) => ({
  _id: user._id,
  name: user.name || "",
  email: user.email || "",
  role: user.role || "",
  profileImageUrl: user.profileImageUrl || "",
});

const toLeaveView = (row) => ({
  _id: row._id,
  userId: row.userId,
  fromDate: row.fromDate,
  toDate: row.toDate,
  totalDays: Number(row.totalDays || 0),
  leaveType: row.leaveType || "CASUAL",
  reason: row.reason || "",
  status: row.status || "PENDING",
  reviewedBy: row.reviewedBy || null,
  reviewedAt: row.reviewedAt || null,
  reviewNote: row.reviewNote || "",
  createdAt: row.createdAt || null,
  updatedAt: row.updatedAt || null,
});

const toRegularizationView = (row) => ({
  _id: row._id,
  userId: row.userId,
  attendanceDate: row.attendanceDate || "",
  requestedCheckInAt: row.requestedCheckInAt || null,
  requestedCheckOutAt: row.requestedCheckOutAt || null,
  requestedTotalBreakMinutes: Number(row.requestedTotalBreakMinutes || 0),
  reason: row.reason || "",
  status: row.status || "PENDING",
  reviewedBy: row.reviewedBy || null,
  reviewedAt: row.reviewedAt || null,
  reviewNote: row.reviewNote || "",
  resolvedAttendanceId: row.resolvedAttendanceId || null,
  createdAt: row.createdAt || null,
  updatedAt: row.updatedAt || null,
});

const getScopedUsersForAttendanceViewer = async (viewer) => {
  if (!viewer?.companyId) return [];

  if (viewer.role === USER_ROLES.ADMIN) {
    return User.find({
      companyId: viewer.companyId,
      isActive: true,
      role: { $ne: USER_ROLES.ADMIN },
    })
      .select("_id name email role profileImageUrl")
      .sort({ name: 1 })
      .lean();
  }

  if (MANAGEMENT_ROLES.includes(viewer.role)) {
    const descendants = await getDescendantUsers({
      rootUserId: viewer._id,
      companyId: viewer.companyId,
      includeInactive: false,
      select: "_id name email role parentId isActive profileImageUrl",
    });
    const rows = descendants.map((row) => ({
      _id: row._id,
      name: row.name || "",
      email: row.email || "",
      role: row.role || "",
      profileImageUrl: row.profileImageUrl || "",
    }));

    const me = await User.findOne({
      _id: viewer._id,
      companyId: viewer.companyId,
      isActive: true,
    })
      .select("_id name email role profileImageUrl")
      .lean();

    return me
      ? [me, ...rows].sort((left, right) =>
        String(left.name || "").localeCompare(String(right.name || "")))
      : rows;
  }

  return [];
};

const getApprovedLeavesMap = async ({
  companyId,
  userIds = [],
  fromDate,
  toDate,
}) => {
  if (!companyId || !userIds.length || !fromDate || !toDate) {
    return new Map();
  }

  const leaveRows = await LeaveRequest.find({
    companyId,
    userId: { $in: userIds },
    status: "APPROVED",
    fromDate: { $lte: toDate },
    toDate: { $gte: fromDate },
  })
    .select("_id userId fromDate toDate leaveType reason status")
    .lean();

  const map = new Map();
  leaveRows.forEach((row) => {
    const start = row.fromDate < fromDate ? fromDate : row.fromDate;
    const end = row.toDate > toDate ? toDate : row.toDate;
    buildDateKeysInRange(start, end).forEach((dateKey) => {
      const userKey = String(row.userId);
      if (!map.has(userKey)) {
        map.set(userKey, new Map());
      }
      map.get(userKey).set(dateKey, row);
    });
  });

  return map;
};

const canManageAttendance = (role) => ADMIN_ATTENDANCE_VIEW_ROLES.has(String(role || ""));

const ensureManageAttendanceRole = (req, res) => {
  if (!canManageAttendance(req.user?.role)) {
    res.status(403).json({
      message: "Only admin and management roles can perform this action",
    });
    return false;
  }
  return true;
};

const ensurePersonalAttendanceRole = (req, res) => {
  if (req.user?.role === USER_ROLES.ADMIN) {
    res.status(403).json({
      message: "Admin users audit attendance and cannot mark personal attendance",
    });
    return false;
  }
  return true;
};

const ensureUserInScope = async ({ actor, targetUserId }) => {
  if (!actor?.companyId || !targetUserId) return false;
  if (actor.role === USER_ROLES.ADMIN) return true;
  if (!MANAGEMENT_ROLES.includes(actor.role)) return false;
  const descendants = await getDescendantUsers({
    rootUserId: actor._id,
    companyId: actor.companyId,
    includeInactive: false,
    select: "_id role parentId isActive",
  });
  return descendants.some((row) => String(row._id) === String(targetUserId))
    || String(actor._id) === String(targetUserId);
};

exports.runAutoCheckoutSweep = async (referenceTime = new Date()) => {
  const companyIds = await Attendance.distinct("companyId", {
    checkInAt: { $ne: null },
    checkOutAt: null,
  });

  let updatedCount = 0;
  for (const companyId of companyIds) {
    // eslint-disable-next-line no-await-in-loop
    const policy = await resolvePolicyForCompany(companyId);
    // eslint-disable-next-line no-await-in-loop
    updatedCount += await autoCheckoutDueAttendanceRows({
      companyId,
      policy,
      referenceTime,
    });
  }
  return updatedCount;
};

exports.getAttendancePolicy = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const policy = await resolvePolicyForCompany(req.user.companyId);
    return res.json({ policy });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getAttendancePolicy failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.upsertAttendancePolicy = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const payload = {
      timezone: toTrimmedString(req.body?.timezone) || DEFAULT_POLICY.timezone,
      shiftStartMinutes: clampInteger(
        toInteger(req.body?.shiftStartMinutes, DEFAULT_POLICY.shiftStartMinutes),
        0,
        1439,
      ),
      shiftEndMinutes: clampInteger(
        toInteger(req.body?.shiftEndMinutes, DEFAULT_POLICY.shiftEndMinutes),
        0,
        1439,
      ),
      graceMinutes: clampInteger(
        toInteger(req.body?.graceMinutes, DEFAULT_POLICY.graceMinutes),
        0,
        180,
      ),
      halfDayMinutes: clampInteger(
        toInteger(req.body?.halfDayMinutes, DEFAULT_POLICY.halfDayMinutes),
        0,
        1000,
      ),
      fullDayMinutes: clampInteger(
        toInteger(req.body?.fullDayMinutes, DEFAULT_POLICY.fullDayMinutes),
        0,
        1000,
      ),
      weeklyOffDays: normalizeWeeklyOffDays(req.body?.weeklyOffDays),
      // Requirements 16 Oct 2026, 4.2 / 4.4.
      halfDayCheckInCutoffMinutes: req.body?.halfDayCheckInCutoffMinutes === null
        ? null
        : clampInteger(toInteger(req.body?.halfDayCheckInCutoffMinutes, DEFAULT_POLICY.halfDayCheckInCutoffMinutes), 0, 1439),
      holidays: require("../services/workCalendar").normalizeHolidays(req.body?.holidays).slice(0, 60),
      allowCheckoutDuringBreak: Object.prototype.hasOwnProperty.call(req.body || {}, "allowCheckoutDuringBreak")
        ? Boolean(req.body.allowCheckoutDuringBreak)
        : DEFAULT_POLICY.allowCheckoutDuringBreak,
      geofenceEnabled: Object.prototype.hasOwnProperty.call(req.body || {}, "geofenceEnabled")
        ? Boolean(req.body.geofenceEnabled)
        : DEFAULT_POLICY.geofenceEnabled,
      officeLatitude: toCoordinate(req.body?.officeLatitude, -90, 90),
      officeLongitude: toCoordinate(req.body?.officeLongitude, -180, 180),
      officeRadiusMeters: clampInteger(
        toInteger(req.body?.officeRadiusMeters, DEFAULT_POLICY.officeRadiusMeters),
        10,
        5000,
      ),
      notes: toTrimmedString(req.body?.notes).slice(0, 500),
    };

    if (!payload.weeklyOffDays.length) {
      payload.weeklyOffDays = [...DEFAULT_POLICY.weeklyOffDays];
    }
    // Late cutoff: only changed when the request sends it, so a screen that
    // saves other policy fields never resets it.
    if (Object.prototype.hasOwnProperty.call(req.body || {}, "lateCheckInCutoffMinutes")) {
      const lateCutoff = toInteger(req.body.lateCheckInCutoffMinutes, Number.NaN);
      if (!Number.isInteger(lateCutoff) || lateCutoff < 0 || lateCutoff > 1439) {
        return res.status(400).json({ message: "Late check-in time must be a valid time of day" });
      }
      if (payload.halfDayCheckInCutoffMinutes !== null && lateCutoff >= payload.halfDayCheckInCutoffMinutes) {
        return res.status(400).json({ message: "Late check-in time must be earlier than the half-day cutoff" });
      }
      payload.lateCheckInCutoffMinutes = lateCutoff;
    }
    if (
      payload.geofenceEnabled
      && (!Number.isFinite(payload.officeLatitude) || !Number.isFinite(payload.officeLongitude))
    ) {
      return res.status(400).json({
        message: "Valid office latitude and longitude are required when geofence is enabled",
      });
    }

    const updated = await AttendancePolicy.findOneAndUpdate(
      { companyId: req.user.companyId },
      { $set: payload },
      { upsert: true, setDefaultsOnInsert: true, returnDocument: "after" },
    ).lean();

    return res.json({
      message: "Attendance policy updated",
      policy: toPolicyView(updated),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "upsertAttendancePolicy failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

const MAX_EXTRA_OFFICES = 25;

const toOfficesResponse = (policy, assignableUsers) => ({
  offices: policy.offices,
  assignableUsers: assignableUsers.map((row) => ({
    _id: String(row._id),
    name: row.name || "",
    role: row.role || "",
    profileImageUrl: row.profileImageUrl || "",
  })),
});

/*
 * Further offices, and who may check in from each. The people listed are the
 * ones the viewer can manage - everyone for an admin, their own team for a
 * manager - so the page can offer exactly those.
 */
exports.getAttendanceOffices = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const [policy, assignableUsers] = await Promise.all([
      resolvePolicyForCompany(req.user.companyId),
      getScopedUsersForAttendanceViewer(req.user),
    ]);
    return res.json(toOfficesResponse(policy, assignableUsers));
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getAttendanceOffices failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

/*
 * Replaces the further offices. A manager changes access only for their own
 * team: anyone else already allowed at an office stays allowed, and anyone
 * outside the team in the request is ignored.
 */
exports.updateAttendanceOffices = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const rows = req.body?.offices;
    if (!Array.isArray(rows)) {
      return res.status(400).json({ message: "offices must be a list" });
    }
    if (rows.length > MAX_EXTRA_OFFICES) {
      return res.status(400).json({ message: `Up to ${MAX_EXTRA_OFFICES} offices can be added` });
    }

    const companyId = req.user.companyId;
    const [stored, assignableUsers] = await Promise.all([
      AttendancePolicy.findOne({ companyId }).select("offices").lean(),
      getScopedUsersForAttendanceViewer(req.user),
    ]);
    const inScope = new Set(assignableUsers.map((row) => String(row._id)));
    const storedById = new Map((stored?.offices || []).map((office) => [String(office._id), office]));

    const offices = [];
    const seenNames = new Set([MAIN_OFFICE_NAME.toLowerCase()]);
    for (const [index, row] of rows.entries()) {
      const name = toTrimmedString(row?.name).slice(0, 80);
      const latitude = toCoordinate(row?.latitude, -90, 90);
      const longitude = toCoordinate(row?.longitude, -180, 180);
      if (!name) {
        return res.status(400).json({ message: `Office ${index + 1} needs a name` });
      }
      if (seenNames.has(name.toLowerCase())) {
        return res.status(400).json({ message: `There is already an office called ${name}` });
      }
      seenNames.add(name.toLowerCase());
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return res.status(400).json({ message: `${name} needs a valid latitude and longitude` });
      }

      const existing = storedById.get(String(row?._id || ""));
      const keptOutsideScope = (existing?.userIds || [])
        .map(String)
        .filter((userId) => !inScope.has(userId));
      const requested = (Array.isArray(row?.userIds) ? row.userIds : [])
        .map(String)
        .filter((userId) => inScope.has(userId));

      offices.push({
        ...(existing ? { _id: existing._id } : {}),
        name,
        latitude,
        longitude,
        radiusMeters: clampInteger(toInteger(row?.radiusMeters, DEFAULT_OFFICE_RADIUS_METERS), 10, 5000),
        userIds: [...new Set([...keptOutsideScope, ...requested])],
      });
    }

    // A company with no saved policy runs on the defaults; writing the offices
    // must not swap those for the schema's own.
    const insertDefaults = toPolicyView(DEFAULT_POLICY);
    delete insertDefaults.offices;
    const updated = await AttendancePolicy.findOneAndUpdate(
      { companyId },
      { $set: { offices }, $setOnInsert: insertDefaults },
      { upsert: true, setDefaultsOnInsert: true, returnDocument: "after" },
    ).lean();

    return res.json({
      message: "Offices updated",
      ...toOfficesResponse(toPolicyView(updated), assignableUsers),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "updateAttendanceOffices failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.checkIn = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensurePersonalAttendanceRole(req, res)) return null;

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const now = new Date();
    const attendanceDate = toDateKeyInTimezone(now, policy.timezone);
    if (!ATTENDANCE_DATE_PATTERN.test(attendanceDate)) {
      return res.status(500).json({ message: "Failed to resolve attendance date" });
    }

    const rawSource = toTrimmedString(req.body?.source).toUpperCase();
    const source = Object.values(ATTENDANCE_SOURCE).includes(rawSource)
      ? rawSource
      : ATTENDANCE_SOURCE.WEB;
    const checkInNote = toTrimmedString(req.body?.note).slice(0, 240);
    const parsedLocation = parseAttendanceLocation(req.body?.location);
    const geofenceResult = validateAttendanceGeofence({
      policy,
      location: parsedLocation,
      actionLabel: "check-in",
      userId: req.user._id,
    });
    if (geofenceResult?.status) {
      return res.status(geofenceResult.status).json({
        message: geofenceResult.message,
        distanceMeters: geofenceResult.distanceMeters,
        effectiveDistanceMeters: geofenceResult.effectiveDistanceMeters,
        accuracyMeters: geofenceResult.accuracyMeters,
      });
    }
    const userAgent = toTrimmedString(req.headers["user-agent"]).slice(0, 400);
    const ipAddress =
      toTrimmedString(req.headers["x-forwarded-for"]).split(",")[0].trim()
      || toTrimmedString(req.ip);

    let attendance = await Attendance.findOne({
      companyId: req.user.companyId,
      userId: req.user._id,
      attendanceDate,
    });

    if (attendance?.checkInAt) {
      const autoCheckedOut = await applyAutoCheckoutIfDue(attendance, policy, now);
      if (autoCheckedOut) {
        return res.status(409).json({
          message: "You were auto checked out after 10 working hours. You cannot check in again today.",
          attendance: toAttendanceView(attendance, policy),
        });
      }
      return res.status(409).json({
        message: "Already checked in for today",
        attendance: toAttendanceView(attendance, policy),
      });
    }

    if (!attendance) {
      attendance = new Attendance({
        companyId: req.user.companyId,
        userId: req.user._id,
        attendanceDate,
      });
    }

    attendance.checkInAt = now;
    attendance.checkOutAt = null;
    attendance.workedMinutes = 0;
    attendance.totalBreakMinutes = 0;
    attendance.breakSessions = [];
    attendance.checkInLocation = geofenceResult?.location || parsedLocation || null;
    attendance.checkOutLocation = null;
    attendance.status = ATTENDANCE_STATUS.PENDING;
    attendance.source = source;
    attendance.checkInNote = checkInNote;
    attendance.checkOutNote = "";
    attendance.metadata = {
      ...(attendance.metadata || {}),
      checkInIp: ipAddress,
      checkInUserAgent: userAgent,
    };

    await attendance.save();

    return res.status(201).json({
      message: "Checked in successfully",
      attendance: toAttendanceView(attendance, policy),
      timezone: policy.timezone,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "Attendance already exists for today" });
    }
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "checkIn failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.startBreak = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensurePersonalAttendanceRole(req, res)) return null;

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const now = new Date();
    const attendanceDate = toDateKeyInTimezone(now, policy.timezone);
    if (!ATTENDANCE_DATE_PATTERN.test(attendanceDate)) {
      return res.status(500).json({ message: "Failed to resolve attendance date" });
    }

    const attendance = await Attendance.findOne({
      companyId: req.user.companyId,
      userId: req.user._id,
      attendanceDate,
    });

    if (!attendance || !attendance.checkInAt) {
      return res.status(400).json({ message: "Check-in is required before starting break" });
    }
    if (await applyAutoCheckoutIfDue(attendance, policy, now)) {
      return res.status(400).json({
        message: "You were auto checked out after 10 working hours",
        attendance: toAttendanceView(attendance, policy),
      });
    }
    if (attendance.checkOutAt) {
      return res.status(400).json({ message: "Cannot start break after check-out" });
    }

    const normalized = normalizeBreakSessions(attendance.breakSessions, {
      includeOpenTill: now,
    });
    if (normalized.activeBreakStartedAt) {
      return res.status(409).json({
        message: "Break already started",
        attendance: toAttendanceView(attendance, policy),
      });
    }

    const breakType = String(req.body?.breakType || "").toUpperCase();
    const breakDurations = { LUNCH: 30, TEA: 15, COFFEE: 15, UTILITY: null };
    if (!Object.hasOwn(breakDurations, breakType)) return res.status(400).json({ message: "Select Lunch, Tea, Coffee or Utility break" });
    if (breakType === "UTILITY" && !toBreakNote(req.body?.note)) return res.status(400).json({ message: "Enter a reason for the utility break" });
    attendance.breakSessions = [
      ...normalized.sessions,
      {
        startAt: now,
        endAt: null,
        durationMinutes: 0,
        breakType,
        expectedMinutes: breakDurations[breakType],
        startNote: toBreakNote(req.body?.note),
        endNote: "",
      },
    ];

    applyWorkingSnapshot(attendance, { referenceTime: now });
    await attendance.save();

    return res.status(201).json({
      message: "Break started",
      attendance: toAttendanceView(attendance, policy),
      timezone: policy.timezone,
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "startBreak failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.endBreak = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensurePersonalAttendanceRole(req, res)) return null;

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const now = new Date();
    const attendanceDate = toDateKeyInTimezone(now, policy.timezone);
    if (!ATTENDANCE_DATE_PATTERN.test(attendanceDate)) {
      return res.status(500).json({ message: "Failed to resolve attendance date" });
    }

    const attendance = await Attendance.findOne({
      companyId: req.user.companyId,
      userId: req.user._id,
      attendanceDate,
    });

    if (!attendance || !attendance.checkInAt) {
      return res.status(400).json({ message: "Check-in is required before ending break" });
    }
    if (await applyAutoCheckoutIfDue(attendance, policy, now)) {
      return res.status(400).json({
        message: "You were auto checked out after 10 working hours",
        attendance: toAttendanceView(attendance, policy),
      });
    }
    if (attendance.checkOutAt) {
      return res.status(400).json({ message: "Cannot end break after check-out" });
    }

    const currentSessions = normalizeBreakSessions(attendance.breakSessions, {
      includeOpenTill: now,
    }).sessions;
    const activeBreakIndex = getActiveBreakIndex(currentSessions);
    if (activeBreakIndex < 0) {
      return res.status(400).json({ message: "No active break found" });
    }

    currentSessions[activeBreakIndex] = {
      ...currentSessions[activeBreakIndex],
      endAt: now,
      durationMinutes: toMinutesBetween(currentSessions[activeBreakIndex].startAt, now),
      endNote: toBreakNote(req.body?.note),
    };

    attendance.breakSessions = currentSessions;
    applyWorkingSnapshot(attendance, { referenceTime: now });
    await attendance.save();

    return res.json({
      message: "Break ended",
      attendance: toAttendanceView(attendance, policy),
      timezone: policy.timezone,
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "endBreak failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.checkOut = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensurePersonalAttendanceRole(req, res)) return null;

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const now = new Date();
    const attendanceDate = toDateKeyInTimezone(now, policy.timezone);
    if (!ATTENDANCE_DATE_PATTERN.test(attendanceDate)) {
      return res.status(500).json({ message: "Failed to resolve attendance date" });
    }

    const attendance = await Attendance.findOne({
      companyId: req.user.companyId,
      userId: req.user._id,
      attendanceDate,
    });

    if (!attendance || !attendance.checkInAt) {
      return res.status(400).json({ message: "Check-in is required before check-out" });
    }
    if (await applyAutoCheckoutIfDue(attendance, policy, now)) {
      return res.json({
        message: "Auto checked out after 10 working hours",
        attendance: toAttendanceView(attendance, policy),
        timezone: policy.timezone,
      });
    }
    if (attendance.checkOutAt) {
      return res.status(409).json({
        message: "Already checked out for today",
        attendance: toAttendanceView(attendance, policy),
      });
    }

    // Requirements 16 Oct 2026, 1.1: no checkout until today's daily report is in.
    if (await isDailyReportMissing({ user: req.user, attendanceDate })) {
      return res.status(428).json({
        code: "DAILY_REPORT_REQUIRED",
        message: "You haven't submitted your daily report. Please submit it before checking out.",
        reportDate: attendanceDate,
      });
    }

    const normalizedBreaks = normalizeBreakSessions(attendance.breakSessions, {
      includeOpenTill: now,
    });
    if (normalizedBreaks.activeBreakStartedAt && !policy.allowCheckoutDuringBreak) {
      return res.status(400).json({
        message: "Active break must be ended before check-out as per attendance policy",
      });
    }

    const parsedLocation = parseAttendanceLocation(req.body?.location);
    // Checkout is allowed from any location; all other action policies remain intact.

    attendance.checkOutAt = now;
    applyWorkingSnapshot(attendance, {
      referenceTime: now,
      closeOpenBreakAt: now,
    });
    attendance.status = resolveAttendanceStatus({
      attendanceDate,
      checkInAt: attendance.checkInAt,
      workedMinutes: attendance.workedMinutes,
      policy,
    });
    attendance.checkOutNote = toTrimmedString(req.body?.note).slice(0, 240);
    attendance.checkOutLocation = parsedLocation || null;
    attendance.metadata = {
      ...(attendance.metadata || {}),
      checkOutIp:
        toTrimmedString(req.headers["x-forwarded-for"]).split(",")[0].trim()
        || toTrimmedString(req.ip),
      checkOutUserAgent: toTrimmedString(req.headers["user-agent"]).slice(0, 400),
    };

    await attendance.save();

    return res.json({
      message: "Checked out successfully",
      attendance: toAttendanceView(attendance, policy),
      timezone: policy.timezone,
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "checkOut failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getMyLeaveBalance = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (req.user?.role === USER_ROLES.ADMIN) {
      return res.status(403).json({ message: "Admin users do not have employee leave balance" });
    }

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const requestedMonth = toTrimmedString(req.query.month) || toMonthKeyFromDate(new Date(), policy.timezone);
    if (!MONTH_KEY_PATTERN.test(requestedMonth)) {
      return res.status(400).json({ message: "month must be in YYYY-MM format" });
    }

    const user = await User.findOne({
      _id: req.user._id,
      companyId: req.user.companyId,
      isActive: true,
    })
      .select("_id createdAt role")
      .lean();

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    if (user.role === USER_ROLES.ADMIN) {
      return res.status(403).json({ message: "Admin users do not have employee leave balance" });
    }

    const startMonth = toMonthKeyFromDate(user.createdAt || new Date(), policy.timezone);
    const monthsAccrued = getMonthSpanInclusive(startMonth, requestedMonth);
    const accrued = monthsAccrued;
    const requestedMonthRange = resolveMonthRange(requestedMonth);

    const leaveRows = await LeaveRequest.find({
      companyId: req.user.companyId,
      userId: req.user._id,
      status: { $in: ["PENDING", "APPROVED"] },
      leaveType: { $ne: "UNPAID" },
      fromDate: { $lte: requestedMonthRange.to },
    })
      .select("_id fromDate toDate totalDays leaveType status")
      .lean();

    const approvedDays = leaveRows
      .filter((row) => row.status === "APPROVED")
      .reduce((sum, row) => sum + Number(row.totalDays || 0), 0);
    const pendingDays = leaveRows
      .filter((row) => row.status === "PENDING")
      .reduce((sum, row) => sum + Number(row.totalDays || 0), 0);
    // Every two half days use one leave (21 Oct 2026), counted over the same
    // period as the balance: joining month to the requested month, up to today.
    const todayKey = toDateKeyInTimezone(new Date(), policy.timezone);
    const halfDayThrough = requestedMonthRange.to < todayKey ? requestedMonthRange.to : todayKey;
    const halfDays = await Attendance.countDocuments({
      companyId: req.user.companyId,
      userId: user._id,
      status: ATTENDANCE_STATUS.HALF_DAY,
      attendanceDate: { $gte: `${startMonth}-01`, $lte: halfDayThrough },
    });

    return res.json({
      month: requestedMonth,
      timezone: policy.timezone,
      monthlyAccrual: 1,
      accrualStartMonth: startMonth,
      monthsAccrued,
      halfDaysPerLeave: require("../services/leaveBalance").HALF_DAYS_PER_LEAVE,
      ...require("../services/leaveBalance").computeLeaveBalance({ accrued, approvedDays, pendingDays, halfDays }),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getMyLeaveBalance failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getLeaveBalanceForAdmin = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const targetUserId = toTrimmedString(req.params?.userId);
    if (!targetUserId) {
      return res.status(400).json({ message: "userId is required" });
    }

    const inScope = await ensureUserInScope({
      actor: req.user,
      targetUserId,
    });
    if (!inScope) {
      return res.status(403).json({ message: "User is outside your attendance scope" });
    }

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const requestedMonth = toTrimmedString(req.query.month) || toMonthKeyFromDate(new Date(), policy.timezone);
    if (!MONTH_KEY_PATTERN.test(requestedMonth)) {
      return res.status(400).json({ message: "month must be in YYYY-MM format" });
    }

    const user = await User.findOne({
      _id: targetUserId,
      companyId: req.user.companyId,
    })
      .select("_id createdAt role")
      .lean();

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    if (user.role === USER_ROLES.ADMIN) {
      return res.status(403).json({ message: "Admin users do not have employee leave balance" });
    }

    const startMonth = toMonthKeyFromDate(user.createdAt || new Date(), policy.timezone);
    const monthsAccrued = getMonthSpanInclusive(startMonth, requestedMonth);
    const accrued = monthsAccrued;
    const requestedMonthRange = resolveMonthRange(requestedMonth);

    const leaveRows = await LeaveRequest.find({
      companyId: req.user.companyId,
      userId: user._id,
      status: { $in: ["PENDING", "APPROVED"] },
      leaveType: { $ne: "UNPAID" },
      fromDate: { $lte: requestedMonthRange.to },
    })
      .select("_id fromDate toDate totalDays leaveType status")
      .lean();

    const approvedDays = leaveRows
      .filter((row) => row.status === "APPROVED")
      .reduce((sum, row) => sum + Number(row.totalDays || 0), 0);
    const pendingDays = leaveRows
      .filter((row) => row.status === "PENDING")
      .reduce((sum, row) => sum + Number(row.totalDays || 0), 0);
    // Every two half days use one leave (21 Oct 2026), counted over the same
    // period as the balance: joining month to the requested month, up to today.
    const todayKey = toDateKeyInTimezone(new Date(), policy.timezone);
    const halfDayThrough = requestedMonthRange.to < todayKey ? requestedMonthRange.to : todayKey;
    const halfDays = await Attendance.countDocuments({
      companyId: req.user.companyId,
      userId: user._id,
      status: ATTENDANCE_STATUS.HALF_DAY,
      attendanceDate: { $gte: `${startMonth}-01`, $lte: halfDayThrough },
    });

    return res.json({
      month: requestedMonth,
      timezone: policy.timezone,
      monthlyAccrual: 1,
      accrualStartMonth: startMonth,
      monthsAccrued,
      halfDaysPerLeave: require("../services/leaveBalance").HALF_DAYS_PER_LEAVE,
      ...require("../services/leaveBalance").computeLeaveBalance({ accrued, approvedDays, pendingDays, halfDays }),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getLeaveBalanceForAdmin failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.createLeaveRequest = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensurePersonalAttendanceRole(req, res)) return null;

    const fromDate = toTrimmedString(req.body?.fromDate);
    const toDate = toTrimmedString(req.body?.toDate) || fromDate;
    const leaveTypeRaw = toTrimmedString(req.body?.leaveType).toUpperCase();
    const reason = toReason(req.body?.reason);

    if (!ATTENDANCE_DATE_PATTERN.test(fromDate) || !ATTENDANCE_DATE_PATTERN.test(toDate)) {
      return res.status(400).json({ message: "fromDate and toDate must be in YYYY-MM-DD format" });
    }
    if (fromDate > toDate) {
      return res.status(400).json({ message: "fromDate cannot be after toDate" });
    }
    if (!reason) {
      return res.status(400).json({ message: "reason is required" });
    }

    const span = getDaySpanInclusive(fromDate, toDate);
    if (!span || span > MAX_LEAVE_SPAN_DAYS) {
      return res.status(400).json({
        message: `Leave span must be between 1 and ${MAX_LEAVE_SPAN_DAYS} days`,
      });
    }

    const leaveType = LEAVE_TYPES.includes(leaveTypeRaw) ? leaveTypeRaw : "CASUAL";

    const overlap = await LeaveRequest.findOne({
      companyId: req.user.companyId,
      userId: req.user._id,
      status: { $in: ["PENDING", "APPROVED"] },
      fromDate: { $lte: toDate },
      toDate: { $gte: fromDate },
    })
      .select("_id fromDate toDate status")
      .lean();
    if (overlap) {
      return res.status(409).json({
        message: "Overlapping leave request already exists",
      });
    }

    const created = await LeaveRequest.create({
      companyId: req.user.companyId,
      userId: req.user._id,
      fromDate,
      toDate,
      totalDays: span,
      leaveType,
      reason,
      status: "PENDING",
    });

    return res.status(201).json({
      message: "Leave request created",
      leaveRequest: toLeaveView(created.toObject()),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "createLeaveRequest failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getMyLeaveRequests = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensurePersonalAttendanceRole(req, res)) return null;

    const rows = await LeaveRequest.find({
      companyId: req.user.companyId,
      userId: req.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(120)
      .lean();

    return res.json({
      count: rows.length,
      leaveRequests: rows.map(toLeaveView),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getMyLeaveRequests failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getAdminLeaveRequests = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const scopedUsers = await getScopedUsersForAttendanceViewer(req.user);
    const userIds = scopedUsers.map((row) => row._id);
    const status = toTrimmedString(req.query.status).toUpperCase();
    const requestedUserId = toTrimmedString(req.query.userId);
    const query = {
      companyId: req.user.companyId,
      userId: { $in: userIds },
    };
    if (LEAVE_STATUS.includes(status)) {
      query.status = status;
    }
    if (requestedUserId) {
      const inScope = userIds.some((id) => String(id) === requestedUserId);
      if (!inScope) {
        return res.status(403).json({ message: "User is outside your attendance scope" });
      }
      query.userId = requestedUserId;
    }

    const rows = await LeaveRequest.find(query)
      .sort({ createdAt: -1 })
      .limit(300)
      .populate("userId", "_id name email role profileImageUrl")
      .populate("reviewedBy", "_id name email role profileImageUrl")
      .lean();

    return res.json({
      count: rows.length,
      leaveRequests: rows.map((row) => ({
        ...toLeaveView(row),
        user: row.userId
          ? {
            _id: row.userId._id,
            name: row.userId.name || "",
            email: row.userId.email || "",
            role: row.userId.role || "",
          }
          : null,
        reviewedByUser: row.reviewedBy
          ? {
            _id: row.reviewedBy._id,
            name: row.reviewedBy.name || "",
            email: row.reviewedBy.email || "",
            role: row.reviewedBy.role || "",
          }
          : null,
      })),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getAdminLeaveRequests failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.reviewLeaveRequest = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const requestId = toTrimmedString(req.params?.requestId);
    const nextStatus = toTrimmedString(req.body?.status).toUpperCase();
    if (!REVIEWABLE_LEAVE_STATUS.has(nextStatus)) {
      return res.status(400).json({ message: "status must be APPROVED or REJECTED" });
    }

    const leaveRequest = await LeaveRequest.findOne({
      _id: requestId,
      companyId: req.user.companyId,
    });
    if (!leaveRequest) {
      return res.status(404).json({ message: "Leave request not found" });
    }
    if (leaveRequest.status !== "PENDING") {
      return res.status(400).json({ message: "Only pending requests can be reviewed" });
    }

    const inScope = await ensureUserInScope({
      actor: req.user,
      targetUserId: leaveRequest.userId,
    });
    if (!inScope) {
      return res.status(403).json({
        message: "You cannot review leave requests outside your hierarchy",
      });
    }

    leaveRequest.status = nextStatus;
    leaveRequest.reviewedBy = req.user._id;
    leaveRequest.reviewedAt = new Date();
    leaveRequest.reviewNote = toReason(req.body?.reviewNote);
    await leaveRequest.save();

    return res.json({
      message: `Leave request ${nextStatus.toLowerCase()}`,
      leaveRequest: toLeaveView(leaveRequest.toObject()),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "reviewLeaveRequest failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.createRegularizationRequest = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }

    const attendanceDate = toTrimmedString(req.body?.attendanceDate);
    const requestedCheckInAt = toSafeDate(req.body?.requestedCheckInAt);
    const requestedCheckOutAt = toSafeDate(req.body?.requestedCheckOutAt);
    const requestedTotalBreakMinutes = clampInteger(
      toPositiveInteger(req.body?.requestedTotalBreakMinutes, 0),
      0,
      1000,
    );
    const reason = toReason(req.body?.reason);

    if (!ATTENDANCE_DATE_PATTERN.test(attendanceDate)) {
      return res.status(400).json({ message: "attendanceDate must be in YYYY-MM-DD format" });
    }
    if (!reason) {
      return res.status(400).json({ message: "reason is required" });
    }
    if (!requestedCheckInAt && !requestedCheckOutAt) {
      return res.status(400).json({ message: "requestedCheckInAt or requestedCheckOutAt is required" });
    }
    if (requestedCheckInAt && requestedCheckOutAt && requestedCheckOutAt <= requestedCheckInAt) {
      return res.status(400).json({ message: "requestedCheckOutAt must be greater than requestedCheckInAt" });
    }

    const pendingRow = await AttendanceRegularization.findOne({
      companyId: req.user.companyId,
      userId: req.user._id,
      attendanceDate,
      status: "PENDING",
    })
      .select("_id")
      .lean();
    if (pendingRow) {
      return res.status(409).json({
        message: "Pending regularization request already exists for this date",
      });
    }

    const created = await AttendanceRegularization.create({
      companyId: req.user.companyId,
      userId: req.user._id,
      attendanceDate,
      requestedCheckInAt,
      requestedCheckOutAt,
      requestedTotalBreakMinutes,
      reason,
      status: "PENDING",
    });

    return res.status(201).json({
      message: "Regularization request submitted",
      regularization: toRegularizationView(created.toObject()),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "createRegularizationRequest failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getMyRegularizations = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }

    const rows = await AttendanceRegularization.find({
      companyId: req.user.companyId,
      userId: req.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(120)
      .lean();

    return res.json({
      count: rows.length,
      regularizations: rows.map(toRegularizationView),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getMyRegularizations failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getAdminRegularizations = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const scopedUsers = await getScopedUsersForAttendanceViewer(req.user);
    const userIds = scopedUsers.map((row) => row._id);
    const status = toTrimmedString(req.query.status).toUpperCase();
    const query = {
      companyId: req.user.companyId,
      userId: { $in: userIds },
    };
    if (REGULARIZATION_STATUS.includes(status)) {
      query.status = status;
    }

    const rows = await AttendanceRegularization.find(query)
      .sort({ createdAt: -1 })
      .limit(300)
      .populate("userId", "_id name email role profileImageUrl")
      .populate("reviewedBy", "_id name email role profileImageUrl")
      .populate("resolvedAttendanceId", "_id attendanceDate status checkInAt checkOutAt workedMinutes")
      .lean();

    return res.json({
      count: rows.length,
      regularizations: rows.map((row) => ({
        ...toRegularizationView(row),
        user: row.userId
          ? {
            _id: row.userId._id,
            name: row.userId.name || "",
            email: row.userId.email || "",
            role: row.userId.role || "",
          }
          : null,
        reviewedByUser: row.reviewedBy
          ? {
            _id: row.reviewedBy._id,
            name: row.reviewedBy.name || "",
            email: row.reviewedBy.email || "",
            role: row.reviewedBy.role || "",
          }
          : null,
      })),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getAdminRegularizations failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.reviewRegularization = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const regularizationId = toTrimmedString(req.params?.regularizationId);
    const nextStatus = toTrimmedString(req.body?.status).toUpperCase();
    if (!REVIEWABLE_REGULARIZATION_STATUS.has(nextStatus)) {
      return res.status(400).json({ message: "status must be APPROVED or REJECTED" });
    }

    const regularization = await AttendanceRegularization.findOne({
      _id: regularizationId,
      companyId: req.user.companyId,
    });
    if (!regularization) {
      return res.status(404).json({ message: "Regularization request not found" });
    }
    if (regularization.status !== "PENDING") {
      return res.status(400).json({ message: "Only pending requests can be reviewed" });
    }

    const inScope = await ensureUserInScope({
      actor: req.user,
      targetUserId: regularization.userId,
    });
    if (!inScope) {
      return res.status(403).json({
        message: "You cannot review regularization requests outside your hierarchy",
      });
    }

    if (nextStatus === "APPROVED") {
      const policy = await resolvePolicyForCompany(req.user.companyId);
      let attendance = await Attendance.findOne({
        companyId: req.user.companyId,
        userId: regularization.userId,
        attendanceDate: regularization.attendanceDate,
      });
      if (!attendance) {
        attendance = new Attendance({
          companyId: req.user.companyId,
          userId: regularization.userId,
          attendanceDate: regularization.attendanceDate,
        });
      }

      if (regularization.requestedCheckInAt) {
        attendance.checkInAt = regularization.requestedCheckInAt;
      }
      if (regularization.requestedCheckOutAt) {
        attendance.checkOutAt = regularization.requestedCheckOutAt;
      }
      if (attendance.checkInAt && attendance.checkOutAt && attendance.checkOutAt <= attendance.checkInAt) {
        return res.status(400).json({
          message: "Regularization creates invalid check-in/check-out duration",
        });
      }

      attendance.breakSessions = [];
      applyWorkingSnapshot(attendance, {
        referenceTime: attendance.checkOutAt || new Date(),
        explicitBreakMinutes: regularization.requestedTotalBreakMinutes,
      });
      attendance.source = ATTENDANCE_SOURCE.MANUAL;
      attendance.status = attendance.checkInAt && attendance.checkOutAt
        ? resolveAttendanceStatus({
          attendanceDate: attendance.attendanceDate,
          checkInAt: attendance.checkInAt,
          workedMinutes: attendance.workedMinutes,
          policy,
        })
        : ATTENDANCE_STATUS.PENDING;
      attendance.checkOutNote = "Regularized by reviewer";
      await attendance.save();
      regularization.resolvedAttendanceId = attendance._id;
    }

    regularization.status = nextStatus;
    regularization.reviewedBy = req.user._id;
    regularization.reviewedAt = new Date();
    regularization.reviewNote = toReason(req.body?.reviewNote);
    await regularization.save();

    return res.json({
      message: `Regularization request ${nextStatus.toLowerCase()}`,
      regularization: toRegularizationView(regularization.toObject()),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "reviewRegularization failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getMyAttendance = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const range = resolveRangeFromQuery(req.query);
    if (range.error) {
      return res.status(400).json({ message: range.error });
    }

    const pagination = parsePagination(req.query, {
      defaultLimit: Number.parseInt(process.env.ATTENDANCE_PAGE_LIMIT, 10) || 31,
      maxLimit: Number.parseInt(process.env.ATTENDANCE_PAGE_MAX_LIMIT, 10) || 120,
    });

    const query = {
      companyId: req.user.companyId,
      userId: req.user._id,
      attendanceDate: { $gte: range.from, $lte: range.to },
    };

    await autoCheckoutDueAttendanceRows({
      companyId: req.user.companyId,
      userIds: [req.user._id],
      fromDate: range.from,
      toDate: range.to,
      policy,
    });

    // Every row in the range: the summary must count all of them, not one page.
    const rowsQuery = Attendance.find(query)
      .sort({ attendanceDate: -1, checkInAt: -1, createdAt: -1 });

    const [rows, todayAttendance, joinedUser, leaveMap] = await Promise.all([
      rowsQuery.lean(),
      Attendance.findOne({
        companyId: req.user.companyId,
        userId: req.user._id,
        attendanceDate: toDateKeyInTimezone(new Date(), policy.timezone),
      }).lean(),
      User.findById(req.user._id).select("joiningDate createdAt weeklyOffSchedule").lean(),
      getApprovedLeavesMap({
        companyId: req.user.companyId,
        userIds: [req.user._id],
        fromDate: range.from,
        toDate: range.to,
      }),
    ]);

    const attendanceMap = new Map(
      rows.map((row) => [String(row.attendanceDate), toAttendanceView(row, policy)]),
    );
    const userLeaveMap = leaveMap.get(String(req.user._id)) || new Map();
    userLeaveMap.forEach((leaveRow, dateKey) => {
      if (attendanceMap.has(dateKey)) return;
      attendanceMap.set(dateKey, {
        _id: `leave:${dateKey}`,
        attendanceDate: dateKey,
        checkInAt: null,
        checkOutAt: null,
        workedMinutes: 0,
        workedHours: 0,
        totalBreakMinutes: 0,
        totalBreakHours: 0,
        breakSessions: [],
        activeBreakStartedAt: null,
        isOnBreak: false,
        status: ATTENDANCE_STATUS.LEAVE,
        source: leaveRow.leaveType || "LEAVE",
        checkInNote: "",
        checkOutNote: leaveRow.reason || "",
        createdAt: leaveRow.createdAt || null,
        updatedAt: leaveRow.updatedAt || null,
      });
    });

    const { attendance: allAttendance, summary } = buildAttendanceSummary({
      attendanceMap,
      range,
      policy,
      joinedOn: joinedUser?.joiningDate || joinedUser?.createdAt || null,
      weeklyOffSchedule: joinedUser?.weeklyOffSchedule || null,
    });
    const totalCount = allAttendance.length;
    const attendance = pagination.enabled
      ? allAttendance.slice(pagination.skip, pagination.skip + pagination.limit)
      : allAttendance;

    const payload = {
      timezone: policy.timezone,
      from: range.from,
      to: range.to,
      today: todayAttendance ? toAttendanceView(todayAttendance, policy) : null,
      policy: toPersonalPolicyView(policy, req.user._id),
      summary,
      attendance,
    };

    if (pagination.enabled) {
      payload.pagination = buildPaginationMeta({
        page: pagination.page,
        limit: pagination.limit,
        totalCount,
      });
    } else {
      payload.count = attendance.length;
    }

    return res.json(payload);
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getMyAttendance failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getUserAttendanceForAdmin = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const targetUserId = toTrimmedString(req.params?.userId);
    if (!targetUserId) {
      return res.status(400).json({ message: "userId is required" });
    }

    const inScope = await ensureUserInScope({
      actor: req.user,
      targetUserId,
    });
    if (!inScope) {
      return res.status(403).json({ message: "User is outside your attendance scope" });
    }

    const targetUser = await User.findOne({
      _id: targetUserId,
      companyId: req.user.companyId,
    })
      .select("_id name email role joiningDate createdAt profileImageUrl weeklyOffSchedule")
      .lean();
    if (!targetUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const range = resolveRangeFromQuery(req.query);
    if (range.error) {
      return res.status(400).json({ message: range.error });
    }

    const query = {
      companyId: req.user.companyId,
      userId: targetUser._id,
      attendanceDate: { $gte: range.from, $lte: range.to },
    };

    await autoCheckoutDueAttendanceRows({
      companyId: req.user.companyId,
      userIds: [targetUser._id],
      fromDate: range.from,
      toDate: range.to,
      policy,
    });

    const [rows, leaveMap] = await Promise.all([
      Attendance.find(query)
        .sort({ attendanceDate: -1, checkInAt: -1, createdAt: -1 })
        .lean(),
      getApprovedLeavesMap({
        companyId: req.user.companyId,
        userIds: [targetUser._id],
        fromDate: range.from,
        toDate: range.to,
      }),
    ]);

    const attendanceMap = new Map(
      rows.map((row) => [String(row.attendanceDate), toAttendanceView(row, policy)]),
    );
    const userLeaveMap = leaveMap.get(String(targetUser._id)) || new Map();
    userLeaveMap.forEach((leaveRow, dateKey) => {
      if (attendanceMap.has(dateKey)) return;
      attendanceMap.set(dateKey, {
        _id: `leave:${targetUser._id}:${dateKey}`,
        attendanceDate: dateKey,
        checkInAt: null,
        checkOutAt: null,
        workedMinutes: 0,
        workedHours: 0,
        totalBreakMinutes: 0,
        totalBreakHours: 0,
        breakSessions: [],
        activeBreakStartedAt: null,
        isOnBreak: false,
        isLateCheckIn: false,
        status: ATTENDANCE_STATUS.LEAVE,
        source: leaveRow.leaveType || "LEAVE",
        checkInNote: "",
        checkOutNote: leaveRow.reason || "",
        createdAt: leaveRow.createdAt || null,
        updatedAt: leaveRow.updatedAt || null,
      });
    });

    const { attendance, summary } = buildAttendanceSummary({
      attendanceMap,
      range,
      policy,
      joinedOn: targetUser.joiningDate || targetUser.createdAt || null,
      idPrefix: `absent:${targetUser._id}`,
      weeklyOffSchedule: targetUser.weeklyOffSchedule || null,
    });

    return res.json({
      timezone: policy.timezone,
      from: range.from,
      to: range.to,
      user: toUserView(targetUser),
      policy,
      summary,
      attendance,
      count: attendance.length,
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getUserAttendanceForAdmin failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.correctUserBreak = async (req, res) => {
  try {
    if (!req.user?.companyId) return res.status(403).json({ message: "Company context is required" });
    if (!ensureManageAttendanceRole(req, res)) return;
    const targetUserId = toTrimmedString(req.params?.userId);
    const attendanceDate = toTrimmedString(req.params?.date);
    if (!/^[a-f\d]{24}$/i.test(targetUserId) || !ATTENDANCE_DATE_PATTERN.test(attendanceDate)) {
      return res.status(400).json({ message: "Valid user and attendance date are required" });
    }
    if (!await ensureUserInScope({ actor: req.user, targetUserId })) {
      return res.status(403).json({ message: "User is outside your attendance scope" });
    }
    const target = await User.findOne({ _id: targetUserId, companyId: req.user.companyId, isActive: true }).select("_id role").lean();
    if (!target || target.role === USER_ROLES.ADMIN) return res.status(403).json({ message: "Select an active employee in your company" });
    const attendance = await Attendance.findOne({ companyId: req.user.companyId, userId: targetUserId, attendanceDate });
    if (!attendance?.checkInAt) return res.status(400).json({ message: "Employee must have a check-in before a break can be corrected" });
    if (!req.body?.expectedUpdatedAt || new Date(req.body.expectedUpdatedAt).getTime() !== new Date(attendance.updatedAt).getTime()) {
      return res.status(409).json({ message: "Attendance has changed. Refresh the attendance list and reopen the break form." });
    }
    const reason = toTrimmedString(req.body?.reason);
    if (!reason || reason.length > 240) return res.status(400).json({ message: "Enter a correction reason (1–240 characters)" });
    const now = new Date();
    const startAt = toSafeDate(req.body?.startAt);
    const endAt = req.body?.endAt ? toSafeDate(req.body.endAt) : null;
    if (!startAt || (req.body?.endAt && !endAt)) return res.status(400).json({ message: "Enter valid break times" });
    const sessions = normalizeBreakSessions(attendance.breakSessions).sessions;
    const index = req.body?.sessionIndex == null ? sessions.length : req.body.sessionIndex;
    if (!Number.isInteger(index) || index < 0 || index > sessions.length) return res.status(400).json({ message: "Invalid break session" });
    const before = sessions[index] || null;
    const after = {
      ...before, startAt, endAt, durationMinutes: endAt ? toMinutesBetween(startAt, endAt) : 0,
      correctedBy: req.user._id, correctedByName: req.user.name || "", correctedByRole: req.user.role,
      correctedAt: now, correctionReason: reason,
    };
    sessions[index] = after;
    validateBreakTimeline({ sessions, checkInAt: attendance.checkInAt, checkOutAt: attendance.checkOutAt, now });
    attendance.breakSessions = sessions;
    applyWorkingSnapshot(attendance, { referenceTime: now });
    const policy = await resolvePolicyForCompany(req.user.companyId);
    const status = attendance.checkOutAt && attendance.source !== ATTENDANCE_SOURCE.MANUAL
      ? resolveAttendanceStatus({ attendanceDate, checkInAt: attendance.checkInAt, workedMinutes: attendance.workedMinutes, policy })
      : attendance.status;
    const updated = await Attendance.findOneAndUpdate(
      { _id: attendance._id, companyId: req.user.companyId, updatedAt: attendance.updatedAt },
      {
        $set: { breakSessions: attendance.breakSessions, totalBreakMinutes: attendance.totalBreakMinutes, workedMinutes: attendance.workedMinutes, status },
        $push: { breakAudit: { actorId: req.user._id, actorName: req.user.name || "", actorRole: req.user.role, changedAt: now, reason, sessionIndex: index, before, after } },
        $inc: { __v: 1 },
      },
      { returnDocument: "after", runValidators: true },
    );
    if (!updated) return res.status(409).json({ message: "Attendance changed while saving. Refresh and try again." });
    return res.json({ message: before ? "Break corrected" : "Break added", attendance: toAttendanceView(updated.toObject(), policy) });
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ message: error.message });
    req.log?.error(error);
    return res.status(500).json({ message: "Failed to correct break" });
  }
};

/*
 * Start or end a break for somebody else, right now.
 *
 * The correction form exists for fixing a break that has already happened, and
 * asking for start and end times is right there. It is the wrong tool for the
 * common case: an employee is on a break this minute and did not record it, and
 * the manager watching the team list wants one click, not a timestamp they have
 * to read off a clock.
 *
 * It writes the same attendance document the employee's own page reads, and
 * leaves the same breakAudit trail as a manual correction, so the break shows up
 * for them and the record still says who added it.
 */
exports.manageUserBreak = async (req, res) => {
  try {
    if (!req.user?.companyId) return res.status(403).json({ message: "Company context is required" });
    if (!ensureManageAttendanceRole(req, res)) return null;

    const targetUserId = toTrimmedString(req.params?.userId);
    if (!/^[a-f\d]{24}$/i.test(targetUserId)) return res.status(400).json({ message: "Valid user is required" });
    if (!await ensureUserInScope({ actor: req.user, targetUserId })) {
      return res.status(403).json({ message: "User is outside your attendance scope" });
    }
    const target = await User.findOne({ _id: targetUserId, companyId: req.user.companyId, isActive: true }).select("_id name role profileImageUrl").lean();
    if (!target || target.role === USER_ROLES.ADMIN) return res.status(403).json({ message: "Select an active employee in your company" });

    const action = String(req.body?.action || "").toUpperCase();
    if (!["START", "END"].includes(action)) return res.status(400).json({ message: "Action must be START or END" });

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const now = new Date();
    const attendanceDate = toDateKeyInTimezone(now, policy.timezone);
    const attendance = await Attendance.findOne({ companyId: req.user.companyId, userId: targetUserId, attendanceDate });

    if (!attendance?.checkInAt) return res.status(400).json({ message: `${target.name} has not checked in today` });
    if (attendance.checkOutAt) return res.status(400).json({ message: `${target.name} has already checked out today` });

    const normalized = normalizeBreakSessions(attendance.breakSessions, { includeOpenTill: now });
    const sessions = normalized.sessions;
    const reason = toTrimmedString(req.body?.reason).slice(0, 240)
      || `${action === "START" ? "Break started" : "Break ended"} by ${req.user.name || "a manager"} from the team attendance view`;

    let sessionIndex;
    let before = null;
    let after;

    if (action === "START") {
      if (normalized.activeBreakStartedAt) {
        return res.status(409).json({ message: `${target.name} is already on a break`, attendance: toAttendanceView(attendance, policy) });
      }
      const breakType = String(req.body?.breakType || "UTILITY").toUpperCase();
      const breakDurations = { LUNCH: 30, TEA: 15, COFFEE: 15, UTILITY: null };
      if (!Object.hasOwn(breakDurations, breakType)) return res.status(400).json({ message: "Select Lunch, Tea, Coffee or Utility break" });
      after = {
        startAt: now, endAt: null, durationMinutes: 0,
        breakType, expectedMinutes: breakDurations[breakType],
        startNote: reason, endNote: "",
        correctedBy: req.user._id, correctedByName: req.user.name || "", correctedByRole: req.user.role,
        correctedAt: now, correctionReason: reason,
      };
      sessionIndex = sessions.length;
      sessions.push(after);
    } else {
      sessionIndex = sessions.findIndex((session) => !session.endAt);
      if (sessionIndex === -1) {
        return res.status(409).json({ message: `${target.name} is not on a break`, attendance: toAttendanceView(attendance, policy) });
      }
      before = { ...sessions[sessionIndex] };
      after = {
        ...before, endAt: now, durationMinutes: toMinutesBetween(before.startAt, now), endNote: reason,
        correctedBy: req.user._id, correctedByName: req.user.name || "", correctedByRole: req.user.role,
        correctedAt: now, correctionReason: reason,
      };
      sessions[sessionIndex] = after;
    }

    validateBreakTimeline({ sessions, checkInAt: attendance.checkInAt, checkOutAt: attendance.checkOutAt, now });
    attendance.breakSessions = sessions;
    applyWorkingSnapshot(attendance, { referenceTime: now });

    const updated = await Attendance.findOneAndUpdate(
      { _id: attendance._id, companyId: req.user.companyId, updatedAt: attendance.updatedAt },
      {
        $set: { breakSessions: attendance.breakSessions, totalBreakMinutes: attendance.totalBreakMinutes, workedMinutes: attendance.workedMinutes },
        $push: { breakAudit: { actorId: req.user._id, actorName: req.user.name || "", actorRole: req.user.role, changedAt: now, reason, sessionIndex, before, after } },
        $inc: { __v: 1 },
      },
      { returnDocument: "after", runValidators: true },
    );
    if (!updated) return res.status(409).json({ message: "Attendance changed while saving. Refresh and try again." });

    return res.json({
      message: action === "START" ? `Break started for ${target.name}` : `Break ended for ${target.name}`,
      attendance: toAttendanceView(updated.toObject(), policy),
    });
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ message: error.message });
    req.log?.error(error);
    return res.status(500).json({ message: "Failed to update the break" });
  }
};

/*
 * What an admin or manager may set on somebody's day by hand, from the daily
 * board or from the person's attendance calendar (any date, so a day can be
 * corrected after the fact).
 *
 * LEAVE marks the day off without the employee having to file a request for
 * it. It does not draw on their leave balance - that is counted from approved
 * leave requests only.
 *
 * WEEK_OFF (WO) is a weekly off on a day that is not the company's: somebody
 * who works Sunday and is off on Tuesday. Like the company's own weekly off it
 * is not a working day - never absent, never deducted from pay.
 *
 * HOLIDAY marks a holiday for this person on this day (a festival they get off,
 * a local holiday). Treated like a company holiday: a paid day off, not a
 * working day, never absent.
 */
const MANUAL_ATTENDANCE_STATUSES = Object.freeze([
  ATTENDANCE_STATUS.PRESENT,
  ATTENDANCE_STATUS.HALF_DAY,
  ATTENDANCE_STATUS.ABSENT,
  ATTENDANCE_STATUS.LEAVE,
  ATTENDANCE_STATUS.WEEK_OFF,
  ATTENDANCE_STATUS.HOLIDAY,
]);

// Not a day worked: any check-in, check-out or breaks on the row go with it.
const NOT_WORKED_MANUAL_STATUSES = new Set([
  ATTENDANCE_STATUS.ABSENT,
  ATTENDANCE_STATUS.LEAVE,
  ATTENDANCE_STATUS.WEEK_OFF,
  ATTENDANCE_STATUS.HOLIDAY,
]);

const MANUAL_STATUS_DEFAULT_NOTES = Object.freeze({
  [ATTENDANCE_STATUS.PRESENT]: "Marked present manually",
  [ATTENDANCE_STATUS.HALF_DAY]: "Marked half day manually",
  [ATTENDANCE_STATUS.ABSENT]: "Marked absent manually",
  [ATTENDANCE_STATUS.LEAVE]: "Marked on leave manually",
  [ATTENDANCE_STATUS.WEEK_OFF]: "Marked week off manually",
  [ATTENDANCE_STATUS.HOLIDAY]: "Marked holiday manually",
});

const applyManualAttendanceStatus = (attendance, {
  status,
  note = "",
  policy,
  actorId,
  now = new Date(),
}) => {
  const notWorked = NOT_WORKED_MANUAL_STATUSES.has(status);

  attendance.status = status;
  attendance.source = ATTENDANCE_SOURCE.MANUAL;
  attendance.totalBreakMinutes = notWorked ? 0 : Number(attendance.totalBreakMinutes || 0);
  attendance.breakSessions = notWorked
    ? []
    : normalizeBreakSessions(attendance.breakSessions).sessions;
  attendance.workedMinutes = status === ATTENDANCE_STATUS.PRESENT
    ? Number(policy?.fullDayMinutes || DEFAULT_POLICY.fullDayMinutes)
    : status === ATTENDANCE_STATUS.HALF_DAY
      ? Number(policy?.halfDayMinutes || DEFAULT_POLICY.halfDayMinutes)
      : 0;

  attendance.checkInNote = note || MANUAL_STATUS_DEFAULT_NOTES[status];
  if (notWorked) {
    attendance.checkInAt = null;
    attendance.checkOutAt = null;
    attendance.checkOutNote = "";
  }

  attendance.metadata = {
    ...(attendance.metadata || {}),
    manualStatusBy: actorId,
    manualStatusAt: now,
    manualStatusNote: note,
  };

  return attendance;
};

exports.updateUserAttendanceStatus = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const targetUserId = toTrimmedString(req.params?.userId);
    const attendanceDate = toTrimmedString(req.params?.date);
    const nextStatus = toTrimmedString(req.body?.status).toUpperCase();
    const note = toTrimmedString(req.body?.note).slice(0, 240);

    if (!targetUserId) {
      return res.status(400).json({ message: "userId is required" });
    }
    if (!ATTENDANCE_DATE_PATTERN.test(attendanceDate)) {
      return res.status(400).json({ message: "date must be in YYYY-MM-DD format" });
    }
    if (!MANUAL_ATTENDANCE_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ message: "status must be PRESENT, HALF_DAY, ABSENT, LEAVE, WEEK_OFF or HOLIDAY" });
    }

    const canAccessTarget = await ensureUserInScope({
      actor: req.user,
      targetUserId,
    });
    if (!canAccessTarget) {
      return res.status(403).json({ message: "User is outside your attendance scope" });
    }

    const targetUser = await User.findOne({
      _id: targetUserId,
      companyId: req.user.companyId,
      isActive: true,
    })
      .select("_id name email role profileImageUrl")
      .lean();
    if (!targetUser) {
      return res.status(404).json({ message: "User not found" });
    }
    if (targetUser.role === USER_ROLES.ADMIN) {
      return res.status(403).json({ message: "Admin attendance cannot be marked manually" });
    }

    const policy = await resolvePolicyForCompany(req.user.companyId);
    let attendance = await Attendance.findOne({
      companyId: req.user.companyId,
      userId: targetUser._id,
      attendanceDate,
    });

    if (!attendance) {
      attendance = new Attendance({
        companyId: req.user.companyId,
        userId: targetUser._id,
        attendanceDate,
      });
    }

    applyManualAttendanceStatus(attendance, {
      status: nextStatus,
      note,
      policy,
      actorId: req.user._id,
    });

    await attendance.save();

    return res.json({
      message: "Attendance status updated",
      user: toUserView(targetUser),
      attendance: toAttendanceView(attendance.toObject(), policy),
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "updateUserAttendanceStatus failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getDailyAttendanceForAdmin = async (req, res) => {
  try {
    if (!req.user?.companyId) {
      return res.status(403).json({ message: "Company context is required" });
    }
    if (!ensureManageAttendanceRole(req, res)) return null;

    const policy = await resolvePolicyForCompany(req.user.companyId);
    const requestedDate = toTrimmedString(req.query.date) || toDateKeyInTimezone(new Date(), policy.timezone);
    if (!ATTENDANCE_DATE_PATTERN.test(requestedDate)) {
      return res.status(400).json({ message: "date must be in YYYY-MM-DD format" });
    }

    const scopedUsers = await getScopedUsersForAttendanceViewer(req.user);
    if (!scopedUsers.length) {
      return res.json({
        timezone: policy.timezone,
        date: requestedDate,
        summary: {
          totalUsers: 0,
          checkedIn: 0,
          checkedOut: 0,
          activeLogins: 0,
          onBreak: 0,
          leave: 0,
          absent: 0,
        },
        attendance: [],
      });
    }

    const userIds = scopedUsers.map((user) => user._id);
    await autoCheckoutDueAttendanceRows({
      companyId: req.user.companyId,
      userIds,
      attendanceDate: requestedDate,
      policy,
    });

    const [attendanceRows, leaveMap] = await Promise.all([
      Attendance.find({
        companyId: req.user.companyId,
        attendanceDate: requestedDate,
        userId: { $in: userIds },
      })
        .select(
          "_id userId attendanceDate checkInAt checkOutAt checkInLocation checkOutLocation workedMinutes totalBreakMinutes breakSessions breakAudit status source checkInNote checkOutNote createdAt updatedAt",
        )
        .lean(),
      getApprovedLeavesMap({
        companyId: req.user.companyId,
        userIds,
        fromDate: requestedDate,
        toDate: requestedDate,
      }),
    ]);

    const attendanceByUserId = new Map(
      attendanceRows.map((row) => [String(row.userId), toAttendanceView(row, policy)]),
    );

    const statusFilter = toTrimmedString(req.query.status).toUpperCase();
    const validStatusFilter = statusFilter && [
      ATTENDANCE_STATUS.PRESENT,
      ATTENDANCE_STATUS.HALF_DAY,
      ATTENDANCE_STATUS.PENDING,
      ATTENDANCE_STATUS.ABSENT,
      ATTENDANCE_STATUS.LEAVE,
      ATTENDANCE_STATUS.WEEK_OFF,
      ATTENDANCE_STATUS.HOLIDAY,
      LIVE_ATTENDANCE_STATUS.WORKING,
      LIVE_ATTENDANCE_STATUS.BREAK,
      "ON_BREAK",
    ].includes(statusFilter)
      ? statusFilter
      : "";

    const rows = scopedUsers
      .map((user) => {
        const userId = String(user._id);
        const mappedAttendance = attendanceByUserId.get(userId);
        if (mappedAttendance) {
          return {
            user: toUserView(user),
            attendance: mappedAttendance,
          };
        }

        const leaveRow = leaveMap.get(userId)?.get(requestedDate) || null;
        if (leaveRow) {
          return {
            user: toUserView(user),
            attendance: {
              _id: `leave:${userId}:${requestedDate}`,
              attendanceDate: requestedDate,
              checkInAt: null,
              checkOutAt: null,
              workedMinutes: 0,
              workedHours: 0,
              totalBreakMinutes: 0,
              totalBreakHours: 0,
              breakSessions: [],
              activeBreakStartedAt: null,
              isOnBreak: false,
              status: ATTENDANCE_STATUS.LEAVE,
              source: leaveRow.leaveType || "LEAVE",
              checkInNote: "",
              checkOutNote: leaveRow.reason || "",
              createdAt: leaveRow.createdAt || null,
              updatedAt: leaveRow.updatedAt || null,
            },
          };
        }

        return {
          user: toUserView(user),
          attendance: {
            _id: null,
            attendanceDate: requestedDate,
            checkInAt: null,
            checkOutAt: null,
            workedMinutes: 0,
            workedHours: 0,
            totalBreakMinutes: 0,
            totalBreakHours: 0,
            breakSessions: [],
            activeBreakStartedAt: null,
            isOnBreak: false,
            status: ATTENDANCE_STATUS.ABSENT,
            source: "",
            checkInNote: "",
            checkOutNote: "",
            createdAt: null,
            updatedAt: null,
          },
        };
      })
      .filter((row) => {
        if (!validStatusFilter) return true;
        if (
          validStatusFilter === "ON_BREAK"
          || validStatusFilter === LIVE_ATTENDANCE_STATUS.BREAK
        ) {
          return Boolean(row.attendance.isOnBreak);
        }
        return row.attendance.status === validStatusFilter;
      })
      .sort((left, right) =>
        String(left.user.name || "").localeCompare(String(right.user.name || "")));

    const checkedIn = rows.filter((row) => Boolean(row.attendance.checkInAt)).length;
    const checkedOut = rows.filter((row) => Boolean(row.attendance.checkOutAt)).length;
    const activeLogins = rows.filter((row) =>
      Boolean(row.attendance.checkInAt) && !row.attendance.checkOutAt).length;
    const onBreak = rows.filter((row) => Boolean(row.attendance.isOnBreak)).length;
    const leave = rows.filter((row) => row.attendance.status === ATTENDANCE_STATUS.LEAVE).length;
    const weekOff = rows.filter((row) => row.attendance.status === ATTENDANCE_STATUS.WEEK_OFF).length;
    const holiday = rows.filter((row) => row.attendance.status === ATTENDANCE_STATUS.HOLIDAY).length;
    const absent = rows.filter((row) => row.attendance.status === ATTENDANCE_STATUS.ABSENT).length;

    return res.json({
      timezone: policy.timezone,
      date: requestedDate,
      policy,
      summary: {
        totalUsers: rows.length,
        checkedIn,
        checkedOut,
        activeLogins,
        onBreak,
        leave,
        weekOff,
        holiday,
        absent,
      },
      attendance: rows,
    });
  } catch (error) {
    logger.error({
      requestId: req.requestId || null,
      error: error.message,
      message: "getDailyAttendanceForAdmin failed",
    });
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getViolations = async (req, res) => {
 try {
  if (!req.user.companyId) return res.status(403).json({ message: "Company context required" });
  const policy = await resolvePolicyForCompany(req.user.companyId);
  const month = String(req.query.month || toDateKeyInTimezone(new Date(), policy.timezone).slice(0, 7));
  if (!MONTH_KEY_PATTERN.test(month) || month > toDateKeyInTimezone(new Date(), policy.timezone).slice(0, 7)) return res.status(400).json({ message: "Select a current or past month" });
  const users = canManageAttendance(req.user.role) ? await getScopedUsersForAttendanceViewer(req.user) : [req.user];
  res.json(await require("../services/attendanceViolation.service").reconcileMonth({ companyId: req.user.companyId, userIds: users.map(user => user._id), month, policy }));
 } catch (error) { req.log?.error(error); res.status(500).json({ message: "Failed to load attendance violations" }); }
};
exports.reviewViolation = async (req, res) => {
 try {
  if (!ensureManageAttendanceRole(req, res)) return;
  const { action, note } = req.body;
  if (!["WARNING_ISSUED", "MANAGEMENT_REVIEW", "EXCUSED"].includes(action) || !String(note || "").trim()) return res.status(400).json({ message: "Select an action and enter the management note" });
  if (!/^[a-f0-9]{24}$/i.test(req.params.violationId)) return res.status(400).json({ message: "Invalid violation" });
  const users = await getScopedUsersForAttendanceViewer(req.user);
  const Model = require("../models/AttendanceViolation");
  const row = await Model.findOne({ _id: req.params.violationId, companyId: req.user.companyId, userId: { $in: users.map(user => user._id) } });
  if (!row) return res.status(404).json({ message: "Violation not found" });
  if (action === "WARNING_ISSUED" && row.level === "RECORDED") return res.status(400).json({ message: "The policy does not call for a warning at this occurrence" });
  if (action === "EXCUSED") { row.excused = true; row.active = false; }
  row.history.push({ action, note: String(note).trim().slice(0, 1000), actor: req.user._id, at: new Date() });
  await row.save(); res.json(row);
 } catch (error) { req.log?.error(error); res.status(error.name === "VersionError" ? 409 : 500).json({ message: "Unable to save review; refresh and try again" }); }
};

/*
 * Every person's attendance days for a date range, built exactly the way their
 * attendance calendar builds them: real records first, approved leave filling
 * the days with no record, and a working day with neither counted absent.
 *
 * For callers outside this controller - the salary module - that need the same
 * days the calendar shows, for several people at once, without a query each.
 * `users` must carry joiningDate and createdAt for the absent-day cut-off.
 */
const loadAttendanceDaysForUsers = async ({ companyId, users = [], range, policy }) => {
  const result = new Map();
  if (!companyId || !users.length || !range?.from || !range?.to) return result;

  const userIds = users.map((user) => user._id);
  await autoCheckoutDueAttendanceRows({
    companyId,
    userIds,
    fromDate: range.from,
    toDate: range.to,
    policy,
  });

  const [rows, leaveMap, schedules] = await Promise.all([
    Attendance.find({
      companyId,
      userId: { $in: userIds },
      attendanceDate: { $gte: range.from, $lte: range.to },
    }).lean(),
    getApprovedLeavesMap({ companyId, userIds, fromDate: range.from, toDate: range.to }),
    User.find({ _id: { $in: userIds }, companyId }).select("_id weeklyOffSchedule").lean(),
  ]);
  const scheduleByUser = new Map((schedules || []).map((u) => [String(u._id), u.weeklyOffSchedule || []]));

  const rowsByUser = new Map();
  rows.forEach((row) => {
    const key = String(row.userId);
    if (!rowsByUser.has(key)) rowsByUser.set(key, []);
    rowsByUser.get(key).push(row);
  });

  users.forEach((user) => {
    const key = String(user._id);
    const attendanceMap = new Map(
      (rowsByUser.get(key) || []).map((row) => [String(row.attendanceDate), toAttendanceView(row, policy)]),
    );
    (leaveMap.get(key) || new Map()).forEach((leaveRow, dateKey) => {
      if (attendanceMap.has(dateKey)) return;
      attendanceMap.set(dateKey, {
        _id: `leave:${key}:${dateKey}`,
        attendanceDate: dateKey,
        checkInAt: null,
        checkOutAt: null,
        workedMinutes: 0,
        totalBreakMinutes: 0,
        isLateCheckIn: false,
        status: ATTENDANCE_STATUS.LEAVE,
        source: leaveRow.leaveType || "LEAVE",
      });
    });
    result.set(key, buildAttendanceSummary({
      attendanceMap,
      range,
      policy,
      joinedOn: user.joiningDate || user.createdAt || null,
      idPrefix: `absent:${key}`,
      weeklyOffSchedule: scheduleByUser.get(key) || user.weeklyOffSchedule || null,
    }));
  });

  return result;
};

module.exports.buildAttendanceSummary = buildAttendanceSummary;
module.exports.loadAttendanceDaysForUsers = loadAttendanceDaysForUsers;
module.exports.resolvePolicyForCompany = resolvePolicyForCompany;
module.exports.toDateKeyInTimezone = toDateKeyInTimezone;
module.exports.isDailyReportMissing = isDailyReportMissing;
module.exports.ensureUserInScope = ensureUserInScope;
module.exports.getScopedUsersForAttendanceViewer = getScopedUsersForAttendanceViewer;
module.exports.resolveAttendanceStatus = resolveAttendanceStatus;
module.exports.isAfterHalfDayCutoff = isAfterHalfDayCutoff;
module.exports.isWeeklyOffDateKey = isWeeklyOffDateKey;
module.exports.applyManualAttendanceStatus = applyManualAttendanceStatus;
module.exports.MANUAL_ATTENDANCE_STATUSES = MANUAL_ATTENDANCE_STATUSES;
