require("dotenv").config();
const http = require("http");
const { Server } = require("socket.io");
const app = require("./app");
const connectDB = require("./config/db");
const { registerChatSocketHandlers } = require("./socket/chat.socket");
const { runAutoCheckoutSweep } = require("./controllers/attendance.controller");
const { runExpiredBookingSweep } = require("./services/coworkingBooking.service");
const { runContractLifecycleSweep } = require("./services/coworkingContract.service");
const { runInvoiceOverdueSweep } = require("./services/coworkingInvoice.service");
const { clearStaleFollowUps } = require("./utils/leadFollowUp");
const { migrateLegacyLeadStatuses } = require("./utils/legacyLeadStatuses");
const logger = require("./config/logger");

const PORT = process.env.PORT || 5000;
const toPositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const httpServer = http.createServer(app);
httpServer.keepAliveTimeout = toPositiveInt(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS, 65000);
httpServer.headersTimeout = toPositiveInt(
  process.env.HTTP_HEADERS_TIMEOUT_MS,
  66000,
);
httpServer.requestTimeout = toPositiveInt(process.env.HTTP_REQUEST_TIMEOUT_MS, 60000);
httpServer.maxRequestsPerSocket = toPositiveInt(
  process.env.HTTP_MAX_REQUESTS_PER_SOCKET,
  1000,
);

const configuredOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const isLoopbackOrigin = (origin) =>
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(String(origin || "").trim());

// Dev convenience only; see app.js for the reasoning.
const isLanOrigin = (origin) =>
  process.env.NODE_ENV !== "production"
  &&
  /^https?:\/\/192\.168\.\d{1,3}\.\d{1,3}(:\d+)?$/i.test(String(origin || "").trim());

const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  if (configuredOrigins.includes("*")) return true;
  if (configuredOrigins.includes(origin)) return true;
  if (isLoopbackOrigin(origin) || isLanOrigin(origin)) return true;
  return false;
};

const io = new Server(httpServer, {
  pingInterval: toPositiveInt(process.env.SOCKET_PING_INTERVAL_MS, 25000),
  pingTimeout: toPositiveInt(process.env.SOCKET_PING_TIMEOUT_MS, 20000),
  maxHttpBufferSize: toPositiveInt(
    process.env.SOCKET_MAX_HTTP_BUFFER_BYTES,
    1_000_000,
  ),
  connectionStateRecovery: {
    maxDisconnectionDuration: toPositiveInt(
      process.env.SOCKET_RECOVERY_DURATION_MS,
      120000,
    ),
    skipMiddlewares: false,
  },
  cors: {
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        callback(null, origin || true);
        return;
      }
      callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST"],
    credentials: true,
  },
});

app.set("io", io);
registerChatSocketHandlers(io);

const startAttendanceAutoCheckoutSweep = () => {
  if (String(process.env.ATTENDANCE_AUTO_CHECKOUT_SWEEP_ENABLED || "true").toLowerCase() === "false") {
    return;
  }

  const intervalMs = Math.max(
    60 * 1000,
    toPositiveInt(process.env.ATTENDANCE_AUTO_CHECKOUT_SWEEP_INTERVAL_MS, 5 * 60 * 1000),
  );
  let isRunning = false;

  const runSweep = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      const updatedCount = await runAutoCheckoutSweep();
      if (updatedCount > 0) {
        logger.info({
          updatedCount,
          message: "Attendance auto checkout sweep completed",
        });
      }
    } catch (error) {
      logger.error({
        error: error.message,
        message: "Attendance auto checkout sweep failed",
      });
    } finally {
      isRunning = false;
    }
  };

  const timer = setInterval(runSweep, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  runSweep();
};

const startBookingExpirySweep = () => {
  if (String(process.env.BOOKING_EXPIRY_SWEEP_ENABLED || "true").toLowerCase() === "false") {
    return;
  }

  const intervalMs = Math.max(
    60 * 1000,
    toPositiveInt(process.env.BOOKING_EXPIRY_SWEEP_INTERVAL_MS, 5 * 60 * 1000),
  );
  let isRunning = false;

  const runSweep = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      const updatedCount = await runExpiredBookingSweep();
      if (updatedCount > 0) {
        logger.info({
          updatedCount,
          message: "Coworking booking expiry sweep completed",
        });
      }
    } catch (error) {
      logger.error({
        error: error.message,
        message: "Coworking booking expiry sweep failed",
      });
    } finally {
      isRunning = false;
    }
  };

  const timer = setInterval(runSweep, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  runSweep();
};

const startContractLifecycleSweep = () => {
  if (String(process.env.CONTRACT_LIFECYCLE_SWEEP_ENABLED || "true").toLowerCase() === "false") {
    return;
  }

  const intervalMs = Math.max(
    60 * 1000,
    toPositiveInt(process.env.CONTRACT_LIFECYCLE_SWEEP_INTERVAL_MS, 60 * 60 * 1000),
  );
  let isRunning = false;

  const runSweep = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      const { toExpiring, expired } = await runContractLifecycleSweep();
      if (toExpiring > 0 || expired > 0) {
        logger.info({ toExpiring, expired, message: "Coworking contract lifecycle sweep completed" });
      }
    } catch (error) {
      logger.error({ error: error.message, message: "Coworking contract lifecycle sweep failed" });
    } finally {
      isRunning = false;
    }
  };

  const timer = setInterval(runSweep, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  runSweep();
};

