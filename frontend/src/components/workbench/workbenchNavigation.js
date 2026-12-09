import {
  BarChart3,
  Bell,
  BookUser,
  Contact,
  Landmark,
  Briefcase,
  Building,
  Building2,
  Handshake,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  Home,
  Layers,
  LayoutGrid,
  Map,
  Megaphone,
  MessageSquare,
  PieChart,
  Settings,
  ShieldCheck,
  Target,
  TerminalSquare,
  Trophy,
  UserCheck,
  UserCircle2,
  Users,
  Wallet,
  Gauge,
} from "lucide-react";

const MANAGEMENT_ROLES = ["ADMIN", "MANAGER"];
const SALES_ROLES = [...MANAGEMENT_ROLES, "EXECUTIVE", "FIELD_EXECUTIVE"];
const PRODUCTION_ROLES = ["PRODUCTION_EXECUTIVE", "COMMUNITY_MANAGER"];
const PARTNER_ROLES = ["CHANNEL_PARTNER"];
const COWORKING_ROLES = ["ADMIN", "MANAGER", "COWORKING_ADMIN"];

/*
 * Main sections (CRM navigation change request, 9 Dec 2026): Sales, Work and
 * Performance first, then All Databases, Finance and the other business areas.
 * The old "Business" section is gone; Finance stands on its own. Every page is
 * listed exactly once - moving it changed its heading, not who can see it.
 */
export const ACTIVITY_SECTIONS = [
  { id: "work", label: "Work", icon: Home, match: ["/", "/dashboard", "/tasks", "/calendar", "/attendance", "/salary", "/chat"] },
  { id: "sales", label: "Sales", icon: Users, match: ["/leads", "/my-leads", "/inventory", "/projects", "/map"] },
  { id: "performance", label: "Performance", icon: Gauge, match: ["/performance", "/reports", "/daily-reports", "/leaderboard", "/targets"] },
  { id: "databases", label: "All Databases", icon: Contact, match: ["/inventory/owners", "/inventory/brokers", "/inventory/contacts", "/database"] },
  { id: "finance", label: "Finance", icon: PieChart, match: ["/finance"] },
  { id: "enterprise", label: "Enterprise Offices", icon: Landmark, match: ["/enterprise"] },
  { id: "coworking", label: "Coworking", icon: Building, match: ["/coworking"] },
  { id: "admin", label: "Admin", icon: ShieldCheck, match: ["/admin"] },
  { id: "settings", label: "Settings", icon: Settings, match: ["/settings", "/profile"] },
];

export const TOP_NAV_SECTION_IDS = ["work", "sales", "performance", "databases", "finance", "enterprise", "coworking", "admin", "settings"];

export const WORKBENCH_MENU = {
  work: [
    {
      group: "Work",
      items: [
        { label: "Home", path: "/dashboard", icon: Home, page: "dashboard", roles: [...SALES_ROLES, ...PRODUCTION_ROLES, ...PARTNER_ROLES] },
        { label: "Tasks", path: "/tasks", icon: CheckSquare, page: "tasks", roles: [...SALES_ROLES, ...PRODUCTION_ROLES] },
        { label: "Calendar", path: "/calendar", icon: Calendar, page: "calendar", roles: SALES_ROLES },
        { label: "Attendance", path: "/attendance", icon: UserCheck, page: "attendance", roles: [...SALES_ROLES, ...PRODUCTION_ROLES, ...PARTNER_ROLES] },
        // Pay comes out of attendance, so whoever keeps attendance has a salary.
        { label: "Salary", path: "/salary", icon: Wallet, page: "salary", roles: [...SALES_ROLES, ...PRODUCTION_ROLES, ...PARTNER_ROLES] },
        { label: "Team Chat", path: "/chat", icon: MessageSquare, page: "chat", roles: [...SALES_ROLES, ...PRODUCTION_ROLES] },
      ],
    },
  ],
  sales: [
    {
      group: "Sales",
      items: [
        { label: "Pipeline", path: "/leads", icon: Users, page: "leads", roles: ["ADMIN", "MANAGER"], onlyForRoles: ["ADMIN", "MANAGER"] },
        { label: "My Leads", path: "/my-leads", icon: Briefcase, page: "my_leads", pages: ["my_leads", "leads"], roles: ["EXECUTIVE", "INSIDE_EXECUTIVE", "FIELD_EXECUTIVE", "CHANNEL_PARTNER"], hiddenForRoles: ["ADMIN", "MANAGER"] },
        { label: "Inventory", path: "/inventory", icon: Building2, page: "inventory", roles: [...SALES_ROLES, ...PARTNER_ROLES], requiresInventoryAccessForPartner: true },
        { label: "Projects", path: "/projects", icon: Briefcase, page: "projects", roles: [...SALES_ROLES, ...PARTNER_ROLES], requiresInventoryAccessForPartner: true },
        { label: "Field Ops", path: "/map", icon: Map, page: "field_ops", roles: ["ADMIN", "MANAGER", "FIELD_EXECUTIVE"] },
      ],
    },
  ],
  performance: [
    {
      group: "Performance",
      items: [
        // Own score only; an admin has none, and the team view is Reports -> Team performance.
        { label: "Performance", path: "/performance", icon: Gauge, page: "performance", roles: [...SALES_ROLES, ...PRODUCTION_ROLES, ...PARTNER_ROLES], hiddenForRoles: ["ADMIN"] },
        { label: "Reports", path: "/reports", icon: BarChart3, page: "reports", roles: MANAGEMENT_ROLES },
        { label: "Daily Reports", path: "/daily-reports", icon: ClipboardCheck, page: "daily_reports", roles: [...SALES_ROLES, "INSIDE_EXECUTIVE", ...PRODUCTION_ROLES, "COWORKING_ADMIN"], hiddenForRoles: ["CHANNEL_PARTNER"] },
        { label: "Leaderboard", path: "/leaderboard", icon: Trophy, page: "leaderboard", roles: [...SALES_ROLES, ...PARTNER_ROLES] },
        { label: "Targets", path: "/targets", icon: Target, page: "targets", roles: SALES_ROLES },
        { label: "Targets", path: "/targets", icon: Target, page: "targets", roles: PRODUCTION_ROLES },
      ],
    },
  ],
  databases: [
    {
      group: "All Databases",
      items: [
        // Both contact directories are internal, so channel partners are left
        // out here exactly as the API leaves them out.
        { label: "Owner Database", path: "/inventory/owners", icon: BookUser, page: "inventory", roles: SALES_ROLES, hiddenForRoles: ["CHANNEL_PARTNER"] },
        { label: "Broker Database", path: "/inventory/brokers", icon: Handshake, page: "inventory", roles: SALES_ROLES, hiddenForRoles: ["CHANNEL_PARTNER"] },
        // Database module (Oct 2026): buildings, owners and every contact role. Internal only.
        { label: "Database", path: "/database", icon: Contact, page: "database", roles: [...SALES_ROLES, "INSIDE_EXECUTIVE"], hiddenForRoles: ["CHANNEL_PARTNER"] },
      ],
    },
  ],
  finance: [
    {
      group: "Finance",
      items: [
        { label: "Finance", path: "/finance", icon: PieChart, page: "finance", roles: ["ADMIN", "MANAGER", "EXECUTIVE", "FIELD_EXECUTIVE", "CHANNEL_PARTNER"] },
      ],
    },
  ],
  enterprise: [
    {
      group: "Enterprise Offices",
      items: [
        { label: "Dashboard", path: "/enterprise/dashboard", icon: PieChart, page: "enterprise", roles: MANAGEMENT_ROLES },
        { label: "Offices", path: "/enterprise/offices", icon: Building2, page: "enterprise", roles: MANAGEMENT_ROLES },
        { label: "Tenants", path: "/enterprise/tenants", icon: Users, page: "enterprise", roles: MANAGEMENT_ROLES },
        { label: "Owners", path: "/enterprise/owners", icon: Landmark, page: "enterprise", roles: MANAGEMENT_ROLES },
        { label: "Payments & dues", path: "/enterprise/payments", icon: Wallet, page: "enterprise", roles: MANAGEMENT_ROLES },
        { label: "Reports", path: "/enterprise/reports", icon: BarChart3, page: "enterprise", roles: MANAGEMENT_ROLES },
      ],
    },
  ],
  coworking: [
    {
      group: "Spaces",
      items: [
        { label: "Booking Board", path: "/coworking/booking-board", icon: LayoutGrid, page: "coworking_booking", roles: COWORKING_ROLES, permission: "cabins.view" },
        { label: "Clients", path: "/coworking/clients", icon: Users, page: "coworking_clients", roles: COWORKING_ROLES, permission: "clients.view" },
      ],
    },
  ],
  admin: [
    {
      group: "Admin",
      items: [
        { label: "Alerts", path: "/admin/notifications", icon: Bell, page: "admin_notifications", roles: MANAGEMENT_ROLES },
        { label: "Access", path: "/admin/users", icon: ShieldCheck, page: "admin_team", roles: MANAGEMENT_ROLES },
        { label: "Console", path: "/admin/console", icon: TerminalSquare, page: "admin_console", roles: ["ADMIN", "MANAGER"] },
        { label: "Meta Ads", path: "/admin/meta-ads", icon: Megaphone, page: "admin_meta_ads", roles: ["ADMIN", "MANAGER"] },
      ],
    },
  ],
  settings: [
    {
      group: "Account",
      items: [
        // Settings contains device-local appearance, accessibility and session preferences.
        { label: "Settings", path: "/settings", icon: Settings },
        { label: "Profile", path: "/profile", icon: UserCircle2, page: "profile", roles: [...SALES_ROLES, ...PRODUCTION_ROLES, ...PARTNER_ROLES] },
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Sidebar model: Work, Sales, Performance, All Databases, Finance, then the
// other business areas (Enterprise Offices, Coworking, Admin), replacing the icon-rail-plus-menu
// split. Items are looked up out of WORKBENCH_MENU by path rather than being
// redeclared, so every roles array, permission and partner-inventory flag is
// literally the same data this file already exported. Grouping and labels
// change here; who can see what does not.
// ---------------------------------------------------------------------------

const ALL_MENU_ITEMS = Object.values(WORKBENCH_MENU)
  .flat()
  .flatMap((group) => group.items);

const itemsAtPath = (path) => ALL_MENU_ITEMS.filter((item) => item.path === path);

/**
 * One sidebar entry per path. Where a path was declared more than once - /targets
 * is "Targets" for sales and "Performance" for production - the roles are unioned,
 * which reproduces the previous combined visibility exactly.
 */
const navItem = (path, overrides = {}) => {
  const matches = itemsAtPath(path);
  if (!matches.length) throw new Error(`workbenchNavigation: no menu item for ${path}`);
  const roles = [...new Set(matches.flatMap((item) => item.roles))];
  return { ...matches[0], roles, ...overrides };
};

const coworkingItems = (WORKBENCH_MENU.coworking || []).flatMap((group) => group.items);

export const SIDEBAR_GROUPS = [
  {
    group: "WORK",
    items: [
      navItem("/dashboard", { label: "Home", icon: Home }),
      navItem("/tasks", { label: "Tasks" }),
      navItem("/calendar", { label: "Calendar" }),
      navItem("/attendance", { label: "Attendance" }),
      navItem("/salary", { label: "Salary" }),
      // Chat opens from the header; listed here so the phone tab bar knows who may use it.
      navItem("/chat", { label: "Chat" }),
    ],
  },
  {
    group: "SALES",
    items: [
      navItem("/leads", { label: "Pipeline" }),
      navItem("/my-leads", { label: "My Leads" }),
      navItem("/inventory", { label: "Inventory" }),
      navItem("/projects", { label: "Projects", icon: Layers }),
      navItem("/map", { label: "Field Ops" }),
    ],
  },
  {
    group: "PERFORMANCE",
    items: [
      navItem("/performance", { label: "My Performance" }),
      navItem("/reports", { label: "Reports" }),
      navItem("/daily-reports", { label: "Daily Reports" }),
      navItem("/leaderboard", { label: "Leaderboard" }),
      // One Targets page (the brief lists it under Sales too; it is not duplicated).
      navItem("/targets", { label: "Targets" }),
    ],
  },
  {
    group: "ALL DATABASES",
    items: [
      navItem("/inventory/owners", { label: "Owner Database" }),
      navItem("/inventory/brokers", { label: "Broker Database" }),
      navItem("/database", { label: "Database" }),
    ],
  },
  {
    group: "FINANCE",
    items: [
      // Revenue, brokerage, broker payouts, rental and the overall summary are tabs inside it.
      navItem("/finance", { label: "Finance" }),
    ],
  },
  {
    group: "ENTERPRISE OFFICES",
    items: [
      navItem("/enterprise/dashboard", { label: "Dashboard", icon: PieChart }),
      navItem("/enterprise/offices", { label: "Offices", icon: Building2 }),
      navItem("/enterprise/tenants", { label: "Tenants", icon: Users }),
      navItem("/enterprise/owners", { label: "Owners", icon: Landmark }),
      navItem("/enterprise/payments", { label: "Payments & dues", icon: Wallet }),
      navItem("/enterprise/reports", { label: "Office reports", icon: BarChart3 }),
    ],
  },
  {
    group: "COWORKING",
    items: coworkingItems,
  },
  {
    group: "ADMIN",
    items: [
      navItem("/admin/users", { label: "Team", icon: Users }),
      navItem("/admin/console", { label: "Console", icon: ShieldCheck }),
      navItem("/admin/meta-ads", { label: "Meta Ads" }),
      navItem("/admin/notifications", { label: "Notifications" }),
      navItem("/settings", { label: "Settings" }),
    ],
  },
];

// Pages whose page-access grant can only ever *narrow*, never widen: their
// APIs are hard-gated on ADMIN / MANAGER, so showing them to anyone else would
// produce a screen that cannot load. App.jsx keeps the matching role check on
// these routes for the same reason.
const ROLE_ONLY_PAGES = new Set([
  "admin_team",
  "admin_notifications",
  "admin_console",
  "admin_meta_ads",
]);

export const roleCanSeeItem = (item, userRole, user = {}) => {
  const permissions = Array.isArray(user?.permissions) ? user.permissions : null;

  // Leads: Admin and Manager get the Pipeline (every lead); everyone else
  // gets My Leads only. Channel Partners also skip pages the server refuses them.
  if (item.hiddenForRoles?.includes(userRole)) return false;
  if (item.onlyForRoles && !item.onlyForRoles.includes(userRole)) return false;

  // Use the effective grants returned by /access/me for every role. An item
  // with `pages` shows when any one of them is granted.
  const itemPages = item.pages || (item.page ? [item.page] : []);
  if (userRole !== "ADMIN" && itemPages.length && !itemPages.some((key) => permissions?.includes(`page.${key}.view`))) return false;
  if (ROLE_ONLY_PAGES.has(item.page) && !item?.roles?.includes(userRole)) return false;

  if (
    item.requiresInventoryAccessForPartner &&
    userRole === "CHANNEL_PARTNER" &&
    !user?.canViewInventory
  ) {
    return false;
  }
  if (item.permission && userRole !== "ADMIN") {
    // Permissions haven't loaded yet (null) — don't hide the item mid-fetch,
    // avoid nav flicker; the route itself still gates on load via
    // CoworkingPermissionGate. Once loaded, enforce the real list.
    if (!permissions?.includes(item.permission)) return false;
  }
  return true;
};

export const getVisibleSections = (userRole, user = {}) =>
  ACTIVITY_SECTIONS.filter((section) =>
    (WORKBENCH_MENU[section.id] || []).some((group) =>
      group.items.some((item) => roleCanSeeItem(item, userRole, user)),
    ),
  );

export const getVisibleMenuGroups = (sectionId, userRole, user = {}) =>
  (WORKBENCH_MENU[sectionId] || [])
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => roleCanSeeItem(item, userRole, user)),
    }))
    .filter((group) => group.items.length > 0);