const startInvoiceOverdueSweep = () => {
  if (String(process.env.INVOICE_OVERDUE_SWEEP_ENABLED || "true").toLowerCase() === "false") {
    return;
  }

  const intervalMs = Math.max(
    60 * 1000,
    toPositiveInt(process.env.INVOICE_OVERDUE_SWEEP_INTERVAL_MS, 60 * 60 * 1000),
  );
  let isRunning = false;

  const runSweep = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      const updatedCount = await runInvoiceOverdueSweep();
      if (updatedCount > 0) {
        logger.info({ updatedCount, message: "Coworking invoice overdue sweep completed" });
      }
    } catch (error) {
      logger.error({ error: error.message, message: "Coworking invoice overdue sweep failed" });
    } finally {
      isRunning = false;
    }
  };

  const timer = setInterval(runSweep, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  runSweep();
};

const startAttendanceViolationSweep = () => {
 let running = false;
 const sweep = async () => { if (running) return; running = true; try { await require("./services/attendanceViolation.service").runViolationSweep(); } catch (error) { logger.error({ error: error.message, message: "Attendance violation sweep failed" }); } finally { running = false; } };
 const timer = setInterval(sweep, 60 * 60 * 1000); timer.unref(); sweep();
};
// Payroll (client answers 23 Nov 2026, D24): last month's payroll is due by the 5th; admins and
// the people named to finalise it get a push on the 3rd, the 5th and the day after until it is.
const startPayrollReminderSweep = () => {
  if (String(process.env.PAYROLL_REMINDER_SWEEP_ENABLED || "true").toLowerCase() === "false") return;
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      const { sent } = await require("./services/payrollRun.service").runPayrollReminders();
      if (sent.length) logger.info({ sent: sent.map((s) => s.key), message: "Payroll reminders sent" });
    } catch (error) {
      logger.error({ error: error.message, message: "Payroll reminder sweep failed" });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(sweep, 60 * 60 * 1000);
  if (typeof timer.unref === "function") timer.unref();
  sweep();
};
// Enterprise leasing (Oct 2026): lease, notice, escalation and payment reminders.
const startEnterpriseReminderSweep = () => {
  if (String(process.env.ENTERPRISE_REMINDER_SWEEP_ENABLED || "true").toLowerCase() === "false") return;
  const intervalMs = Math.max(5 * 60 * 1000, toPositiveInt(process.env.ENTERPRISE_REMINDER_SWEEP_INTERVAL_MS, 60 * 60 * 1000));
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      const { created, cleared } = await require("./services/enterprise.service").runReminders();
      if (created || cleared) logger.info({ created, cleared, message: "Enterprise reminder sweep completed" });
      // Co-working notice periods share the sweep (Enhancement Nov 2026, 11).
      const { sent } = await require("./services/coworkingNotice.service").runCoworkingNoticeAlerts();
      if (sent) logger.info({ sent, message: "Co-working notice alerts sent" });
    } catch (error) {
      logger.error({ error: error.message, message: "Enterprise reminder sweep failed" });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(sweep, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  sweep();
};
// Database module (Oct 2026): contacts without a phone number are allowed, so
// the old unique (company, kind, phone) index is replaced once by one that only
// covers rows with a number. Safe on every start.
const ensureDatabaseIndexes = async () => {
  try {
    const { dropped } = await require("./services/database.service").ensureContactIndexes();
    if (dropped) logger.info({ message: "Replaced the contact phone index so contacts without a number can be saved" });
  } catch (error) {
    logger.error({ error: error.message, message: "Could not update the contact phone index" });
  }
};

// One-off lead tidying at start: retired statuses move to their replacements,
// then follow-ups left on dead leads are cleared (status changes do both live).
const tidyStoredLeads = async () => {
  try {
    const migratedCount = await migrateLegacyLeadStatuses();
    if (migratedCount > 0) {
      logger.info({ migratedCount, message: "Moved leads off retired statuses (Not picking calls, Requirement after 1/2 months)" });
    }
    const clearedCount = await clearStaleFollowUps();
    if (clearedCount > 0) {
      logger.info({ clearedCount, message: "Cleared follow-ups from closed, lost, invalid and missing leads" });
    }
  } catch (error) {
    logger.error({ error: error.message, message: "Clearing stale lead follow-ups failed" });
  }
};
// Enterprise units saved before building records get linked to theirs once (2.2). Safe on every start.
const linkEnterpriseBuildings = async () => {
  try {
    const { linked } = await require("./services/enterprise.service").linkOfficesToBuildings();
    if (linked) logger.info({ linked, message: "Linked Enterprise office units to building records" });
  } catch (error) {
    logger.error({ error: error.message, message: "Could not link Enterprise offices to buildings" });
  }
};
const bootstrap = async () => {
  await connectDB();
  linkEnterpriseBuildings();
  tidyStoredLeads();
  ensureDatabaseIndexes();
  require('./services/billstackSync.service').startWorker();
  // WhatsApp messages to customers, handed to the company's WhatsApp app (retried while it is down).
  require('./services/customerMessages.service').startWorker();
  // Enterprise offices -> BillStack's Enterprise inbox (owner, 3 Dec 2026); off with ENTERPRISE_BILLSTACK_SYNC=false.
  require('./services/enterpriseBillstack.service').startWorker();
  startAttendanceAutoCheckoutSweep();
  startAttendanceViolationSweep();
  startEnterpriseReminderSweep();
  startPayrollReminderSweep();
  startBookingExpirySweep();
  startContractLifecycleSweep();
  startInvoiceOverdueSweep();
  httpServer.listen(PORT, () => {
    logger.info({ port: PORT, message: "Server started" });
  });
};

bootstrap().catch((error) => {
  logger.error({
    error: error.message,
    message: "Server bootstrap failed",
  });
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  logger.error({ error: String(reason), message: "Unhandled promise rejection" });
});

process.on("uncaughtException", (error) => {
  logger.error({ error: error.message, message: "Uncaught exception" });
});