export const getSectionTarget = (sectionId, userRole, user = {}) => {
  const groups = getVisibleMenuGroups(sectionId, userRole, user);
  return groups[0]?.items[0]?.path || "/dashboard";
};

export const getAllVisibleMenuGroups = (userRole, user = {}) =>
  getVisibleSections(userRole, user)
    .flatMap((section) =>
      (WORKBENCH_MENU[section.id] || []).map((group) => ({
        ...group,
        group: section.label,
        items: group.items.filter((item) => roleCanSeeItem(item, userRole, user)),
      })),
    )
    .filter((group) => group.items.length > 0);

export const getDrawerMenuGroups = (userRole, user = {}) => {
  const topNavTargets = new Set(
    TOP_NAV_SECTION_IDS.map((sectionId) => getSectionTarget(sectionId, userRole, user)),
  );

  return getVisibleSections(userRole, user)
    .flatMap((section) =>
      (WORKBENCH_MENU[section.id] || []).map((group) => ({
        ...group,
        group: section.label,
        items: group.items
          .filter((item) => roleCanSeeItem(item, userRole, user))
          .filter((item) => !topNavTargets.has(item.path)),
      })),
    )
    .filter((group) => group.items.length > 0);
};

export const getActiveSectionId = (pathname, userRole, user = {}) => {
  const visibleSections = getVisibleSections(userRole, user);
  const matchLength = (section) => Math.max(0, ...section.match
    .filter((path) => (path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`)))
    .map((path) => path.length));
  const activeSection = [...visibleSections]
    .filter((section) => matchLength(section) > 0)
    .sort((a, b) => matchLength(b) - matchLength(a))[0];

  return activeSection?.id || visibleSections[0]?.id || "dashboard";
};

/**
 * Profile lives in the sidebar footer chip rather than a nav group, matching the
 * redesign. Exported so the footer can gate it on exactly the roles it always had.
 */
export const PROFILE_ITEM = navItem("/profile");

/** Groups for the collapsed two-layer shell: everything the role can reach, at once. */
export const getVisibleSidebarGroups = (userRole, user = {}) =>
  SIDEBAR_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => roleCanSeeItem(item, userRole, user)),
  })).filter((group) => group.items.length > 0);
