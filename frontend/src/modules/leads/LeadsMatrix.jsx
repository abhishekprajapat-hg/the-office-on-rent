import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { ArrowRightLeft, Search as SearchIcon, Trash2 } from "lucide-react";
import { EmptyState } from "../../components/ui";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  getLeadPool,
  getLeadTeamSummary,
  getLeadById,
  createLead,
  bulkUploadLeads,
  updateLeadStatus,
  assignLead,
  addLeadRelatedProperty,
  selectLeadRelatedProperty,
  removeLeadRelatedProperty,
  getLeadActivity,
  getLeadDiary,
  addLeadDiaryEntry,
  deleteLead,
  logLeadTouch,
} from "../../services/leadService";
import { deleteOutcomeMessage, isDeleteApprovalPending } from "../../services/deleteRequestService";
import {
  getInventoryAssets,
} from "../../services/inventoryService";
import { getUsers } from "../../services/userService";
import { toErrorMessage } from "../../utils/errorMessage";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { usePermissions } from "../../context/usePermissions";
import {
  AddLeadModal,
  BulkLeadUploadModal,
  LeadsMatrixAlerts,
} from "./components/LeadsMatrixSections";
import PipelineSelectionBar from "./components/PipelineSelectionBar";
import BulkDeleteDialog from "./components/BulkDeleteDialog";
import { runBulkUploadInBatches } from "./bulkUploadBatches";
import PipelineCards from "./components/PipelineCards";
import PipelineTable from "./components/PipelineTable";
import PipelineTeam from "./components/PipelineTeam";
import ExecutiveSynopsis from "./components/ExecutiveSynopsis";
import PipelineToolbar from "./components/PipelineToolbar";
import LeadFiltersFlyout from "./components/LeadFiltersFlyout";
import { QUICK_FILTER_KEYS } from "./components/leadFilterConstants";
import {
  PIPELINE_VIEWS,
  countNeedsAction,
  matchesView,
} from "./components/pipelineViews";
import { ChevronDown } from "lucide-react";
import { Button, cn } from "../../components/ui";
import { LeadDetailsRebuilt } from "./components/LeadDetailsRebuilt";
import {
  getPropertySubtypeConfig,
  getPropertySubtypeOptions,
} from "../../config/propertyRequirementConfig";

const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "FOLLOW_UP_1",
  "FOLLOW_UP_2",
  "FOLLOW_UP_3",
  "QUALIFIED_LEAD",
  "INTERESTED",
  "SITE_VISIT_SCHEDULED",
  "SITE_VISIT",
  "SITE_VISIT_OVERDUE",
  "MISSING_IN_ACTION",
  "NPC_1",
  "NPC_2",
  "NPC_3",
  "INVALID",
  "OWNER",
  "BROKER",
  "REQUESTED",
  "CLOSED",
  "LOST",
  "REQUIREMENT_FULFILLED",
];
const LEAD_STATUS_SET = new Set(["ALL", "TRANSFER", ...LEAD_STATUSES]);

const EMPTY_BROKERAGE_EXTRA_DRAFT = Object.freeze({ source: "", agreed: "", paymentDate: "" });
const toDateOnlyInput = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};
const toBrokerageExtraDraft = (lead) => ({
  source: String(lead?.brokerageSource || ""),
  agreed: lead?.brokerageAgreed === null || lead?.brokerageAgreed === undefined ? "" : String(lead.brokerageAgreed),
  paymentDate: toDateOnlyInput(lead?.brokeragePaymentDate),
});
// Send only what changed, so an untouched form never rewrites these fields.
const toBrokerageExtraPayload = (draft, lead) => {
  const saved = toBrokerageExtraDraft(lead);
  const payload = {};
  if ((draft?.source || "") !== saved.source) payload.brokerageSource = draft.source || "";
  if ((draft?.agreed || "") !== saved.agreed) payload.brokerageAgreed = draft.agreed === "" ? null : Number(draft.agreed);
  if ((draft?.paymentDate || "") !== saved.paymentDate) payload.brokeragePaymentDate = draft.paymentDate || null;
  return payload;
};

const LEAD_SORT_OPTIONS = {
  RECENT: "RECENT",
  FOLLOW_UP: "FOLLOW_UP",
  NAME: "NAME",
};

const ALL_PROPERTY_SUBTYPE_OPTIONS = Array.from(
  new Map(
    ["COMMERCIAL", "RESIDENTIAL"]
      .flatMap((inventoryType) => getPropertySubtypeOptions(inventoryType))
      .map((option) => [option.value, option]),
  ).values(),
);
const LEAD_LIST_PAGE_LIMIT = 100;
const LEAD_LIST_FIELDS = [
  "_id",
  "name",
  "phone",
  "email",
  "city",
  "preferredLocations",
  "projectInterested",
  "clientProfession",
  "requirements",
  "source",
  "status",
  "assignedTo",
  "assignedFieldExecutive",
  "createdBy",
  "nextFollowUp",
  "lastContactedAt",
  "assignmentHistory",
  "hotClient",
  "brokerContactId",
  "firstTouchAt",
  "touchMinutes",
  "leadAt",
  "createdAt",
  "updatedAt",
].join(",");

const formatLeadFilterDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getLeadFilterDate = (offset = 0, base = new Date()) => {
  const date = new Date(base);
  date.setDate(date.getDate() + offset);
  return formatLeadFilterDate(date);
};

const getLeadFilterDateRange = (preset, type) => {
  if (!preset) return ["", ""];
  if (type === "followUp") {
    return {
      TODAY: [getLeadFilterDate(0), getLeadFilterDate(0)],
      OVERDUE: ["", getLeadFilterDate(-1)],
      TOMORROW: [getLeadFilterDate(1), getLeadFilterDate(1)],
      THIS_WEEK: [getLeadFilterDate(0), getLeadFilterDate(6)],
      NEXT_WEEK: [getLeadFilterDate(7), getLeadFilterDate(13)],
    }[preset] || ["", ""];
  }
  const today = new Date();
  return {
    TODAY: [getLeadFilterDate(0), getLeadFilterDate(0)],
    YESTERDAY: [getLeadFilterDate(-1), getLeadFilterDate(-1)],
    THIS_WEEK: [getLeadFilterDate(-6), getLeadFilterDate(0)],
    THIS_MONTH: [formatLeadFilterDate(new Date(today.getFullYear(), today.getMonth(), 1)), getLeadFilterDate(0)],
    LAST_30_DAYS: [getLeadFilterDate(-30), getLeadFilterDate(0)],
  }[preset] || ["", ""];
};

const EXECUTIVE_ROLES = ["INSIDE_EXECUTIVE", "EXECUTIVE", "FIELD_EXECUTIVE"];
const MANAGEMENT_ROLES = ["MANAGER"];
const SITE_VISIT_RADIUS_METERS = 200;
const CUSTOM_NUMBER_OPTION_VALUE = "__CUSTOM_NUMBER__";
const DEAL_PAYMENT_MODES = [
  { value: "UPI", label: "UPI" },
  { value: "CASH", label: "Cash" },
  { value: "CHECK", label: "Check / Cheque" },
  { value: "NET_BANKING_NEFTRTGSIMPS", label: "Net Banking (NEFT/RTGS/IMPS)" },
];
const DEAL_PAYMENT_TYPES = [
  { value: "FULL", label: "Full Payment" },
  { value: "PARTIAL", label: "Partial Payment" },
];
const DEAL_PAYMENT_ADMIN_DECISIONS = [
  { value: "APPROVED", label: "Approve Payment" },
  { value: "REJECTED", label: "Reject Payment" },
];
const MAX_PAYMENT_NOTE_LENGTH = 1000;
const MAX_CLOSURE_DOCUMENTS = 20;

const defaultFormData = {
  inventoryId: "",
  relatedInventoryIds: [],
  name: "",
  phone: "",
  email: "",
  city: "",
  preferredLocations: "",
  projectInterested: "",
  clientProfession: "",
  siteLat: "",
  siteLng: "",
  company: "",
  sourceChannel: "",
  leadStatus: "NEW",
  leadStatusDate: "",
  leadAt: "",
  referredBroker: null,
  requirementsInventoryType: "",
  requirementsCoworking: {},
  requirementsPropertySubtype: "",
  requirementsSubtypeData: {},
  requirementsTransactionType: "",
  requirementsFurnishingStatus: "",
  requirementsBudgetMin: "",
  requirementsBudgetMax: "",
  requirementsAreaMin: "",
  requirementsAreaMax: "",
  requirementsAreaUnit: "SQ_FT",
  requirementsCommercialSeats: "",
  requirementsCommercialCabins: "",
  requirementsCommercialConferenceRooms: "",
  requirementsCommercialConferenceSeats: "",
  requirementsCommercialParkingAvailable: false,
  requirementsCommercialPantry: false,
  requirementsCommercialReceptionArea: false,
  requirementsCommercialWaitingArea: false,
  requirementsCommercialCafeteria: false,
  requirementsCommercialServerRoom: false,
  requirementsCommercialStorageRoom: false,
  requirementsCommercialBreakoutArea: false,
  requirementsCommercialLiftAvailable: false,
  requirementsCommercialPowerBackup: false,
  requirementsCommercialCentralAC: false,
  requirementsCommercialFireSafety: false,
  requirementsCommercialReadyToMove: false,
  requirementsCommercialUnderConstruction: false,
  requirementsResidentialBhkType: "",
  requirementsResidentialFloor: "",
  requirementsResidentialAmenityLift: false,
  requirementsResidentialAmenitySecurity: false,
  requirementsResidentialAmenityGym: false,
  requirementsResidentialAmenitySwimmingPool: false,
  requirementsResidentialAmenityClubhouse: false,
  requirementsResidentialAmenityPowerBackup: false,
  requirementsResidentialAmenityParking: false,
  requirementsResidentialAmenityStudyRoom: false,
  requirementsResidentialAmenityServantRoom: false,
  requirementsResidentialAmenityModularKitchen: false,
  requirementsResidentialAmenityElectricityBackup: false,
  requirementsResidentialAmenityGasPipeline: false,
};

const createDefaultLeadRequirementsDraft = () => ({
  inventoryType: "",
  propertySubtype: "",
  subtypeData: {},
  transactionType: "",
  furnishingStatus: "",
  budgetMin: "",
  budgetMax: "",
  areaMin: "",
  areaMax: "",
  areaUnit: "SQ_FT",
  commercial: {
    seats: "",
    cabins: "",
    conferenceRooms: "",
    conferenceSeats: "",
    parkingAvailable: false,
    pantry: false,
    receptionArea: false,
    waitingArea: false,
    cafeteria: false,
    serverRoom: false,
    storageRoom: false,
    breakoutArea: false,
    liftAvailable: false,
    powerBackup: false,
    centralAC: false,
    fireSafety: false,
    readyToMove: false,
    underConstruction: false,
  },
  residential: {
    bhkType: "",
    floor: "",
    amenities: {
      lift: false,
      security: false,
      gym: false,
      swimmingPool: false,
      clubhouse: false,
      powerBackup: false,
      parking: false,
      studyRoom: false,
      servantRoom: false,
      modularKitchen: false,
      electricityBackup: false,
      gasPipeline: false,
    },
  },
});

const toRequirementDraftText = (value) => {
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

const toPreferredLocationsList = (value) => {
  const source = Array.isArray(value)
    ? value
    : String(value || "").split(/[\n,]+/);

  const seen = new Set();
  return source
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .map((item) => item.slice(0, 120))
    .filter((item) => {
      const key = item.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 20);
};

/*
 * A coworking enquiry, read off a lead and written back.
 *
 * Cabins are a list of seat counts, one entry per cabin, because a client
 * commonly takes a four-seater and a six-seater together - a single size times
 * a count could not express that. Zero-seat entries are dropped rather than
 * kept, so a half-filled row cannot travel back to the server.
 */
const toCoworkingDraft = (coworking = {}) => ({
  cabins: (Array.isArray(coworking?.cabins) ? coworking.cabins : [])
    .map((cabin) => ({ seats: Number(cabin?.seats) || 0 }))
    .filter((cabin) => cabin.seats > 0),
  workstations: coworking?.workstations ?? null,
  depositMonths: coworking?.depositMonths ?? null,
  agreedRent: coworking?.agreedRent ?? null,
  noticePeriodMonths: coworking?.noticePeriodMonths ?? null,
  lockInMonths: coworking?.lockInMonths ?? null,
});

const toCoworkingPayload = (draft = {}) => ({
  cabins: (Array.isArray(draft?.cabins) ? draft.cabins : [])
    .map((cabin) => ({ seats: toAmountNumber(cabin?.seats) }))
    .filter((cabin) => cabin.seats !== null && cabin.seats > 0),
  workstations: toAmountNumber(draft?.workstations),
  depositMonths: toAmountNumber(draft?.depositMonths),
  agreedRent: toAmountNumber(draft?.agreedRent),
  noticePeriodMonths: toAmountNumber(draft?.noticePeriodMonths),
  lockInMonths: toAmountNumber(draft?.lockInMonths),
});

const mapLeadRequirementsToDraft = (requirements = {}) => {
  const base = createDefaultLeadRequirementsDraft();
  const commercial = requirements?.commercial || {};
  const residential = requirements?.residential || {};
  const amenities = residential?.amenities || {};

  return {
    inventoryType: toRequirementDraftText(requirements?.inventoryType).toUpperCase(),
    propertySubtype: toRequirementDraftText(requirements?.propertySubtype).toUpperCase(),
    subtypeData: requirements?.subtypeData && typeof requirements.subtypeData === "object"
      ? { ...requirements.subtypeData }
      : {},
    transactionType: toRequirementDraftText(requirements?.transactionType).toUpperCase(),
    furnishingStatus: toRequirementDraftText(requirements?.furnishingStatus).toUpperCase(),
    budgetMin: toRequirementDraftText(requirements?.budgetMin),
    budgetMax: toRequirementDraftText(requirements?.budgetMax),
    areaMin: "",
    areaMax: "",
    areaUnit: base.areaUnit,
    coworking: toCoworkingDraft(requirements?.coworking),
    commercial: {
      seats: toRequirementDraftText(commercial?.seats),
      cabins: toRequirementDraftText(commercial?.cabins),
      conferenceRooms: toRequirementDraftText(commercial?.conferenceRooms),
      conferenceSeats: toRequirementDraftText(commercial?.conferenceSeats),
      parkingAvailable: Boolean(commercial?.parkingAvailable),
      pantry: Boolean(commercial?.pantry),
      receptionArea: Boolean(commercial?.receptionArea),
      waitingArea: Boolean(commercial?.waitingArea),
      cafeteria: Boolean(commercial?.cafeteria),
      serverRoom: Boolean(commercial?.serverRoom),
      storageRoom: Boolean(commercial?.storageRoom),
      breakoutArea: Boolean(commercial?.breakoutArea),
      liftAvailable: Boolean(commercial?.liftAvailable),
      powerBackup: Boolean(commercial?.powerBackup),
      centralAC: Boolean(commercial?.centralAC),
      fireSafety: Boolean(commercial?.fireSafety),
      readyToMove: Boolean(commercial?.readyToMove),
      underConstruction: Boolean(commercial?.underConstruction),
    },
    residential: {
      bhkType: toRequirementDraftText(residential?.bhkType).toUpperCase(),
      floor: toRequirementDraftText(residential?.floor),
      amenities: {
        lift: Boolean(amenities?.lift),
        security: Boolean(amenities?.security),
        gym: Boolean(amenities?.gym),
        swimmingPool: Boolean(amenities?.swimmingPool),
        clubhouse: Boolean(amenities?.clubhouse),
        powerBackup: Boolean(amenities?.powerBackup),
        parking: Boolean(amenities?.parking),
        studyRoom: Boolean(amenities?.studyRoom),
        servantRoom: Boolean(amenities?.servantRoom),
        modularKitchen: Boolean(amenities?.modularKitchen),
        electricityBackup: Boolean(amenities?.electricityBackup),
        gasPipeline: Boolean(amenities?.gasPipeline),
      },
    },
  };
};

const sanitizeRequirementSubtypeData = (subtypeData = {}) => {
  if (!subtypeData || typeof subtypeData !== "object") return {};
  return Object.fromEntries(
    Object.entries(subtypeData).filter(([, value]) => value !== CUSTOM_NUMBER_OPTION_VALUE),
  );
};

// Coworking has no furnishing choice (it always comes furnished), so a value
// left over from another inventory type is never saved for it.
const requirementFurnishing = (inventoryType, furnishingStatus) => (
  String(inventoryType || "").trim().toUpperCase() === "COWORKING"
    ? ""
    : String(furnishingStatus || "").trim().toUpperCase()
);

const buildLeadRequirementsPayloadFromDraft = (draft = {}) => {
  const propertySubtype = String(draft?.propertySubtype || "").trim().toUpperCase();
  const payload = {
    inventoryType: String(draft?.inventoryType || "").trim().toUpperCase(),
    propertySubtype,
    subtypeData: sanitizeRequirementSubtypeData(draft?.subtypeData),
    transactionType: toLeadDealType(draft?.transactionType, draft?.inventoryType, propertySubtype),
    furnishingStatus: requirementFurnishing(draft?.inventoryType, draft?.furnishingStatus),
    budgetMin: toAmountNumber(draft?.budgetMin),
    budgetMax: toAmountNumber(draft?.budgetMax),
    areaMin: null,
    areaMax: null,
    areaUnit: null,
  };

  if (payload.inventoryType === "COWORKING") {
    payload.coworking = toCoworkingPayload(draft?.coworking);
    return payload;
  }

  if (propertySubtype) return payload;

  payload.commercial = {
    seats: toAmountNumber(draft?.commercial?.seats),
    cabins: toAmountNumber(draft?.commercial?.cabins),
    conferenceRooms: toAmountNumber(draft?.commercial?.conferenceRooms),
    conferenceSeats: toAmountNumber(draft?.commercial?.conferenceSeats),
    parkingAvailable: Boolean(draft?.commercial?.parkingAvailable),
    pantry: Boolean(draft?.commercial?.pantry),
    receptionArea: Boolean(draft?.commercial?.receptionArea),
    waitingArea: Boolean(draft?.commercial?.waitingArea),
    cafeteria: Boolean(draft?.commercial?.cafeteria),
    serverRoom: Boolean(draft?.commercial?.serverRoom),
    storageRoom: Boolean(draft?.commercial?.storageRoom),
    breakoutArea: Boolean(draft?.commercial?.breakoutArea),
    liftAvailable: Boolean(draft?.commercial?.liftAvailable),
    powerBackup: Boolean(draft?.commercial?.powerBackup),
    centralAC: Boolean(draft?.commercial?.centralAC),
    fireSafety: Boolean(draft?.commercial?.fireSafety),
    readyToMove: Boolean(draft?.commercial?.readyToMove),
    underConstruction: Boolean(draft?.commercial?.underConstruction),
  };
  payload.residential = {
    bhkType: String(draft?.residential?.bhkType || "").trim().toUpperCase(),
    floor: toAmountNumber(draft?.residential?.floor),
    amenities: {
      lift: Boolean(draft?.residential?.amenities?.lift),
      security: Boolean(draft?.residential?.amenities?.security),
      gym: Boolean(draft?.residential?.amenities?.gym),
      swimmingPool: Boolean(draft?.residential?.amenities?.swimmingPool),
      clubhouse: Boolean(draft?.residential?.amenities?.clubhouse),
      powerBackup: Boolean(draft?.residential?.amenities?.powerBackup),
      parking: Boolean(draft?.residential?.amenities?.parking),
      studyRoom: Boolean(draft?.residential?.amenities?.studyRoom),
      servantRoom: Boolean(draft?.residential?.amenities?.servantRoom),
      modularKitchen: Boolean(draft?.residential?.amenities?.modularKitchen),
      electricityBackup: Boolean(draft?.residential?.amenities?.electricityBackup),
      gasPipeline: Boolean(draft?.residential?.amenities?.gasPipeline),
    },
  };
  return payload;
};

const getInventoryLeadLabel = (inventoryLike = {}) => {
  const propertyId = String(inventoryLike?.propertyId || "").trim();
  const title = [inventoryLike?.projectName, inventoryLike?.towerName, inventoryLike?.unitNumber]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join(" - ");

  if (propertyId && title) return `${propertyId} - ${title}`;
  if (propertyId) return propertyId;
  return title;
};

const getInventoryLeadCity = (inventoryLike = {}) =>
  String(inventoryLike?.city || inventoryLike?.location || "").trim();

const getStoredUserRoleType = () => {
  try {
    const parsedUser = JSON.parse(localStorage.getItem("user") || "{}");
    const normalized = String(parsedUser?.roleType || "").trim().toUpperCase();
    return ["RESIDENTIAL", "BOTH", "COWORKING"].includes(normalized) ? normalized : "COMMERCIAL";
  } catch {
    return "COMMERCIAL";
  }
};

/*
 * Open the form on the category the user actually works in. Anything else is
 * rejected by the server for a single-category user, so defaulting a coworking
 * executive to COMMERCIAL would have made every lead they filed fail.
 */
const getDefaultFormDataForRoleType = () => {
  const roleType = getStoredUserRoleType();
  return {
    ...defaultFormData,
    requirementsInventoryType: ["RESIDENTIAL", "COWORKING"].includes(roleType) ? roleType : "COMMERCIAL",
  };
};

const getInventoryLeadSearchText = (inventoryLike = {}) => {
  const commercialLayout = inventoryLike?.commercialDetails?.officeLayout || {};
  const residentialDetails = inventoryLike?.residentialDetails || {};
  return [
    getInventoryLeadLabel(inventoryLike),
    inventoryLike?.location,
    inventoryLike?.city,
    inventoryLike?.area,
    inventoryLike?.pincode,
    inventoryLike?.inventoryType,
    inventoryLike?.furnishingStatus,
    inventoryLike?.type,
    inventoryLike?.category,
    residentialDetails?.propertyType,
    residentialDetails?.bhkType,
    inventoryLike?.commercialDetails?.officeType,
    commercialLayout?.totalCabins,
    commercialLayout?.workstations,
    commercialLayout?.seats,
    inventoryLike?.totalArea,
    inventoryLike?.carpetArea,
    inventoryLike?.builtUpArea,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join(" ");
};

/**
 * Deal type the lead can actually hold: Rent only for homes (not plots),
 * commercial rentals are a Lease, and coworking is never a purchase.
 */
const toLeadDealType = (value, inventoryType, propertySubtype) => {
  const dealType = toRequirementTransactionType(value);
  const type = String(inventoryType || "").trim().toUpperCase();
  const subtype = String(propertySubtype || "").trim().toUpperCase();
  if (dealType === "RENT" && !(type === "RESIDENTIAL" && subtype !== "PLOT")) return "LEASE";
  if (dealType === "SALE" && type === "COWORKING") return "LEASE";
  return dealType;
};

const LEAD_PHONE_ERROR = "Enter a valid phone number: a 10-digit mobile, or country code + number";

/** Same rule as the server: 10-digit Indian number (+91 / 0 allowed) or country code + number, max 15 digits. */
const isValidLeadPhone = (value) => {
  const raw = String(value || "").trim();
  if (!raw || !/^[0-9+().\-\s]+$/.test(raw)) return false;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits.length >= 10 && digits.length <= 15;
};

const toRequirementTransactionType = (value) => {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === "RENT") return "RENT";
  if (normalized === "LEASE") return "LEASE";
  if (normalized === "SALE") return "SALE";
  return "";
};

const validateLeadRequirementDraft = ({
  inventoryType,
  propertySubtype,
  budgetMin,
  budgetMax,
  subtypeData,
} = {}) => {
  const parsedBudgetMin = toAmountNumber(budgetMin);
  const parsedBudgetMax = toAmountNumber(budgetMax);
  const isPlotRequirement = String(propertySubtype || "").trim().toUpperCase() === "PLOT";

  const numericChecks = [
    [isPlotRequirement ? "Budget Range minimum" : "Budget Min", parsedBudgetMin],
    [isPlotRequirement ? "Budget Range maximum" : "Budget Max", parsedBudgetMax],
  ];

  for (const [label, value] of numericChecks) {
    if (value !== null && value < 0) return `${label} cannot be negative`;
  }
  if (parsedBudgetMin !== null && parsedBudgetMax !== null && parsedBudgetMin > parsedBudgetMax) {
    return isPlotRequirement
      ? "Budget Range minimum cannot be greater than maximum"
      : "Budget Min cannot be greater than Budget Max";
  }

  const subtypeConfig = getPropertySubtypeConfig(inventoryType, propertySubtype);
  if (!subtypeConfig) return "";

  for (const field of subtypeConfig.fields || []) {
    const value = subtypeData?.[field.key];
    if (field.type === "number") {
      const numericValue = toAmountNumber(value);
      if (numericValue !== null && numericValue < 0) {
        return `${field.label} cannot be negative`;
      }
    }
    if (field.required && String(value || "").trim() === "") {
      return `${field.label} is required`;
    }
  }

  return "";
};

const hasLeadRequirements = (formData = {}) => {
  const textFields = [
    formData.requirementsInventoryType,
    formData.requirementsPropertySubtype,
    formData.requirementsTransactionType,
    formData.requirementsFurnishingStatus,
    formData.requirementsBudgetMin,
    formData.requirementsBudgetMax,
    formData.requirementsCommercialSeats,
    formData.requirementsCommercialCabins,
    formData.requirementsCommercialConferenceRooms,
    formData.requirementsCommercialConferenceSeats,
    formData.requirementsResidentialBhkType,
    formData.requirementsResidentialFloor,
    ...Object.values(formData.requirementsSubtypeData || {}),
  ];

  if (textFields.some((value) => String(value || "").trim() !== "")) {
    return true;
  }

  return [
    formData.requirementsCommercialParkingAvailable,
    formData.requirementsCommercialPantry,
    formData.requirementsCommercialReceptionArea,
    formData.requirementsCommercialWaitingArea,
    formData.requirementsCommercialCafeteria,
    formData.requirementsCommercialServerRoom,
    formData.requirementsCommercialStorageRoom,
    formData.requirementsCommercialBreakoutArea,
    formData.requirementsCommercialLiftAvailable,
    formData.requirementsCommercialPowerBackup,
    formData.requirementsCommercialCentralAC,
    formData.requirementsCommercialFireSafety,
    formData.requirementsCommercialReadyToMove,
    formData.requirementsCommercialUnderConstruction,
    formData.requirementsResidentialAmenityLift,
    formData.requirementsResidentialAmenitySecurity,
    formData.requirementsResidentialAmenityGym,
    formData.requirementsResidentialAmenitySwimmingPool,
    formData.requirementsResidentialAmenityClubhouse,
    formData.requirementsResidentialAmenityPowerBackup,
    formData.requirementsResidentialAmenityParking,
    formData.requirementsResidentialAmenityStudyRoom,
    formData.requirementsResidentialAmenityServantRoom,
    formData.requirementsResidentialAmenityModularKitchen,
    formData.requirementsResidentialAmenityElectricityBackup,
    formData.requirementsResidentialAmenityGasPipeline,
  ].some(Boolean);
};

const toObjectIdString = (value) => {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object" && value._id) return String(value._id);
  return String(value);
};

const mapLeadToFormData = (lead = {}) => {
  const requirements = mapLeadRequirementsToDraft(lead?.requirements || {});
  const primaryInventoryId = toObjectIdString(lead?.inventoryId);
  const relatedInventoryIds = [
    ...new Set(
      [
        primaryInventoryId,
        ...(Array.isArray(lead?.relatedInventoryIds) ? lead.relatedInventoryIds : []),
      ]
        .map(toObjectIdString)
        .filter(Boolean),
    ),
  ];
  const siteLat = toCoordinateNumber(lead?.siteLocation?.lat);
  const siteLng = toCoordinateNumber(lead?.siteLocation?.lng);

  return {
    ...defaultFormData,
    inventoryId: primaryInventoryId,
    relatedInventoryIds,
    name: String(lead?.name || ""),
    phone: String(lead?.phone || ""),
    email: String(lead?.email || ""),
    city: String(lead?.city || ""),
    preferredLocations: Array.isArray(lead?.preferredLocations)
      ? lead.preferredLocations.join(", ")
      : "",
    projectInterested: String(lead?.projectInterested || ""),
    clientProfession: String(lead?.clientProfession || ""),
    company: String(lead?.company || ""),
    sourceChannel: String(lead?.sourceChannel || ""),
    referredBroker: lead?.referredByBrokerId?._id
      ? { _id: lead.referredByBrokerId._id, name: lead.referredByBrokerId.name || "Broker", phone: "" }
      : null,
    requirementsCoworking: toCoworkingDraft(lead?.requirements?.coworking),
    siteLat: siteLat === null ? "" : String(siteLat),
    siteLng: siteLng === null ? "" : String(siteLng),
    requirementsInventoryType: requirements.inventoryType,
    requirementsPropertySubtype: requirements.propertySubtype,
    requirementsSubtypeData: requirements.subtypeData || {},
    requirementsTransactionType: requirements.transactionType,
    requirementsFurnishingStatus: requirements.furnishingStatus,
    requirementsBudgetMin: requirements.budgetMin,
    requirementsBudgetMax: requirements.budgetMax,
    requirementsAreaMin: requirements.areaMin,
    requirementsAreaMax: requirements.areaMax,
    requirementsAreaUnit: requirements.areaUnit || "SQ_FT",
    requirementsCommercialSeats: requirements.commercial?.seats || "",
    requirementsCommercialCabins: requirements.commercial?.cabins || "",
    requirementsCommercialConferenceRooms: requirements.commercial?.conferenceRooms || "",
    requirementsCommercialConferenceSeats: requirements.commercial?.conferenceSeats || "",
    requirementsCommercialParkingAvailable: Boolean(requirements.commercial?.parkingAvailable),
    requirementsCommercialPantry: Boolean(requirements.commercial?.pantry),
    requirementsCommercialReceptionArea: Boolean(requirements.commercial?.receptionArea),
    requirementsCommercialWaitingArea: Boolean(requirements.commercial?.waitingArea),
    requirementsCommercialCafeteria: Boolean(requirements.commercial?.cafeteria),
    requirementsCommercialServerRoom: Boolean(requirements.commercial?.serverRoom),
    requirementsCommercialStorageRoom: Boolean(requirements.commercial?.storageRoom),
    requirementsCommercialBreakoutArea: Boolean(requirements.commercial?.breakoutArea),
    requirementsCommercialLiftAvailable: Boolean(requirements.commercial?.liftAvailable),
    requirementsCommercialPowerBackup: Boolean(requirements.commercial?.powerBackup),
    requirementsCommercialCentralAC: Boolean(requirements.commercial?.centralAC),
    requirementsCommercialFireSafety: Boolean(requirements.commercial?.fireSafety),
    requirementsCommercialReadyToMove: Boolean(requirements.commercial?.readyToMove),
    requirementsCommercialUnderConstruction: Boolean(requirements.commercial?.underConstruction),
    requirementsResidentialBhkType: requirements.residential?.bhkType || "",
    requirementsResidentialFloor: requirements.residential?.floor || "",
    requirementsResidentialAmenityLift: Boolean(requirements.residential?.amenities?.lift),
    requirementsResidentialAmenitySecurity: Boolean(requirements.residential?.amenities?.security),
    requirementsResidentialAmenityGym: Boolean(requirements.residential?.amenities?.gym),
    requirementsResidentialAmenitySwimmingPool: Boolean(requirements.residential?.amenities?.swimmingPool),
    requirementsResidentialAmenityClubhouse: Boolean(requirements.residential?.amenities?.clubhouse),
    requirementsResidentialAmenityPowerBackup: Boolean(requirements.residential?.amenities?.powerBackup),
    requirementsResidentialAmenityParking: Boolean(requirements.residential?.amenities?.parking),
    requirementsResidentialAmenityStudyRoom: Boolean(requirements.residential?.amenities?.studyRoom),
    requirementsResidentialAmenityServantRoom: Boolean(requirements.residential?.amenities?.servantRoom),
    requirementsResidentialAmenityModularKitchen: Boolean(requirements.residential?.amenities?.modularKitchen),
    requirementsResidentialAmenityElectricityBackup: Boolean(requirements.residential?.amenities?.electricityBackup),
    requirementsResidentialAmenityGasPipeline: Boolean(requirements.residential?.amenities?.gasPipeline),
  };
};

const sanitizeClosureDocument = (value = {}) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const url = String(value.url || value.secure_url || "").trim();
  if (!url) return null;

  const mimeType = String(value.mimeType || value.type || "").trim();
  const normalizedKind = String(value.kind || "").trim().toLowerCase();
  const derivedKind = mimeType.startsWith("image/")
    ? "image"
    : mimeType === "application/pdf"
      ? "pdf"
      : "file";

  return {
    url: url.slice(0, 2048),
    kind: ["image", "pdf", "file"].includes(normalizedKind) ? normalizedKind : derivedKind,
    mimeType: mimeType.slice(0, 120),
    name: String(value.name || value.original_filename || "").trim().slice(0, 180),
    size: Math.max(0, Math.round(Number(value.size) || 0)),
    uploadedAt: value.uploadedAt || new Date().toISOString(),
    uploadedBy: value.uploadedBy || null,
  };
};

const sanitizeClosureDocumentList = (value) => {
  if (!Array.isArray(value)) return [];

  const dedupe = new Set();
  const rows = [];

  value.forEach((item) => {
    const doc = sanitizeClosureDocument(item);
    if (!doc || dedupe.has(doc.url)) return;
    dedupe.add(doc.url);
    rows.push(doc);
  });

  return rows.slice(0, MAX_CLOSURE_DOCUMENTS);
};

const getLeadRelatedInventories = (lead = {}) => {
  const merged = [];
  const seen = new Set();
  const pushUnique = (value) => {
    const id = toObjectIdString(value);
    if (!id || seen.has(id)) return;
    seen.add(id);
    merged.push(value);
  };

  pushUnique(lead?.inventoryId);
  if (Array.isArray(lead?.relatedInventoryIds)) {
    lead.relatedInventoryIds.forEach((row) => pushUnique(row));
  }

  return merged;
};


const getStatusLabel = (status) =>
  String(status || "")
    .toLowerCase()
    .split("_")
    .map((chunk) => chunk.charAt(0).toUpperCase() + chunk.slice(1))
    .join(" ")
    .replace(/^Npc\b/, "NPC");

const getDateMs = (value) => {
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const toDateTimeInput = (dateValue) => {
  if (!dateValue) return "";
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return "";

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");

  return `${year}-${month}-${day}T${hours}:${minutes}`;
};

const formatDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString([], {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const toCoordinateNumber = (value) => {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "string" && value.trim() === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toAmountNumber = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/*
 * The coworking half of a lead payload.
 *
 * Shared because this file builds the lead payload in two places - the add
 * modal and buildLeadFormPayload - and a coworking enquiry saved from one but
 * not the other would lose its cabins depending on which button was pressed.
 *
 * Cabins are sent as a list of seat counts, one entry per cabin: a client
 * commonly takes a four-seater and a six-seater together, which a single size
 * multiplied by a count could not express.
 */
const applyCoworkingLeadFields = (payload, formData = {}) => {
  payload.company = String(formData.company || "").trim();
  payload.sourceChannel = String(formData.sourceChannel || "").trim().toUpperCase();
  // Requirements 16 Oct 2026 (6.4): a broker referral names the broker.
  payload.referredByBrokerId = payload.sourceChannel === "BROKER" ? formData.referredBroker?._id || null : null;

  if (!payload.requirements || payload.requirements.inventoryType !== "COWORKING") return payload;

  payload.requirements.coworking = toCoworkingPayload(formData.requirementsCoworking);

  // Coworking has no property subtype, so the blank-subtype branch above would
  // otherwise attach empty commercial and residential blobs to the enquiry.
  delete payload.requirements.commercial;
  delete payload.requirements.residential;
  return payload;
};

const buildLeadFormPayload = (formData = {}) => {
  const payload = {
    name: String(formData.name || "").trim(),
    phone: String(formData.phone || "").trim(),
    email: String(formData.email || "").trim(),
    city: String(formData.city || "").trim(),
    preferredLocations: toPreferredLocationsList(formData.preferredLocations),
    projectInterested: String(formData.projectInterested || "").trim(),
    clientProfession: String(formData.clientProfession || "").trim(),
  };

  const parsedSiteLat = toCoordinateNumber(formData.siteLat);
  const parsedSiteLng = toCoordinateNumber(formData.siteLng);
  const hasAnySiteCoordinate = parsedSiteLat !== null || parsedSiteLng !== null;
  if (hasAnySiteCoordinate) {
    payload.siteLocation = {
      lat: parsedSiteLat,
      lng: parsedSiteLng,
      radiusMeters: SITE_VISIT_RADIUS_METERS,
    };
  }

  if (hasLeadRequirements(formData)) {
    const propertySubtype = String(formData.requirementsPropertySubtype || "").trim().toUpperCase();
    payload.requirements = {
      inventoryType: String(formData.requirementsInventoryType || "").trim().toUpperCase(),
      propertySubtype,
      subtypeData: sanitizeRequirementSubtypeData(formData.requirementsSubtypeData),
      transactionType: toLeadDealType(formData.requirementsTransactionType, formData.requirementsInventoryType, propertySubtype),
      furnishingStatus: requirementFurnishing(formData.requirementsInventoryType, formData.requirementsFurnishingStatus),
      budgetMin: toAmountNumber(formData.requirementsBudgetMin),
      budgetMax: toAmountNumber(formData.requirementsBudgetMax),
      areaMin: null,
      areaMax: null,
      areaUnit: null,
    };

    if (!propertySubtype) {
      payload.requirements.commercial = {
        seats: toAmountNumber(formData.requirementsCommercialSeats),
        cabins: toAmountNumber(formData.requirementsCommercialCabins),
        conferenceRooms: toAmountNumber(formData.requirementsCommercialConferenceRooms),
        conferenceSeats: toAmountNumber(formData.requirementsCommercialConferenceSeats),
        parkingAvailable: Boolean(formData.requirementsCommercialParkingAvailable),
        pantry: Boolean(formData.requirementsCommercialPantry),
        receptionArea: Boolean(formData.requirementsCommercialReceptionArea),
        waitingArea: Boolean(formData.requirementsCommercialWaitingArea),
        cafeteria: Boolean(formData.requirementsCommercialCafeteria),
        serverRoom: Boolean(formData.requirementsCommercialServerRoom),
        storageRoom: Boolean(formData.requirementsCommercialStorageRoom),
        breakoutArea: Boolean(formData.requirementsCommercialBreakoutArea),
        liftAvailable: Boolean(formData.requirementsCommercialLiftAvailable),
        powerBackup: Boolean(formData.requirementsCommercialPowerBackup),
        centralAC: Boolean(formData.requirementsCommercialCentralAC),
        fireSafety: Boolean(formData.requirementsCommercialFireSafety),
        readyToMove: Boolean(formData.requirementsCommercialReadyToMove),
        underConstruction: Boolean(formData.requirementsCommercialUnderConstruction),
      };
      payload.requirements.residential = {
        bhkType: String(formData.requirementsResidentialBhkType || "").trim().toUpperCase(),
        floor: toAmountNumber(formData.requirementsResidentialFloor),
        amenities: {
          lift: Boolean(formData.requirementsResidentialAmenityLift),
          security: Boolean(formData.requirementsResidentialAmenitySecurity),
          gym: Boolean(formData.requirementsResidentialAmenityGym),
          swimmingPool: Boolean(formData.requirementsResidentialAmenitySwimmingPool),
          clubhouse: Boolean(formData.requirementsResidentialAmenityClubhouse),
          powerBackup: Boolean(formData.requirementsResidentialAmenityPowerBackup),
          parking: Boolean(formData.requirementsResidentialAmenityParking),
          studyRoom: Boolean(formData.requirementsResidentialAmenityStudyRoom),
          servantRoom: Boolean(formData.requirementsResidentialAmenityServantRoom),
          modularKitchen: Boolean(formData.requirementsResidentialAmenityModularKitchen),
          electricityBackup: Boolean(formData.requirementsResidentialAmenityElectricityBackup),
          gasPipeline: Boolean(formData.requirementsResidentialAmenityGasPipeline),
        },
      };
    }
  }

  applyCoworkingLeadFields(payload, formData);

  return {
    payload,
    parsedSiteLat,
    parsedSiteLng,
    hasAnySiteCoordinate,
  };
};

const toInventoryApiStatus = (value) => {
  const normalized = String(value || "").trim();
  if (!normalized) return "Available";
  if (normalized === "Reserved") return "Blocked";
  return normalized;
};

const toInventoryStatusLabel = (value) => {
  const normalized = toInventoryApiStatus(value);
  if (normalized === "Blocked") return "Reserved";
  return normalized;
};

const normalizePhoneDigits = (value) =>
  String(value || "").replace(/\D/g, "");

const getDialerHref = (phone) => {
  const digits = normalizePhoneDigits(phone);
  return digits ? `tel:${digits}` : "";
};

const getWhatsAppHref = (phone) => {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return "";

  const waNumber = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${waNumber}`;
};

const getMailHref = (email) => {
  const trimmed = String(email || "").trim();
  return trimmed ? `mailto:${trimmed}` : "";
};

const getMapsHref = (city) => {
  const trimmed = String(city || "").trim();
  return trimmed
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
    : "";
};

/*
 * Bulk delete and bulk transfer send one request per lead. If the server's
 * per-user write limit is reached part way, wait the time it asks for
 * (Retry-After) and carry on, instead of failing the rest of the selection.
 */
const waitMs = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const runWithRateLimitRetry = async (action, onWait) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await action();
    } catch (requestError) {
      if (requestError?.response?.status !== 429 || attempt >= 4) throw requestError;
      const retryAfter = Number.parseInt(requestError.response.headers?.["retry-after"], 10);
      const seconds = Math.min(Math.max(Number.isFinite(retryAfter) ? retryAfter : 15, 1), 60);
      onWait?.(seconds);
      await waitMs(seconds * 1000);
    }
  }
};

const normalizeCsvHeader = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_/-]+/g, "");

const BULK_LEAD_SHEET_TYPES = {
  COMMERCIAL: "COMMERCIAL",
  RESIDENTIAL: "RESIDENTIAL",
  COWORKING: "COWORKING",
};

const DEFAULT_BULK_LEAD_SHEET_TYPE = BULK_LEAD_SHEET_TYPES.COMMERCIAL;

const normalizeBulkCellText = (value) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).trim();
};

const normalizeBulkPhone = (value) => {
  const raw = normalizeBulkCellText(value);
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return digits.slice(-10);
};

const normalizeBulkAmount = (value) => {
  const raw = normalizeBulkCellText(value);
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const numeric = Number.parseFloat(raw.replace(/,/g, "").replace(/[^\d.]/g, ""));
  if (!Number.isFinite(numeric)) return null;
  if (/\blac\b|\blakh\b|\bl\b/.test(lower)) return Math.round(numeric * 100000);
  if (/\bk\b/.test(lower)) return Math.round(numeric * 1000);
  return Math.round(numeric);
};

const normalizeBulkNumber = (value) => {
  const raw = normalizeBulkCellText(value);
  if (!raw) return null;
  const numeric = Number.parseFloat(raw.replace(/,/g, "").replace(/[^\d.]/g, ""));
  return Number.isFinite(numeric) ? numeric : null;
};

const normalizeBulkBoolean = (value) => {
  const raw = normalizeBulkCellText(value).toLowerCase();
  if (!raw) return false;
  return ["yes", "y", "true", "1", "available", "required", "required hai", "hai"].includes(raw);
};

const normalizeBulkDate = (value) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  const raw = normalizeBulkCellText(value);
  if (!raw) return "";

  const dateMatch = raw.replace(/\s+/g, "").match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (dateMatch) {
    const day = Number.parseInt(dateMatch[1], 10);
    const month = Number.parseInt(dateMatch[2], 10) - 1;
    const rawYear = Number.parseInt(dateMatch[3], 10);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    const parsed = new Date(year, month, day, 12);
    if (
      parsed.getFullYear() === year
      && parsed.getMonth() === month
      && parsed.getDate() === day
    ) {
      return parsed.toISOString();
    }
  }

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
};

const normalizeBulkTransactionType = (value) => {
  const normalized = normalizeBulkCellText(value).toLowerCase();
  if (!normalized) return "";
  if (/\blease\b/.test(normalized)) return "LEASE";
  if (/\brent\b/.test(normalized)) return "RENT";
  if (/\b(purchase|sale|buy|sell)\b/.test(normalized)) return "SALE";
  return "";
};

const resolveLeadCsvHeaderKey = (rawHeader) => {
  const normalized = normalizeCsvHeader(rawHeader);
  if (!normalized) return "";

  if (["name", "leadname", "fullname", "clientname"].includes(normalized)) return "name";
  if (["phone", "mobile", "mobileno", "phonenumber", "number", "contact"].includes(normalized)) return "phone";
  if (["email", "emailid"].includes(normalized)) return "email";
  if (["city", "location"].includes(normalized)) return "city";
  if (["project", "projectinterested", "interestedproject"].includes(normalized)) {
    return "projectInterested";
  }
  if (["requirement", "requirment", "requiremnt", "requiremewnt"].includes(normalized)) return "requirement";
  if (["projectname"].includes(normalized)) return "projectName";
  if (["comment", "comments", "remark", "remarks", "feedback"].includes(normalized)) return "comment";
  if (["workprofile", "profession", "occupation", "clientprofession"].includes(normalized)) return "workProfile";
  if (["company", "companyname", "working", "business"].includes(normalized)) return "company";
  if (["status", "leadstatus", "leadstutas", "leadstutus"].includes(normalized)) return "status";
  if (["date", "leaddate"].includes(normalized)) return "date";
  if (["followup", "followupdate", "nextfollowup"].includes(normalized)) return "followUp";
  if (["followup1", "followupdate1", "1stfollowup", "firstfollowup"].includes(normalized)) return "followUp1";
  if (["followup2", "followupdate2", "2ndfollowup", "secondfollowup"].includes(normalized)) return "followUp2";
  if (["followup3", "followupdate3", "3rdfollowup", "thirdfollowup"].includes(normalized)) return "followUp3";
  if (["photovideo", "photosvideos", "photo", "photos", "video", "videos", "photovideoshared"].includes(normalized)) return "photoVideo";
  if (["callupdate", "callstatus"].includes(normalized)) return "callUpdate";
  if (["propertytype", "type"].includes(normalized)) return "propertyType";
  if (["bhk", "bhktype", "bedroom", "bedrooms", "configuration"].includes(normalized)) return "bhkType";
  if (["floor", "floornumber"].includes(normalized)) return "floor";
  if (["amenities", "amenity"].includes(normalized)) return "amenities";
  if (["lift", "elevator"].includes(normalized)) return "lift";
  if (["security"].includes(normalized)) return "security";
  if (["gym"].includes(normalized)) return "gym";
  if (["swimmingpool", "pool"].includes(normalized)) return "swimmingPool";
  if (["clubhouse", "club"].includes(normalized)) return "clubhouse";
  if (["powerbackup", "electricitybackup", "backup"].includes(normalized)) return "powerBackup";
  if (["parking", "carparking"].includes(normalized)) return "parking";
  if (["studyroom", "study"].includes(normalized)) return "studyRoom";
  if (["servantroom", "servant"].includes(normalized)) return "servantRoom";
  if (["modularkitchen", "kitchen"].includes(normalized)) return "modularKitchen";
  if (["gaspipeline", "gas"].includes(normalized)) return "gasPipeline";
  if (["seats", "seat", "workstations", "workstation"].includes(normalized)) return "seats";
  if (["cabins", "cabin", "privatecabins"].includes(normalized)) return "cabins";
  if (["conferencerooms", "meetingrooms", "meetingroom"].includes(normalized)) return "conferenceRooms";
  if (["conferenceseats", "meetingseats"].includes(normalized)) return "conferenceSeats";
  if (["pantry"].includes(normalized)) return "pantry";
  if (["reception", "receptionarea"].includes(normalized)) return "receptionArea";
  if (["waiting", "waitingarea"].includes(normalized)) return "waitingArea";
  if (["cafeteria", "cafe"].includes(normalized)) return "cafeteria";
  if (["serverroom", "server"].includes(normalized)) return "serverRoom";
  if (["storageroom", "storage"].includes(normalized)) return "storageRoom";
  if (["breakoutarea", "breakout"].includes(normalized)) return "breakoutArea";
  if (["centralac", "ac"].includes(normalized)) return "centralAC";
  if (["firesafety", "fire"].includes(normalized)) return "fireSafety";
  if (["readytomove", "ready"].includes(normalized)) return "readyToMove";
  if (["underconstruction", "construction"].includes(normalized)) return "underConstruction";
  if (["budget"].includes(normalized)) return "budget";
  if (["visit", "visitupdate"].includes(normalized)) return "visit";
  if (["handle", "handledby", "owner"].includes(normalized)) return "handle";
  if (["optionshare", "optionsshared", "optionsshare"].includes(normalized)) return "optionShare";
  if (["timeline", "timeLine"].includes(normalized)) return "timeline";
  if (["leadsource", "source"].includes(normalized)) return "source";
  if (["inventoryid", "propertyid", "unitid", "assetid"].includes(normalized)) {
    return "inventoryId";
  }
  if (["sitelat", "latitude", "lat"].includes(normalized)) return "siteLat";
  if (["sitelng", "longitude", "long", "lng"].includes(normalized)) return "siteLng";
  if (["siteradiusmeters", "radiusmeters", "radius", "siteradius"].includes(normalized)) {
    return "siteRadiusMeters";
  }

  return "";
};

/*
 * Budget cells are free text in real sheets: "12000", "15k to 20k", "1.2 lakh",
 * "no budget". Returns { min, max } in rupees, or null when there is no number.
 * A suffix on the last number carries to an earlier bare one ("15 to 20k").
 */
const BULK_BUDGET_MULTIPLIERS = { k: 1000, thousand: 1000, l: 100000, lac: 100000, lakh: 100000, lakhs: 100000, cr: 10000000, crore: 10000000 };
const normalizeBulkBudgetRange = (value) => {
  const raw = normalizeBulkCellText(value).toLowerCase().replace(/,/g, "");
  if (!raw) return null;
  const parts = [...raw.matchAll(/(\d+(?:\.\d+)?)\s*(k|thousand|lakhs?|lac|l|crore|cr)?\b/g)];
  if (!parts.length) return null;
  const lastSuffix = parts[parts.length - 1][2] || "";
  const amounts = parts.map(([, num, suffix]) => {
    const multiplier = BULK_BUDGET_MULTIPLIERS[suffix || lastSuffix] || 1;
    return Math.round(Number.parseFloat(num) * multiplier);
  }).filter((amount) => Number.isFinite(amount) && amount > 0);
  if (!amounts.length) return null;
  return { min: Math.min(...amounts), max: Math.max(...amounts) };
};

/*
 * Some sheets use the NAME column as a call log - "29/7/2025\ninterested",
 * "0" - rather than a person's name. Dates and bare status words are lifted
 * out (the words still count towards the lead's status) and whatever real
 * name text is left is kept.
 */
const BULK_STATUS_WORDS = /\b(interested|intersted|interseted|notint|not\s*interested|occupied|oocupied|npc|call\s*cut|busy|switch(?:ed)?\s*off|visited|visit|closed|lost|invalid|follow\s*up|callback|call\s*back)\b/gi;
const splitBulkNameCell = (value) => {
  const raw = normalizeBulkCellText(value);
  if (!raw) return { name: "", note: "" };
  const withoutDates = raw.replace(/\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{2,4}/g, " ");
  const note = (withoutDates.match(BULK_STATUS_WORDS) || []).join(" ");
  const name = withoutDates.replace(BULK_STATUS_WORDS, " ").replace(/\s+/g, " ").trim();
  // "0", "-", "na" and similar placeholders are not names.
  if (!name || /^[\d\s.\-/]*$/.test(name) || /^(na|n\/a|nil|none|-)$/i.test(name)) return { name: "", note };
  return { name, note };
};

/*
 * Coworking requirement text -> the Lead model's coworking block:
 *   "4 seater cabin"          one cabin of 4
 *   "6 seat 1 cabin"          one cabin of 6
 *   "2 cabins 4 seater each"  two cabins of 4
 *   "5 seats" / "8 SEATS"     5 / 8 workstations (open desks)
 */
const buildBulkCoworkingRequirement = (row) => {
  const text = [row.requirement, row.projectInterested].map(normalizeBulkCellText).filter(Boolean).join(" ").toLowerCase();
  const coworking = {};
  const seatsMatch = text.match(/(\d+)\s*(?:-\s*)?(?:seater|seats?|people|persons|pax|desks?|workstations?)\b/);
  const cabinCountMatch = text.match(/(\d+)\s*(?:private\s*)?cabins?\b/);
  const seats = seatsMatch ? Number.parseInt(seatsMatch[1], 10) : null;
  const explicitSeats = normalizeBulkNumber(row.seats);
  const explicitCabins = normalizeBulkNumber(row.cabins);

  if (/\bcabins?\b/.test(text) || explicitCabins) {
    const count = Math.min(Math.max(Math.round(explicitCabins || (cabinCountMatch ? Number.parseInt(cabinCountMatch[1], 10) : 1)), 1), 20);
    const perCabin = seats || (explicitSeats ? Math.round(explicitSeats) : null);
    if (perCabin && perCabin >= 1 && perCabin <= 100) {
      coworking.cabins = Array.from({ length: count }, () => ({ seats: perCabin }));
    }
  } else if (seats || explicitSeats) {
    coworking.workstations = Math.round(seats || explicitSeats);
  }
  return coworking;
};

const resolveBulkLeadStatus = ({ sheetName = "", row = {} }) => {
  // An explicit status (the STATUS column, or a status written into the NAME
  // column) outranks words that merely appear in comments.
  const explicit = resolveBulkLeadStatusFromText([row.status, row.nameNote].map((value) => normalizeBulkCellText(value).toLowerCase()).join(" "));
  if (explicit !== "NEW") return explicit;
  return resolveBulkLeadStatusFromText([
    sheetName,
    row.status,
    row.visit,
    row.comment,
    row.callUpdate,
    row.followUp,
    row.projectInterested,
  ]
    .map((value) => normalizeBulkCellText(value).toLowerCase())
    .join(" "));
};

const resolveBulkLeadStatusFromText = (haystack = "") => {
  if (!haystack.trim()) return "NEW";
  if (/\b(close|closed|token)\b/.test(haystack)) return "CLOSED";
  if (/\b(site\s*visit\s*(scheduled|schedule)|visit\s*(scheduled|schedule))\b/.test(haystack)) return "SITE_VISIT_SCHEDULED";
  if (/\b(site\s*visit\s*(overdue|over\s*due|over\s*deu)|visit\s*(overdue|over\s*due|over\s*deu))\b/.test(haystack)) return "SITE_VISIT_OVERDUE";
  if (/\b(missing\s*in\s*action|mia)\b/.test(haystack)) return "MISSING_IN_ACTION";
  const npcCount = haystack.match(/\bnpc\s*-?\s*([123])\b/);
  if (npcCount) return `NPC_${npcCount[1]}`;
  if (/\b(npc|not\s*picking|not\s*pick|call\s*not\s*picked|no\s*answer|call\s*cut|switch(?:ed)?\s*off|not\s*reachable)\b/.test(haystack)) return "NPC_1";
  if (/\b(invalid|invaild|wrong\s*number)\b/.test(haystack)) return "INVALID";
  if (/\b(owner)\b/.test(haystack)) return "OWNER";
  if (/\b(broker)\b/.test(haystack)) return "BROKER";
  if (/\b(not\s*interested|notint|not\s*int|cna|lost|le\s*liya|already\s*taken|occupied|oocupied)\b/.test(haystack)) return "LOST";
  // Only a visit that happened - "wants a visit" / "visit plan" is still interest.
  if (/\b(visited|revisit(?:ed)?|visit\s*done|site\s*visit(?!\s*(?:plan|planned)))\b/.test(haystack)) return "SITE_VISIT";
  if (/\binterested|interest\b/.test(haystack)) return "INTERESTED";
  if (/\btransfer|contacted|follow\s*up|callback|call back\b/.test(haystack)) return "CONTACTED";
  if (/\blost|not\s*interested|notint|cna\b/.test(haystack)) return "LOST";
  return "NEW";
};

const buildBulkLeadProjectSummary = (row) => {
  const transactionType = normalizeBulkTransactionType(row.projectName);
  const projectName = normalizeBulkCellText(row.projectName);
  const parts = [
    row.projectInterested,
    row.requirement ? `Requirement: ${row.requirement}` : "",
    row.propertyType ? `Property Type: ${row.propertyType}` : "",
    projectName && !transactionType ? `Project: ${projectName}` : "",
    transactionType ? `Transaction: ${transactionType}` : "",
    row.city ? `Location: ${row.city}` : "",
    row.budget ? `Budget: ${row.budget}` : "",
    row.company ? `Company: ${row.company}` : "",
    row.photoVideo ? `Photo/Video: ${row.photoVideo}` : "",
    ...["followUp1", "followUp2", "followUp3"].map((key, index) => (row[key] && !normalizeBulkDate(row[key]) ? `Follow-up ${index + 1}: ${row[key]}` : "")),
    row.callUpdate ? `Call Update: ${row.callUpdate}` : "",
    row.comment ? `Comment: ${row.comment}` : "",
    row.visit ? `Visit: ${row.visit}` : "",
    row.handle ? `Handle: ${row.handle}` : "",
    row.optionShare ? `Option Share: ${row.optionShare}` : "",
    row.timeline ? `Timeline: ${row.timeline}` : "",
  ]
    .map(normalizeBulkCellText)
    .filter(Boolean);

  return parts.join(" | ").slice(0, 500);
};

const buildBulkLeadRequirements = (row, sheetType = DEFAULT_BULK_LEAD_SHEET_TYPE) => {
  const budgetRange = normalizeBulkBudgetRange(row.budget);
  const budget = budgetRange ? null : normalizeBulkAmount(row.budget);
  const requirementText = [
    row.projectInterested,
    row.requirement,
  ].map(normalizeBulkCellText).filter(Boolean).join(" ");
  const propertyType = normalizeBulkCellText(row.propertyType).toUpperCase();
  const transactionType = normalizeBulkTransactionType(row.projectName || row.projectInterested);
  const requirements = {};

  if (budgetRange) {
    requirements.budgetMin = budgetRange.min;
    requirements.budgetMax = budgetRange.max;
  } else if (budget !== null) {
    requirements.budgetMin = budget;
    requirements.budgetMax = budget;
  }

  const selectedSheetType = Object.values(BULK_LEAD_SHEET_TYPES).includes(sheetType)
    ? sheetType
    : DEFAULT_BULK_LEAD_SHEET_TYPE;

  if (selectedSheetType === BULK_LEAD_SHEET_TYPES.COWORKING) {
    requirements.inventoryType = "COWORKING";
    requirements.transactionType = "RENT";
    const coworking = buildBulkCoworkingRequirement(row);
    if (Object.keys(coworking).length) requirements.coworking = coworking;
    const coworkingArea = requirementText.match(/(\d+(?:\.\d+)?)\s*(?:sq\s*\.?\s*ft|sqft|sqfit|sft)\b/i);
    if (coworkingArea) {
      requirements.areaMin = Number.parseFloat(coworkingArea[1]);
      requirements.areaMax = requirements.areaMin;
      requirements.areaUnit = "SQ_FT";
    }
    return requirements;
  }

  if (["COMMERCIAL", "RESIDENTIAL"].includes(propertyType)) {
    requirements.inventoryType = propertyType;
  } else {
    requirements.inventoryType = selectedSheetType;
  }
  if (transactionType) {
    requirements.transactionType = transactionType;
  } else {
    requirements.transactionType = selectedSheetType === BULK_LEAD_SHEET_TYPES.COMMERCIAL ? "RENT" : "";
  }

  const seatsMatch = requirementText.match(/(\d+)\s*(?:seat|seater|seats)\b/i);
  const cabinMatch = requirementText.match(/(\d+)\s*(?:cabin|cabins)\b/i);
  const conferenceSeatsMatch = requirementText.match(/(\d+)\s*(?:conference\s*seat|conference\s*seater|conference\s*seats)\b/i);
  const areaMatch = requirementText.match(/(\d+(?:\.\d+)?)\s*(?:sq\s*ft|sqft|sqfit|sft)\b/i);
  if (selectedSheetType === BULK_LEAD_SHEET_TYPES.COMMERCIAL || seatsMatch || cabinMatch || conferenceSeatsMatch) {
    requirements.inventoryType = "COMMERCIAL";
    requirements.transactionType = transactionType || "RENT";
    requirements.commercial = {};
    const seats = normalizeBulkNumber(row.seats);
    const cabins = normalizeBulkNumber(row.cabins);
    const conferenceRooms = normalizeBulkNumber(row.conferenceRooms);
    const conferenceSeats = normalizeBulkNumber(row.conferenceSeats);
    if (seats !== null) requirements.commercial.seats = Math.round(seats);
    if (cabins !== null) requirements.commercial.cabins = Math.round(cabins);
    if (conferenceRooms !== null) requirements.commercial.conferenceRooms = Math.round(conferenceRooms);
    if (conferenceSeats !== null) requirements.commercial.conferenceSeats = Math.round(conferenceSeats);
    if (seatsMatch && requirements.commercial.seats === undefined) {
      requirements.commercial.seats = Number.parseInt(seatsMatch[1], 10);
    }
    if (cabinMatch && requirements.commercial.cabins === undefined) {
      requirements.commercial.cabins = Number.parseInt(cabinMatch[1], 10);
    }
    if (conferenceSeatsMatch) {
      requirements.commercial.conferenceSeats = Number.parseInt(conferenceSeatsMatch[1], 10);
    }
    [
      "parking",
      "pantry",
      "receptionArea",
      "waitingArea",
      "cafeteria",
      "serverRoom",
      "storageRoom",
      "breakoutArea",
      "lift",
      "powerBackup",
      "centralAC",
      "fireSafety",
      "readyToMove",
      "underConstruction",
    ].forEach((key) => {
      if (!row[key]) return;
      const targetKey = key === "parking" ? "parkingAvailable" : key === "lift" ? "liftAvailable" : key;
      requirements.commercial[targetKey] = normalizeBulkBoolean(row[key]);
    });
  }

  if (selectedSheetType === BULK_LEAD_SHEET_TYPES.RESIDENTIAL) {
    requirements.inventoryType = "RESIDENTIAL";
    const floor = normalizeBulkNumber(row.floor);
    const amenitiesText = normalizeBulkCellText(row.amenities).toLowerCase();
    const hasAmenity = (key, aliases = []) =>
      normalizeBulkBoolean(row[key])
      || aliases.some((alias) => amenitiesText.includes(alias));

    requirements.residential = {
      bhkType: normalizeBulkCellText(row.bhkType).toUpperCase(),
      floor: floor === null ? null : Math.round(floor),
      amenities: {
        lift: hasAmenity("lift", ["lift", "elevator"]),
        security: hasAmenity("security", ["security"]),
        gym: hasAmenity("gym", ["gym"]),
        swimmingPool: hasAmenity("swimmingPool", ["pool", "swimming"]),
        clubhouse: hasAmenity("clubhouse", ["club"]),
        powerBackup: hasAmenity("powerBackup", ["power backup", "electricity backup", "backup"]),
        parking: hasAmenity("parking", ["parking"]),
        studyRoom: hasAmenity("studyRoom", ["study"]),
        servantRoom: hasAmenity("servantRoom", ["servant"]),
        modularKitchen: hasAmenity("modularKitchen", ["modular kitchen"]),
        electricityBackup: hasAmenity("powerBackup", ["electricity backup"]),
        gasPipeline: hasAmenity("gasPipeline", ["gas"]),
      },
    };
  }
  if (areaMatch) {
    const area = Number.parseFloat(areaMatch[1]);
    if (Number.isFinite(area)) {
      requirements.areaMin = area;
      requirements.areaMax = area;
      requirements.areaUnit = "SQ_FT";
    }
  }

  return Object.keys(requirements).length ? requirements : undefined;
};

const normalizeBulkLeadRow = ({ rawRow, mappedHeaders, sheetName = "", sheetType = DEFAULT_BULK_LEAD_SHEET_TYPE, sourceRow = null, skipped = null }) => {
  const row = {};
  const allCellValues = [];

  mappedHeaders.forEach((key, cellIndex) => {
    const value = normalizeBulkCellText(rawRow[cellIndex]);
    if (value) allCellValues.push(value);
    if (!key || !value) return;
    if (!row[key]) row[key] = value;
  });

  const phone = normalizeBulkPhone(row.phone)
    || allCellValues.map(normalizeBulkPhone).find(Boolean)
    || "";
  if (!phone) {
    // Rows that cannot become a lead are listed for the user, not dropped silently.
    if (skipped && allCellValues.length) {
      skipped.push({
        sheetName,
        sourceRow,
        name: normalizeBulkCellText(row.name).slice(0, 120),
        phone: normalizeBulkCellText(row.phone).slice(0, 40),
        reason: row.phone
          ? `"${normalizeBulkCellText(row.phone).slice(0, 40)}" is not a valid phone number (needs at least 10 digits)`
          : "No phone number in this row",
      });
    }
    return null;
  }

  const { name, note: nameNote } = splitBulkNameCell(row.name);
  if (nameNote) row.nameNote = nameNote;
  const safeName = name && !normalizeBulkPhone(name) ? name : `Lead ${phone}`;
  const sourceText = normalizeBulkCellText(row.source).toUpperCase();
  const projectInterested = buildBulkLeadProjectSummary(row);
  const requirements = buildBulkLeadRequirements(row, sheetType);
  // The latest dated follow-up column is the next one due.
  const nextFollowUp = ["followUp3", "followUp2", "followUp1", "followUp"]
    .map((key) => normalizeBulkDate(row[key]))
    .find(Boolean) || "";
  const lastContactedAt = normalizeBulkDate(row.date);

  return {
    name: safeName,
    phone,
    email: row.email || "",
    city: row.city || "",
    projectInterested,
    clientProfession: normalizeBulkCellText(row.workProfile).slice(0, 120),
    company: normalizeBulkCellText(row.company).slice(0, 200),
    requirements,
    source: sourceText.includes("META") ? "META" : "MANUAL",
    status: resolveBulkLeadStatus({ sheetName, row }),
    nextFollowUp,
    lastContactedAt,
    // Where the row came from, so the upload report can point at it.
    sourceRow,
    sheetName,
  };
};

// The spreadsheet row number of a matrix row: SheetJS keeps it on each row as
// __rowNum__ (0-based, blank rows included); otherwise its position + 1.
const bulkSourceRowOf = (matrix, rowIndex) => {
  const rowNum = matrix[rowIndex]?.__rowNum__;
  return Number.isInteger(rowNum) ? rowNum + 1 : rowIndex + 1;
};

const parseBulkLeadRowsFromMatrix = ({ matrix, sheetName = "", sheetType = DEFAULT_BULK_LEAD_SHEET_TYPE, skipped = null }) => {
  const headerIndex = matrix.findIndex((rawRow) => {
    const mappedHeaders = rawRow.map((cell) => resolveLeadCsvHeaderKey(cell));
    const mappedCount = mappedHeaders.filter(Boolean).length;
    return mappedCount >= 2 && (mappedHeaders.includes("phone") || mappedHeaders.includes("name"));
  });

  if (headerIndex < 0) {
    const hasContent = matrix.some((rawRow) => rawRow.some((cell) => normalizeBulkCellText(cell)));
    if (skipped && hasContent) {
      skipped.push({
        sheetName,
        sourceRow: null,
        name: "",
        phone: "",
        reason: "No header row found (needs at least two known columns, including NAME or CONTACT / PHONE), so this sheet was not read",
      });
    }
    return [];
  }

  const mappedHeaders = matrix[headerIndex].map((header) => resolveLeadCsvHeaderKey(header));
  const hasName = mappedHeaders.includes("name");
  const rows = [];

  for (let rowIndex = headerIndex + 1; rowIndex < matrix.length; rowIndex += 1) {
    const row = normalizeBulkLeadRow({
      rawRow: matrix[rowIndex],
      mappedHeaders,
      sheetName,
      sheetType,
      sourceRow: bulkSourceRowOf(matrix, rowIndex),
      skipped,
    });
    if (!row) continue;
    if (!hasName && !row.name) continue;
    rows.push(row);
  }

  return rows;
};

const parseCsvLine = (line) => {
  const values = [];
  let current = "";
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === "\"") {
      if (inQuotes && line[index + 1] === "\"") {
        current += "\"";
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      values.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  values.push(current.trim());
  return values;
};

const parseBulkLeadCsvRows = (csvText, sheetType = DEFAULT_BULK_LEAD_SHEET_TYPE, skipped = null) => {
  const normalizedText = String(csvText || "")
    .replace(/^\uFEFF/, "")
    .trim();

  if (!normalizedText) {
    throw new Error("CSV data is required");
  }

  const rawLines = normalizedText.split(/\r?\n/);
  const numberedLines = rawLines
    .map((line, lineIndex) => ({ text: String(line || "").trim(), lineIndex }))
    .filter((line) => line.text);
  const lines = numberedLines.map((line) => line.text);

  if (lines.length < 2) {
    throw new Error("CSV must include header and at least one data row");
  }

  const headerCells = parseCsvLine(lines[0]);
  const mappedHeaders = headerCells.map((header) => resolveLeadCsvHeaderKey(header));

  if (!mappedHeaders.includes("name") || !mappedHeaders.includes("phone")) {
    throw new Error("CSV header must include at least name and phone columns");
  }

  const rows = parseBulkLeadRowsFromMatrix({
    matrix: numberedLines.map((line) => {
      const cells = parseCsvLine(line.text);
      Object.defineProperty(cells, "__rowNum__", { value: line.lineIndex, enumerable: false });
      return cells;
    }),
    sheetName: "CSV",
    sheetType,
    skipped,
  });

  if (!rows.length) {
    throw new Error(
      skipped?.length
        ? `No lead rows could be read from the CSV: ${skipped.length} row${skipped.length === 1 ? " was" : "s were"} skipped. See the list below.`
        : "No valid lead rows found in CSV",
    );
  }

  return rows;
};

const parseBulkLeadWorkbookRows = async (file, sheetType = DEFAULT_BULK_LEAD_SHEET_TYPE, skipped = null) => {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: "array",
    cellDates: true,
    raw: false,
  });
  const rows = [];

  workbook.SheetNames.forEach((sheetName) => {
    const normalizedSheetName = normalizeCsvHeader(sheetName);
    if (
      normalizedSheetName.includes("performance")
      || normalizedSheetName.includes("perfomance")
      || ["broker", "owners", "dealclose"].includes(normalizedSheetName)
    ) {
      skipped?.push({
        sheetName,
        sourceRow: null,
        name: "",
        phone: "",
        reason: "Sheet not read: performance, broker, owner and deal-close sheets are not lead lists",
      });
      return;
    }
    const worksheet = workbook.Sheets[sheetName];
    // Blank rows are kept so each row's position maps to its spreadsheet row
    // number (blank rows produce no lead and are not reported).
    const matrix = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: "",
      blankrows: true,
      raw: false,
    });
    const firstRow = worksheet?.["!ref"] ? XLSX.utils.decode_range(worksheet["!ref"]).s.r : 0;
    matrix.forEach((cells, index) => {
      if (Array.isArray(cells) && !Number.isInteger(cells.__rowNum__)) {
        Object.defineProperty(cells, "__rowNum__", { value: firstRow + index, enumerable: false });
      }
    });
    rows.push(...parseBulkLeadRowsFromMatrix({ matrix, sheetName, sheetType, skipped }));
  });

  if (!rows.length) {
    throw new Error(
      skipped?.length
        ? `No lead rows could be read from this file: ${skipped.length} row${skipped.length === 1 ? " or sheet was" : "s or sheets were"} skipped. See the list below.`
        : "No lead rows found in this file. The sheet needs a header row with NAME and CONTACT / PHONE columns.",
    );
  }

  return rows;
};

const WhatsAppIcon = ({ size = 13, className = "" }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M13.601 2.326A7.854 7.854 0 0 0 8.005 0C3.58 0 0 3.577 0 8a7.9 7.9 0 0 0 1.153 4.095L0 16l4.01-1.127A7.9 7.9 0 0 0 8.005 16C12.425 16 16 12.423 16 8a7.85 7.85 0 0 0-2.399-5.674m-5.595 12.34a6.57 6.57 0 0 1-3.335-.908l-.24-.144-2.38.668.672-2.32-.157-.245a6.57 6.57 0 0 1-1.007-3.508c0-3.626 2.957-6.585 6.59-6.585a6.59 6.59 0 0 1 4.659 1.931A6.6 6.6 0 0 1 14.466 8c0 3.626-2.958 6.666-6.46 6.666m3.615-4.955c-.197-.1-1.17-.578-1.353-.645-.182-.065-.315-.1-.448.1-.132.197-.513.645-.627.776-.115.132-.23.149-.428.05-.197-.1-.833-.306-1.587-.977-.586-.52-.982-1.164-1.097-1.361-.115-.198-.012-.305.087-.404.09-.089.197-.23.296-.347.1-.115.132-.197.198-.33.065-.132.033-.248-.017-.347-.05-.1-.448-1.08-.613-1.48-.161-.387-.325-.334-.448-.34q-.182-.007-.396-.007a.76.76 0 0 0-.545.258c-.182.198-.694.678-.694 1.653s.71 1.92.81 2.052c.098.132 1.393 2.124 3.376 2.977.472.203.84.325 1.128.416.474.15.904.129 1.246.078.38-.057 1.17-.48 1.336-.944.164-.463.164-.86.115-.944-.05-.084-.182-.132-.38-.231" />
  </svg>
);

const LeadsMatrix = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { leadId: routeLeadId = "" } = useParams();
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMoreLeads, setLoadingMoreLeads] = useState(false);
  const [leadPagination, setLeadPagination] = useState(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains("theme-dark"),
  );

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditLeadModalOpen, setIsEditLeadModalOpen] = useState(false);
  const [savingLead, setSavingLead] = useState(false);
  const [formData, setFormData] = useState(getDefaultFormDataForRoleType);
  const [inventoryOptions, setInventoryOptions] = useState([]);
  const [isBulkUploadModalOpen, setIsBulkUploadModalOpen] = useState(false);
  const [bulkUploadText, setBulkUploadText] = useState("");
  const [bulkUploadParsedRows, setBulkUploadParsedRows] = useState(null);
  const [bulkUploadFileName, setBulkUploadFileName] = useState("");
  const [bulkUploadSheetType, setBulkUploadSheetType] = useState(DEFAULT_BULK_LEAD_SHEET_TYPE);
  const [bulkAssignMode, setBulkAssignMode] = useState("AUTO");
  // Rows the file reader could not use, a file that could not be read, and the
  // report shown after an upload.
  const [bulkUploadSkipped, setBulkUploadSkipped] = useState([]);
  const [bulkUploadParseError, setBulkUploadParseError] = useState("");
  const [bulkUploadReport, setBulkUploadReport] = useState(null);
  const [bulkUploadProgress, setBulkUploadProgress] = useState(null);
  const bulkUploadStopRef = useRef(false);
  // Bulk delete runs in its own dialog: confirm, live progress, then every
  // lead that was not deleted with the reason.
  const [bulkDeleteRun, setBulkDeleteRun] = useState(null);
  const bulkDeleteStopRef = useRef(false);
  const [bulkAssignUserId, setBulkAssignUserId] = useState("");
  const [bulkUploading, setBulkUploading] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const [advancedFilters, setAdvancedFilters] = useState(() => Object.fromEntries(
    ["source", "assignedTo", "inventoryType", "subtype", "transactionType", "city", "project", "budgetMin", "budgetMax", "budgetRange", "createdFrom", "createdTo", "createdDate", "followUpDateFrom", "followUpDateTo", "followUpDate", "touchState", "touchMinutesMax"]
      .map((key) => [key, searchParams.get(key) || ""]),
  ));
  const [quickFilter, setQuickFilter] = useState(() => searchParams.get("quickFilter") || "");
  const [filtersFlyoutOpen, setFiltersFlyoutOpen] = useState(false);
  const leadRequestVersion = useRef(0);
  const [query, setQuery] = useState(() => searchParams.get("q") || "");
  const [statusFilter, setStatusFilter] = useState(() => {
    const fromUrl = String(searchParams.get("status") || "").toUpperCase();
    return LEAD_STATUS_SET.has(fromUrl) ? fromUrl : "ALL";
  });
  const [propertySubtypeFilter, setPropertySubtypeFilter] = useState(
    () => String(searchParams.get("subtype") || "").toUpperCase(),
  );
  const [sortBy, setSortBy] = useState(() => {
    const fromUrl = String(searchParams.get("sort") || "").toUpperCase();
    return LEAD_SORT_OPTIONS[fromUrl] || LEAD_SORT_OPTIONS.FOLLOW_UP;
  });
  const [view, setView] = useState(() => {
    const fromUrl = String(searchParams.get("view") || "").toUpperCase();
    return PIPELINE_VIEWS[fromUrl] || PIPELINE_VIEWS.ALL;
  });
  const [selectedLeadKeys, setSelectedLeadKeys] = useState([]);
  const [isBulkTransferOpen, setIsBulkTransferOpen] = useState(false);
  const [bulkTransferAssignee, setBulkTransferAssignee] = useState("");
  const [bulkTransferReason, setBulkTransferReason] = useState("");
  const [bulkActionBusy, setBulkActionBusy] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const debouncedQuery = useDebouncedValue(query, 180);
  const { canPageAction, enforcePageAccess } = usePermissions();

  const filterState = useMemo(() => ({
    status: statusFilter,
    source: advancedFilters.source || "",
    assignedTo: advancedFilters.assignedTo || "",
    inventoryType: advancedFilters.inventoryType || "",
    propertyType: advancedFilters.subtype || "",
    budgetRange: advancedFilters.budgetRange || "",
    followUpDate: advancedFilters.followUpDate || "",
    createdDate: advancedFilters.createdDate || "",
    quickFilter,
  }), [advancedFilters, quickFilter, statusFilter]);

  const applyToolbarFilters = useCallback((next) => {
    const nextAdvanced = { ...advancedFilters };
    const map = { source: "source", assignedTo: "assignedTo", inventoryType: "inventoryType", propertyType: "subtype" };
    Object.entries(map).forEach(([from, to]) => { nextAdvanced[to] = next[from] || ""; });
    const budgetMap = { UNDER_50L: ["", "5000000"], "50L_1CR": ["5000000", "10000000"], "1CR_3CR": ["10000000", "30000000"], "3CR_5CR": ["30000000", "50000000"], ABOVE_5CR: ["50000000", ""] };
    const range = budgetMap[next.budgetRange] || ["", ""];
    nextAdvanced.budgetRange = next.budgetRange || "";
    nextAdvanced.budgetMin = range[0]; nextAdvanced.budgetMax = range[1];
    nextAdvanced.followUpDate = next.followUpDate || "";
    nextAdvanced.createdDate = next.createdDate || "";
    const followUpRange = getLeadFilterDateRange(next.followUpDate, "followUp");
    const createdRange = getLeadFilterDateRange(next.createdDate, "created");
    nextAdvanced.followUpDateFrom = followUpRange[0];
    nextAdvanced.followUpDateTo = followUpRange[1];
    nextAdvanced.createdFrom = createdRange[0];
    nextAdvanced.createdTo = createdRange[1];
    if (next.status !== undefined) setStatusFilter(next.status || "ALL");
    if (next.propertyType !== undefined) setPropertySubtypeFilter(next.propertyType || "");
    if (next.quickFilter !== undefined) setQuickFilter(next.quickFilter || "");
    if (next.quickFilter === QUICK_FILTER_KEYS.UNASSIGNED_LEADS) nextAdvanced.assignedTo = "UNASSIGNED";
    if (next.quickFilter === QUICK_FILTER_KEYS.NEW_THIS_WEEK) {
      nextAdvanced.createdFrom = getLeadFilterDate(-7);
      nextAdvanced.createdTo = "";
    }
    if (next.quickFilter === QUICK_FILTER_KEYS.NEEDS_FOLLOW_UP_TODAY) {
      const today = getLeadFilterDate(0);
      nextAdvanced.followUpDateFrom = today; nextAdvanced.followUpDateTo = today;
    }
    if (next.quickFilter === QUICK_FILTER_KEYS.OVERDUE_FOLLOW_UPS) {
      nextAdvanced.followUpDateFrom = "";
      nextAdvanced.followUpDateTo = getLeadFilterDate(-1);
    }
    if (!next.quickFilter && quickFilter === QUICK_FILTER_KEYS.UNASSIGNED_LEADS) nextAdvanced.assignedTo = "";
    if (!next.quickFilter && quickFilter === QUICK_FILTER_KEYS.NEW_THIS_WEEK) { nextAdvanced.createdFrom = ""; nextAdvanced.createdTo = ""; }
    if (!next.quickFilter && [QUICK_FILTER_KEYS.NEEDS_FOLLOW_UP_TODAY, QUICK_FILTER_KEYS.OVERDUE_FOLLOW_UPS].includes(quickFilter)) { nextAdvanced.followUpDateFrom = ""; nextAdvanced.followUpDateTo = ""; }
    setAdvancedFilters({ ...nextAdvanced });
    if (next.quickFilter || next.status && next.status !== "ALL" || Object.values(nextAdvanced).some(Boolean)) setView(PIPELINE_VIEWS.ALL);
  }, [advancedFilters, quickFilter]);

  const resetAllLeadFilters = useCallback(() => {
    setStatusFilter("ALL"); setPropertySubtypeFilter(""); setQuickFilter("");
    setAdvancedFilters({});
  }, []);

  const applyFlyoutFilters = useCallback((next) => {
    const budgetMap = { UNDER_50L: ["", "5000000"], "50L_1CR": ["5000000", "10000000"], "1CR_3CR": ["10000000", "30000000"], "3CR_5CR": ["30000000", "50000000"], ABOVE_5CR: ["50000000", ""] };
    const range = budgetMap[next.budgetRange] || ["", ""];
    const updated = {
      ...advancedFilters,
      source: next.source || "", assignedTo: next.assignedTo || "", inventoryType: next.inventoryType || "", subtype: next.propertyType || "",
      budgetMin: range[0], budgetMax: range[1],
      budgetRange: next.budgetRange || "", followUpDate: next.followUpDate || "", createdDate: next.createdDate || "",
    };
    const followRange = getLeadFilterDateRange(next.followUpDate, "followUp");
    const createdRange = getLeadFilterDateRange(next.createdDate, "created");
    updated.followUpDateFrom = followRange[0]; updated.followUpDateTo = followRange[1];
    updated.createdFrom = createdRange[0]; updated.createdTo = createdRange[1];
    if (next.quickFilter === QUICK_FILTER_KEYS.UNASSIGNED_LEADS) updated.assignedTo = "UNASSIGNED";
    if (next.quickFilter === QUICK_FILTER_KEYS.NEW_THIS_WEEK) {
      updated.createdFrom = getLeadFilterDate(-7);
      updated.createdTo = "";
    }
    if (next.quickFilter === QUICK_FILTER_KEYS.NEEDS_FOLLOW_UP_TODAY) {
      const today = getLeadFilterDate(0);
      updated.followUpDateFrom = today;
      updated.followUpDateTo = today;
    }
    if (next.quickFilter === QUICK_FILTER_KEYS.OVERDUE_FOLLOW_UPS) {
      updated.followUpDateFrom = "";
      updated.followUpDateTo = getLeadFilterDate(-1);
    }
    setStatusFilter(next.status || "ALL");
    setPropertySubtypeFilter(next.propertyType || "");
    setQuickFilter(next.quickFilter || "");
    setAdvancedFilters(updated);
    setView(PIPELINE_VIEWS.ALL);
  }, [advancedFilters]);

  const [selectedLead, setSelectedLead] = useState(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  const [activityLoading, setActivityLoading] = useState(false);
  const [activities, setActivities] = useState([]);
  const [diaryLoading, setDiaryLoading] = useState(false);
  const [diaryEntries, setDiaryEntries] = useState([]);
  const [diaryDraft, setDiaryDraft] = useState("");
  const [savingDiary, setSavingDiary] = useState(false);
  const [isDiaryMicSupported, setIsDiaryMicSupported] = useState(false);
  const [isDiaryListening, setIsDiaryListening] = useState(false);
  const [savingUpdates, setSavingUpdates] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [linkingProperty, setLinkingProperty] = useState(false);
  const [propertyActionInventoryId, setPropertyActionInventoryId] = useState("");
  const [propertyActionType, setPropertyActionType] = useState("");

  const [nameDraft, setNameDraft] = useState("");
  const [phoneDraft, setPhoneDraft] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  const [cityDraft, setCityDraft] = useState("");
  const [projectInterestedDraft, setProjectInterestedDraft] = useState("");
  const [clientProfessionDraft, setClientProfessionDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState("NEW");
  const [followUpDraft, setFollowUpDraft] = useState("");
  const [executiveDraft, setExecutiveDraft] = useState("");
  const [siteLatDraft, setSiteLatDraft] = useState("");
  const [siteLngDraft, setSiteLngDraft] = useState("");
  const [relatedInventoryDraft, setRelatedInventoryDraft] = useState("");
  const [paymentModeDraft, setPaymentModeDraft] = useState("");
  const [paymentTypeDraft, setPaymentTypeDraft] = useState("");
  const [paymentRemainingDraft, setPaymentRemainingDraft] = useState("");
  const [paymentReferenceDraft, setPaymentReferenceDraft] = useState("");
  const [paymentNoteDraft, setPaymentNoteDraft] = useState("");
  const [paymentApprovalStatusDraft, setPaymentApprovalStatusDraft] = useState("");
  const [paymentApprovalNoteDraft, setPaymentApprovalNoteDraft] = useState("");
  const [brokerageReceivedDraft, setBrokerageReceivedDraft] = useState("");
  const [brokerageDistributedDraft, setBrokerageDistributedDraft] = useState("0");
  // Revenue Module extras: who pays the brokerage, total agreed, last payment date.
  const [brokerageExtraDraft, setBrokerageExtraDraft] = useState(EMPTY_BROKERAGE_EXTRA_DRAFT);
  const [closureDocumentsDraft, setClosureDocumentsDraft] = useState([]);
  const [requirementsDraft, setRequirementsDraft] = useState(
    createDefaultLeadRequirementsDraft(),
  );

  const [executives, setExecutives] = useState([]);
  const [transferReasonDraft, setTransferReasonDraft] = useState("");
  const [assigneeSearchDraft, setAssigneeSearchDraft] = useState("");
  const diaryRecognitionRef = useRef(null);

  const normalizedRouteLeadId = String(routeLeadId || "").trim();
  const isRouteDetailsView = Boolean(normalizedRouteLeadId);
  const currentLeadRouteBase = location.pathname.startsWith("/my-leads")
    ? "/my-leads"
    : "/leads";

  const userRole = localStorage.getItem("role") || "";
  const currentPageKey = currentLeadRouteBase === "/my-leads" ? "my_leads" : "leads";
  const userRoleType = getStoredUserRoleType();
  const canChooseLeadRoleType = userRole === "ADMIN" || userRoleType === "BOTH";
  const isExecutiveUser = EXECUTIVE_ROLES.includes(userRole);
  const isCoworkingExecutive = isExecutiveUser && userRoleType === "COWORKING";
  const canAddLead =
    userRole === "ADMIN"
    || MANAGEMENT_ROLES.includes(userRole)
    || isExecutiveUser
    || userRole === "CHANNEL_PARTNER";
  const canBulkUploadLeads =
    userRole === "ADMIN" || MANAGEMENT_ROLES.includes(userRole) || isExecutiveUser;
  // My Leads is the only leads page for non-management roles, so it carries
  // whatever their Pipeline grant allowed as well (export, assign...).
  const canLeadAction = (action) => canPageAction(currentPageKey, action)
    || (currentPageKey === "my_leads" && canPageAction("leads", action));
  const canEditLead = canLeadAction("edit");
  // Same gate as the API: Admin deletes, Manager requests Admin approval, and
  // anyone else only with an explicit Delete grant from an Admin.
  const canDeleteLead = canLeadAction("delete")
    && (["ADMIN", "MANAGER"].includes(userRole) || enforcePageAccess);
  const canExportLeads = canLeadAction("export");
  const canFollowUpLead = canLeadAction("follow_up");
  const canAddLeadByPage = canLeadAction("create");
  const canBulkUploadByPage = canLeadAction("create");
  // Pipeline users may manually reassign any company lead to any active teammate.
  // The API still enforces company tenancy for both the lead and target user.
  const canAssignLead = true;
  // An explicit page grant is the Admin's per-employee override. It can widen
  // the old role-based button visibility, while the API remains authoritative.
  const canAddLeadAllowed = canAddLeadByPage && (canAddLead || enforcePageAccess);
  const canBulkUploadAllowed = canBulkUploadByPage && (canBulkUploadLeads || enforcePageAccess);
  const canManageLeadProperties = userRole !== "CHANNEL_PARTNER" && canEditLead;
  const canConfigureSiteLocation =
    userRole === "ADMIN" || MANAGEMENT_ROLES.includes(userRole);
  // The "My team" tab is a management view; everyone else only has their own leads.
  const canSeeTeam = userRole === "ADMIN" || MANAGEMENT_ROLES.includes(userRole);
  // Bulk upload: Admin / Manager choose auto assignment or one person; anyone
  // else's uploaded leads are assigned to themselves (enforced by the API).
  const canChooseBulkAssignment = userRole === "ADMIN" || MANAGEMENT_ROLES.includes(userRole);
  const canReviewDealPayment = userRole === "ADMIN";
  const availableLeadInventoryTypes = useMemo(() => {
    const labels = { COMMERCIAL: "Commercial", RESIDENTIAL: "Residential", COWORKING: "Coworking" };
    /*
     * An Admin and an "All categories" user work every pipeline.
     *
     * Both are unscoped on the server - addLeadRoleTypeScope and
     * assertLeadTypeMatchesUser return early for each of them - so offering
     * an All-categories user only commercial and residential hid a pipeline
     * they could already see, file into and be assigned from. Anyone tied to
     * a single category gets that one and no other.
     */
    if (canChooseLeadRoleType) {
      return ["COMMERCIAL", "RESIDENTIAL", "COWORKING"].map((value) => ({ label: labels[value], value }));
    }
    return [{ label: labels[userRoleType] || labels.COMMERCIAL, value: userRoleType }];
  }, [canChooseLeadRoleType, userRoleType]);

  /*
   * Bulk upload reads a commercial or residential sheet; there is no coworking
   * template. Kept as its own list so a coworking user's single lead category
   * cannot become the sheet type and quietly file commercial rows the server
   * then refuses.
   */
  /*
   * Editing a lead has to be able to show the type the lead already is.
   *
   * A "Both" user is scoped to commercial and residential for new leads, but
   * can see and open a coworking one - and a select whose value matches none
   * of its options renders blank, so the field looked unset and one stray
   * click silently reclassified the enquiry. The lead's own type is carried
   * as an option for as long as that lead is open.
   */
  const editLeadInventoryTypes = useMemo(() => {
    const current = String(formData.requirementsInventoryType || "").trim().toUpperCase();
    if (!current || availableLeadInventoryTypes.some((option) => option.value === current)) {
      return availableLeadInventoryTypes;
    }
    const labels = { COMMERCIAL: "Commercial", RESIDENTIAL: "Residential", COWORKING: "Coworking" };
    return [...availableLeadInventoryTypes, { label: labels[current] || current, value: current }];
  }, [availableLeadInventoryTypes, formData.requirementsInventoryType]);

  const availableBulkSheetTypes = useMemo(() => {
    const parsable = availableLeadInventoryTypes.filter(
      (option) => Object.values(BULK_LEAD_SHEET_TYPES).includes(option.value),
    );
    return parsable.length ? parsable : [{ label: "Commercial", value: DEFAULT_BULK_LEAD_SHEET_TYPE }];
  }, [availableLeadInventoryTypes]);
  const defaultBulkUploadSheetType = availableBulkSheetTypes[0]?.value || DEFAULT_BULK_LEAD_SHEET_TYPE;
  const bulkAssigneeOptions = useMemo(() => {
    const targetRoles = ["ADMIN", "MANAGER", "INSIDE_EXECUTIVE", "EXECUTIVE", "FIELD_EXECUTIVE"];
    return executives
      .filter((user) => targetRoles.includes(String(user?.role || "").toUpperCase()))
      .filter((user) => {
        const role = String(user?.role || "").toUpperCase();
        const roleType = String(user?.roleType || "COMMERCIAL").toUpperCase();
        return role === "ADMIN" || roleType === "BOTH" || roleType === bulkUploadSheetType;
      })
      .sort((a, b) => String(a?.name || "").localeCompare(String(b?.name || "")));
  }, [executives, bulkUploadSheetType]);

  // A person picked for one category is cleared when the sheet type changes
  // to a category they do not work.
  useEffect(() => {
    if (bulkAssignUserId && !bulkAssigneeOptions.some((user) => String(user._id) === bulkAssignUserId)) {
      setBulkAssignUserId("");
    }
  }, [bulkAssigneeOptions, bulkAssignUserId]);

  useEffect(() => {
    const allowedSheetTypes = new Set(availableBulkSheetTypes.map((option) => option.value));
    if (!allowedSheetTypes.has(bulkUploadSheetType)) {
      setBulkUploadSheetType(defaultBulkUploadSheetType);
      setBulkUploadParsedRows(null);
      setBulkUploadText("");
      setBulkUploadFileName("");
    }
  }, [availableBulkSheetTypes, bulkUploadSheetType, defaultBulkUploadSheetType]);

  useEffect(() => {
    if (!error) return undefined;
    const timer = window.setTimeout(() => setError(""), 6000);
    return () => window.clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (!success) return undefined;
    const timer = window.setTimeout(() => setSuccess(""), 4500);
    return () => window.clearTimeout(timer);
  }, [success]);

  const fetchLeads = useCallback(async (asRefresh = false, options = {}) => {
    const requestVersion = ++leadRequestVersion.current;
    const page = Number(options.page || 1);
    const append = Boolean(options.append);
    try {
      if (append) {
        setLoadingMoreLeads(true);
      } else if (asRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");

      const response = await getLeadPool({
        page,
        limit: LEAD_LIST_PAGE_LIMIT,
        fields: LEAD_LIST_FIELDS,
        ...Object.fromEntries(Object.entries(advancedFilters).filter(([, value]) => value !== "")),
        ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
        ...(propertySubtypeFilter ? { subtype: propertySubtypeFilter } : {}),
        // Search runs on the server across every lead. Filtering only the
        // pages already loaded meant a lead on page 4 showed "no leads" until
        // "Load more" had been pressed a few times.
        ...(debouncedQuery.trim() ? { q: debouncedQuery.trim() } : {}),
      });
      if (requestVersion !== leadRequestVersion.current) return;
      const list = Array.isArray(response?.leads) ? response.leads : [];
      setLeadPagination(response?.pagination || null);
      setLeads((prev) => {
        if (!append) return list;
        const rowsById = new Map(prev.map((lead) => [String(lead?._id || ""), lead]));
        list.forEach((lead) => {
          const id = String(lead?._id || "");
          if (id) rowsById.set(id, lead);
        });
        return [...rowsById.values()];
      });
    } catch (fetchError) {
      if (requestVersion !== leadRequestVersion.current) return;
      const message = toErrorMessage(fetchError, "Failed to load leads");
      console.error(`Load leads failed: ${message}`);
      setError(message);
      if (!append) {
        setLeads([]);
        setLeadPagination(null);
      }
    } finally {
      if (requestVersion === leadRequestVersion.current) {
        setLoading(false);
        setRefreshing(false);
        setLoadingMoreLeads(false);
      }
    }
  }, [advancedFilters, statusFilter, propertySubtypeFilter, debouncedQuery]);

  const fetchExecutives = useCallback(async () => {
    if (!canAssignLead) return;

    try {
      const response = await getUsers({
        crmAssignable: true,
        limit: 200,
        fields: "_id,name,role,roleType,isActive,lastAssignedAt",
      });
      const users = response?.users || [];
      const list = users.filter((user) => user.isActive !== false);
      setExecutives(list);
    } catch (fetchError) {
      const message = toErrorMessage(fetchError, "Failed to load transfer users");
      console.error(`Load transfer users failed: ${message}`);
      setExecutives([]);
    }
  }, [canAssignLead]);

  const fetchInventoryOptions = useCallback(async () => {
    if (!canManageLeadProperties) return;

    try {
      const rows = await getInventoryAssets({
        page: 1,
        limit: 200,
        fields: [
          "_id",
          "projectName",
          "towerName",
          "unitNumber",
          "propertyId",
          "inventoryType",
          "price",
          "rent",
          "type",
          "category",
          "furnishingStatus",
          "status",
          "location",
          "city",
          "area",
          "pincode",
          "totalArea",
          "commercialDetails",
          "residentialDetails",
          "siteLocation",
        ].join(","),
      });
      setInventoryOptions(Array.isArray(rows) ? rows : []);
    } catch (fetchError) {
      const message = toErrorMessage(fetchError, "Failed to load inventory");
      console.error(`Load inventory for leads failed: ${message}`);
      setInventoryOptions([]);
    }
  }, [canManageLeadProperties]);

  useEffect(() => {
    fetchLeads();
    setSelectedLeadKeys([]);
    return () => { leadRequestVersion.current += 1; };
  }, [fetchLeads]);

  useEffect(() => {
    if (!canSeeTeam && view === PIPELINE_VIEWS.TEAM) setView(PIPELINE_VIEWS.ALL);
  }, [canSeeTeam, view]);

  /*
   * "My team" counts come from the server across every lead in scope, not
   * from the page of leads loaded in the browser. Same filters as the list.
   * Re-read whenever the loaded leads change (refresh, transfer, delete,
   * status edit) so the cards stay in step with the list.
   */
  const [teamSummary, setTeamSummary] = useState(null);
  const [teamSummaryLoading, setTeamSummaryLoading] = useState(false);
  const teamSummaryRequestVersion = useRef(0);
  useEffect(() => {
    if (view !== PIPELINE_VIEWS.TEAM || !canSeeTeam) return undefined;
    const requestVersion = ++teamSummaryRequestVersion.current;
    setTeamSummaryLoading(true);
    getLeadTeamSummary({
      ...Object.fromEntries(Object.entries(advancedFilters).filter(([, value]) => value !== "")),
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
      ...(propertySubtypeFilter ? { subtype: propertySubtypeFilter } : {}),
    })
      .then((result) => {
        if (requestVersion === teamSummaryRequestVersion.current) setTeamSummary(result);
      })
      .catch((summaryError) => {
        if (requestVersion !== teamSummaryRequestVersion.current) return;
        console.error(`Load team summary failed: ${toErrorMessage(summaryError, "Failed to load team")}`);
        setTeamSummary(null);
      })
      .finally(() => {
        if (requestVersion === teamSummaryRequestVersion.current) setTeamSummaryLoading(false);
      });
    return () => { teamSummaryRequestVersion.current += 1; };
  }, [view, canSeeTeam, advancedFilters, statusFilter, propertySubtypeFilter, leads]);

  useEffect(() => {
    fetchExecutives();
    fetchInventoryOptions();
  }, [fetchExecutives, fetchInventoryOptions]);

  useEffect(() => {
    setNowMs(Date.now());
    const intervalId = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(intervalId);
  }, []);


  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setIsDark(root.classList.contains("theme-dark"));
    });
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!selectedLead) {
      if (relatedInventoryDraft !== "") {
        setRelatedInventoryDraft("");
      }
      return;
    }

    const linkedIds = new Set(
      getLeadRelatedInventories(selectedLead).map((row) => toObjectIdString(row)),
    );
    const available = inventoryOptions.filter(
      (inventory) =>
        toInventoryApiStatus(inventory?.status) === "Available"
        && !linkedIds.has(String(inventory?._id || "")),
    );

    const draftExists = available.some(
      (inventory) => String(inventory?._id || "") === String(relatedInventoryDraft || ""),
    );

    if (!draftExists && relatedInventoryDraft !== "") {
      setRelatedInventoryDraft("");
    }
  }, [selectedLead, inventoryOptions, relatedInventoryDraft]);

  // The list's query string, remembered while a lead is open. Leaving the lead -
  // by its Back button, the sidebar, or a transfer or delete that closes it -
  // lands on plain /leads, which below would read as "no filters" and clear them.
  const pipelineSearchRef = useRef("");
  const wasRouteDetailsViewRef = useRef(isRouteDetailsView);

  useEffect(() => {
    const cameBackFromLead = wasRouteDetailsViewRef.current && !isRouteDetailsView;
    wasRouteDetailsViewRef.current = isRouteDetailsView;
    if (isRouteDetailsView) return;

    if (cameBackFromLead && !location.search && pipelineSearchRef.current) {
      navigate(`${location.pathname}${pipelineSearchRef.current}`, { replace: true });
      return;
    }
    pipelineSearchRef.current = location.search;

    const search = new URLSearchParams(location.search || "");
    const statusParam = String(search.get("status") || "").trim().toUpperCase();
    const queryParam = search.get("q");
    if (statusParam && LEAD_STATUS_SET.has(statusParam)) {
      setStatusFilter(statusParam);
    } else {
      setStatusFilter("ALL");
    }

    if (queryParam !== null) {
      setQuery(String(queryParam || ""));
    } else {
      setQuery("");
    }

  }, [isRouteDetailsView, location.pathname, location.search, navigate]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setIsDiaryMicSupported(false);
      return undefined;
    }

    setIsDiaryMicSupported(true);

    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsDiaryListening(true);
    };

    recognition.onend = () => {
      setIsDiaryListening(false);
    };

    recognition.onerror = (event) => {
      const speechError = String(event?.error || "");
      setIsDiaryListening(false);

      if (speechError === "not-allowed" || speechError === "service-not-allowed") {
        setError("Microphone permission denied. Please allow mic access in browser.");
        return;
      }

      if (speechError === "no-speech") {
        setError("No speech detected. Try speaking again.");
        return;
      }

      setError("Voice-to-text failed. Please try again.");
    };

    recognition.onresult = (event) => {
      const chunks = [];
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const transcript = String(event.results[index]?.[0]?.transcript || "").trim();
        if (transcript) {
          chunks.push(transcript);
        }
      }

      if (!chunks.length) return;

      const incomingText = chunks.join(" ");
      setDiaryDraft((prev) => {
        const normalizedPrev = String(prev || "").trimEnd();
        return normalizedPrev ? `${normalizedPrev} ${incomingText}` : incomingText;
      });
    };

    diaryRecognitionRef.current = recognition;

    return () => {
      try {
        recognition.stop();
      } catch {
        // no-op
      }
      diaryRecognitionRef.current = null;
    };
  }, []);


  const filteredLeads = useMemo(() => {
    const normalized = debouncedQuery.trim().toLowerCase();

    const filtered = leads.filter((lead) => {
      // TODO(backend): the lead list endpoint has no "needs action" or
      // "unassigned" parameter, so these two views filter the already-fetched
      // page in the browser. A needsFollowUpBefore + assignedTo=null pair on
      // GET /leads would make them exact across every page.
      const viewMatch = matchesView(lead, view, nowMs);
      const statusMatch = statusFilter === "ALL" || (statusFilter === "TRANSFER" ? lead.assignmentHistory?.some(entry => entry.action === "MANUAL_TRANSFER") : lead.status === statusFilter);
      const leadPropertySubtype = String(lead?.requirements?.propertySubtype || "").trim().toUpperCase();
      const propertySubtypeMatch = !propertySubtypeFilter || leadPropertySubtype === propertySubtypeFilter;
      const relatedInventorySearchValue = getLeadRelatedInventories(lead)
        .map((inventory) => getInventoryLeadSearchText(inventory))
        .join(" ");

      // The server already searched every lead (name, phone in any format,
      // email, city, project, owner), so its rows are trusted as they come.
      // This browser-side check is only the fallback when the list did not
      // come back paginated from the server.
      const searchMatch =
        !normalized ||
        Boolean(leadPagination) ||
        [
          lead.name,
          lead.phone,
          lead.email,
          lead.city,
          lead.projectInterested,
          lead.requirements?.inventoryType,
          lead.requirements?.propertySubtype,
          lead.assignedTo?.name,
          lead.createdBy?.name,
          lead.createdBy?.partnerCode,
          relatedInventorySearchValue,
        ]
          .map((value) => String(value || "").toLowerCase())
          .some((value) => value.includes(normalized));

      return viewMatch && statusMatch && propertySubtypeMatch && searchMatch;
    });

    const sorted = [...filtered];
    if (sortBy === LEAD_SORT_OPTIONS.NAME) {
      sorted.sort((a, b) => String(a?.name || "").localeCompare(String(b?.name || "")));
      return sorted;
    }

    if (sortBy === LEAD_SORT_OPTIONS.FOLLOW_UP) {
      sorted.sort((a, b) => {
        const aMs = getDateMs(a?.nextFollowUp);
        const bMs = getDateMs(b?.nextFollowUp);
        if (!aMs && !bMs) return 0;
        if (!aMs) return 1;
        if (!bMs) return -1;
        return aMs - bMs;
      });
      return sorted;
    }

    sorted.sort((a, b) => {
      const aMs = getDateMs(a?.updatedAt || a?.createdAt);
      const bMs = getDateMs(b?.updatedAt || b?.createdAt);
      return bMs - aMs;
    });
    return sorted;
  }, [debouncedQuery, leadPagination, leads, nowMs, propertySubtypeFilter, sortBy, statusFilter, view]);

  const needsActionCount = useMemo(() => countNeedsAction(leads, nowMs), [leads, nowMs]);
  const pipelineMetrics = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    let todayCount = 0;
    let overdue = 0;
    let unassigned = 0;
    leads.forEach((lead) => {
      if (!lead?.assignedTo?._id && !lead?.assignedTo?.name) unassigned += 1;
      if (!lead?.nextFollowUp) return;
      const followUp = new Date(lead.nextFollowUp);
      if (Number.isNaN(followUp.getTime())) return;
      if (followUp >= today && followUp < tomorrow) todayCount += 1;
      if (followUp < today && !["CLOSED", "LOST", "INVALID", "REQUIREMENT_FULFILLED"].includes(String(lead?.status || "").toUpperCase())) overdue += 1;
    });
    return { total: leadPagination?.totalItems ?? leadPagination?.total ?? leadPagination?.totalCount ?? leads.length, today: todayCount, overdue, unassigned };
  }, [leadPagination, leads]);

  // Filter state lives in the URL so a filtered pipeline can be shared and
  // survives a reload.
  useEffect(() => {
    const next = new URLSearchParams();
    if (view !== PIPELINE_VIEWS.NEEDS_ACTION) next.set("view", view);
    if (statusFilter !== "ALL") next.set("status", statusFilter);
    if (propertySubtypeFilter) next.set("subtype", propertySubtypeFilter);
    if (sortBy !== LEAD_SORT_OPTIONS.FOLLOW_UP) next.set("sort", sortBy);
    if (debouncedQuery.trim()) next.set("q", debouncedQuery.trim());
    Object.entries(advancedFilters).forEach(([key, value]) => { if (value) next.set(key, value); });
    setSearchParams(next, { replace: true });
  }, [advancedFilters, debouncedQuery, propertySubtypeFilter, setSearchParams, sortBy, statusFilter, view]);

  const handleExportSelectedLeads = useCallback(() => {
    if (!canExportLeads) return;
    const chosen = new Set(selectedLeadKeys.map(String));
    const rows = filteredLeads.filter((lead) => chosen.has(String(lead?._id)));
    if (!rows.length) return;

    const escape = (value) => JSON.stringify(String(value ?? ""));
    const header = ["Name", "Phone", "Email", "Status", "City", "Assigned to", "Next follow-up"];
    const csv = [
      header.map(escape).join(","),
      ...rows.map((lead) =>
        [
          lead?.name,
          lead?.phone,
          lead?.email,
          getStatusLabel(lead?.status),
          lead?.city,
          lead?.assignedTo?.name,
          lead?.nextFollowUp ? formatDate(lead.nextFollowUp) : "",
        ]
          .map(escape)
          .join(","),
      ),
    ].join("\n");

    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "leads-" + new Date().toISOString().slice(0, 10) + ".csv";
    link.click();
    URL.revokeObjectURL(url);
  }, [canExportLeads, filteredLeads, selectedLeadKeys]);


  const openLeadDetails = useCallback(async (lead) => {
    const resolvedLeadId = String(lead?._id || "").trim();
    if (!resolvedLeadId) return;

    setSelectedLead(lead);
    setIsDetailsOpen(true);
    setActivityLoading(true);
    setDiaryLoading(true);

    let detailLead = lead;
    try {
      const fullLead = await getLeadById(resolvedLeadId);
      if (fullLead?._id) {
        detailLead = fullLead;
        setLeads((prev) =>
          prev.map((row) => (row._id === fullLead._id ? { ...row, ...fullLead } : row)),
        );
      }
    } catch (detailError) {
      const statusCode = Number(detailError?.response?.status || 0);
      if (statusCode === 404) {
        console.warn("Lead detail not available; returning to lead list");
        setIsDetailsOpen(false);
        setSelectedLead(null);
        setActivities([]);
        setDiaryEntries([]);
        setActivityLoading(false);
        setDiaryLoading(false);
        navigate(currentLeadRouteBase, { replace: true });
        return;
      }
      const message = toErrorMessage(detailError, "Failed to load lead details");
      console.error(`Load lead details failed: ${message}`);
      setError(message);
    }

    const leadSiteLat = toCoordinateNumber(detailLead?.siteLocation?.lat);
    const leadSiteLng = toCoordinateNumber(detailLead?.siteLocation?.lng);

    setSelectedLead(detailLead);
    setNameDraft(String(detailLead?.name || ""));
    setPhoneDraft(String(detailLead?.phone || ""));
    setEmailDraft(String(detailLead?.email || ""));
    setCityDraft(String(detailLead?.city || ""));
    setProjectInterestedDraft(String(detailLead?.projectInterested || ""));
    setClientProfessionDraft(String(detailLead?.clientProfession || ""));
    setStatusDraft(detailLead.status || "NEW");
    setFollowUpDraft(toDateTimeInput(detailLead.nextFollowUp));
    setSiteLatDraft(leadSiteLat === null ? "" : String(leadSiteLat));
    setSiteLngDraft(leadSiteLng === null ? "" : String(leadSiteLng));
    setExecutiveDraft(
      typeof detailLead.assignedTo === "string"
        ? detailLead.assignedTo
        : detailLead.assignedTo?._id || "",
    );
    setTransferReasonDraft("");
    setAssigneeSearchDraft("");
    setRelatedInventoryDraft("");
    setPaymentModeDraft(String(detailLead?.dealPayment?.mode || ""));
    setPaymentTypeDraft(String(detailLead?.dealPayment?.paymentType || ""));
    setPaymentRemainingDraft(
      detailLead?.dealPayment?.remainingAmount === null || detailLead?.dealPayment?.remainingAmount === undefined
        ? ""
        : String(detailLead.dealPayment.remainingAmount),
    );
    setPaymentReferenceDraft(String(detailLead?.dealPayment?.paymentReference || ""));
    setPaymentNoteDraft(String(detailLead?.dealPayment?.note || ""));
    setPaymentApprovalStatusDraft("");
    setPaymentApprovalNoteDraft(String(detailLead?.dealPayment?.approvalNote || ""));
    setBrokerageReceivedDraft(
      detailLead?.brokerageReceived === null || detailLead?.brokerageReceived === undefined
        ? ""
        : String(detailLead.brokerageReceived),
    );
    setBrokerageDistributedDraft(
      detailLead?.brokerageDistributed === null || detailLead?.brokerageDistributed === undefined
        ? "0"
        : String(detailLead.brokerageDistributed),
    );
    setBrokerageExtraDraft(toBrokerageExtraDraft(detailLead));
    setClosureDocumentsDraft(sanitizeClosureDocumentList(detailLead?.closureDocuments));
    setRequirementsDraft(mapLeadRequirementsToDraft(detailLead?.requirements));
    setDiaryDraft("");

    const [timelineResult, diaryResult] = await Promise.allSettled([
      getLeadActivity(resolvedLeadId),
      getLeadDiary(resolvedLeadId),
    ]);

    if (timelineResult.status === "fulfilled") {
      setActivities(Array.isArray(timelineResult.value) ? timelineResult.value : []);
    } else {
      const message = toErrorMessage(timelineResult.reason, "Failed to load activity");
      console.error(`Load lead activity failed: ${message}`);
      setActivities([]);
    }

    if (diaryResult.status === "fulfilled") {
      setDiaryEntries(Array.isArray(diaryResult.value) ? diaryResult.value : []);
    } else {
      const message = toErrorMessage(diaryResult.reason, "Failed to load lead diary");
      console.error(`Load lead diary failed: ${message}`);
      setDiaryEntries([]);
    }

    setActivityLoading(false);
    setDiaryLoading(false);
  }, [currentLeadRouteBase, navigate]);

  const closeDetails = useCallback(() => {
    if (diaryRecognitionRef.current && isDiaryListening) {
      try {
        diaryRecognitionRef.current.stop();
      } catch {
        // no-op
      }
    }
    setIsDetailsOpen(false);
    setSelectedLead(null);
    setActivities([]);
    setDiaryEntries([]);
    setDiaryDraft("");
    setNameDraft("");
    setPhoneDraft("");
    setEmailDraft("");
    setCityDraft("");
    setProjectInterestedDraft("");
    setClientProfessionDraft("");
    setSiteLatDraft("");
    setSiteLngDraft("");
    setRelatedInventoryDraft("");
    setPaymentModeDraft("");
    setPaymentTypeDraft("");
    setPaymentRemainingDraft("");
    setPaymentReferenceDraft("");
    setPaymentNoteDraft("");
    setPaymentApprovalStatusDraft("");
    setPaymentApprovalNoteDraft("");
    setTransferReasonDraft("");
    setAssigneeSearchDraft("");
    setBrokerageReceivedDraft("");
    setBrokerageDistributedDraft("0");
    setBrokerageExtraDraft(EMPTY_BROKERAGE_EXTRA_DRAFT);
    setClosureDocumentsDraft([]);
    setRequirementsDraft(createDefaultLeadRequirementsDraft());
    if (normalizedRouteLeadId) {
      navigate(currentLeadRouteBase);
    }
  }, [currentLeadRouteBase, isDiaryListening, navigate, normalizedRouteLeadId]);

  const handleOpenLeadDetailsPage = useCallback((lead) => {
    const resolvedLeadId = String(lead?._id || "").trim();
    if (!resolvedLeadId) return;
    navigate(`${currentLeadRouteBase}/${resolvedLeadId}`);
  }, [currentLeadRouteBase, navigate]);

  // Clicking a person on My Team opens their synopsis (change request 2B);
  // from there "Open their leads" (or a status) filters the pipeline to them.
  const [synopsisEmployee, setSynopsisEmployee] = useState(null);
  const handleOpenTeamEmployee = useCallback((employee) => {
    if (String(employee?.id || employee?._id || "").trim()) setSynopsisEmployee(employee);
  }, []);
  const openEmployeeLeads = useCallback((employee, status = "") => {
    const employeeId = String(employee?.id || employee?._id || "").trim();
    if (!employeeId) return;
    setSynopsisEmployee(null);
    setAdvancedFilters((previous) => ({ ...previous, assignedTo: employeeId }));
    setStatusFilter(status || "ALL");
    setQuickFilter("");
    setView(PIPELINE_VIEWS.ALL);
  }, []);

  // The "open the close-deal window" flag is used once, then cleared so a
  // refresh or Back does not open the window again.
  const handleCloseDealRequestHandled = useCallback(() => {
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.pathname, location.search, navigate]);

  const handleInlineLeadStatusChange = useCallback(async (lead, nextStatus) => {
    if (!canEditLead) return;
    const leadId = String(lead?._id || "").trim();
    const status = String(nextStatus || "").trim().toUpperCase();
    const previousStatus = String(lead?.status || "NEW").trim().toUpperCase();
    if (!leadId || !LEAD_STATUSES.includes(status) || status === previousStatus) return;
    // Closing needs a property, payment and brokerage, which the list cannot
    // take: open the lead with its close-deal window instead.
    if (["CLOSED", "REQUESTED"].includes(status)) {
      navigate(`${currentLeadRouteBase}/${leadId}`, { state: { openCloseDeal: Date.now() } });
      return;
    }

    setUpdatingStatusId(leadId);
    setError("");
    setLeads((previous) => previous.map((item) => (
      String(item?._id || "") === leadId ? { ...item, status } : item
    )));

    try {
      const updatedLead = await updateLeadStatus(leadId, { status });
      if (updatedLead) {
        setLeads((previous) => previous.map((item) => (
          String(item?._id || "") === leadId ? { ...item, ...updatedLead } : item
        )));
      }
      setSuccess("Lead status updated");
    } catch (updateError) {
      setLeads((previous) => previous.map((item) => (
        String(item?._id || "") === leadId ? { ...item, status: previousStatus } : item
      )));
      const message = toErrorMessage(updateError, "Failed to update lead status");
      console.error(`Inline lead status update failed: ${message}`);
      setError(message);
    } finally {
      setUpdatingStatusId("");
    }
  }, [canEditLead, currentLeadRouteBase, navigate]);

  // Everything both pipeline presentations need. Defined once: the card list
  // and the table are the same list, and a callback that exists on only one of
  // them is a bug that only shows up at one screen width.
  const leadTotalCount =
    leadPagination?.totalItems ?? leadPagination?.total ?? leadPagination?.totalCount ?? 0;

  /*
   * The table's fallback empty state was written for the "Needs action" view
   * ("Every live lead here has a follow-up in the future"), but it was shown for
   * every empty result - so a search that matched nothing told the user their
   * follow-ups were all scheduled. Say what actually happened instead.
   */
  const hasNarrowedLeads = Boolean(
    query.trim()
    || statusFilter !== "ALL"
    || propertySubtypeFilter
    || Object.values(advancedFilters).some(Boolean),
  );

  const pipelineEmptyState = hasNarrowedLeads ? (
    <EmptyState
      icon={SearchIcon}
      title="No leads match these filters"
      description={
        query.trim()
          ? `Nothing matched "${query.trim()}". Try a different name, phone number or project.`
          : "No lead matches the filters you have applied. Clear or widen them to see more."
      }
      actionLabel="Clear all filters"
      onAction={() => {
        setQuery("");
        setAdvancedFilters({});
        setStatusFilter("ALL");
        setPropertySubtypeFilter("");
      }}
    />
  ) : (() => {
    if (view === PIPELINE_VIEWS.NEEDS_ACTION) {
      return <EmptyState title="Nothing needs action" description="Every live lead here has a follow-up in the future. Switch to All leads to see the rest." />;
    }
    if (view === PIPELINE_VIEWS.CLOSED) {
      return <EmptyState title="No closed deals yet" description="Leads appear here once their deal is closed." />;
    }
    if (view === PIPELINE_VIEWS.UNASSIGNED) {
      return <EmptyState title="No unassigned leads" description="Every lead here has an owner." />;
    }
    return (
      <EmptyState
        title="No leads yet"
        description={canSeeTeam
          ? "Add a lead or import a sheet to get started."
          : "Leads assigned to you will appear here."}
      />
    );
  })();

  const handlePipelineLeadTransfer = async (lead, assignedTo, reason) => {
    if (!canAssignLead || !lead?._id) return false;
    if (!assignedTo) {
      setError("Select a user to transfer this lead");
      return false;
    }
    if (!String(reason || "").trim()) {
      setError("Enter a reason before transferring this lead");
      return false;
    }
    try {
      setError("");
      const updatedLead = await assignLead(lead._id, { assignedTo, reason: String(reason).trim() });
      if (updatedLead) {
        setLeads((previous) => previous.map((row) => (row._id === updatedLead._id ? updatedLead : row)));
        if (String(selectedLead?._id || "") === String(updatedLead._id)) setSelectedLead(updatedLead);
      } else {
        await fetchLeads(true);
      }
      setSuccess("Lead transferred");
      return true;
    } catch (transferError) {
      const message = toErrorMessage(transferError, "Failed to transfer lead");
      console.error(`Pipeline transfer failed: ${message}`);
      setError(message);
      return false;
    }
  };

  const selectedLeads = leads.filter((lead) => selectedLeadKeys.includes(String(lead?._id || "")));

  const handleBulkTransferLeads = async (event) => {
    event.preventDefault();
    if (!canAssignLead || !bulkTransferAssignee || !bulkTransferReason.trim() || !selectedLeads.length) return;

    setBulkActionBusy(true);
    setError("");
    const updatedById = new Map();
    const failures = [];
    const total = selectedLeads.length;
    for (const [index, lead] of selectedLeads.entries()) {
      try {
        const updated = await runWithRateLimitRetry(
          () => assignLead(lead._id, {
            assignedTo: bulkTransferAssignee,
            reason: bulkTransferReason.trim(),
          }),
          (seconds) => setSuccess(`Transferred ${index} of ${total}. Waiting ${seconds}s for the server, then continuing...`),
        );
        if (updated) updatedById.set(String(updated._id), updated);
      } catch (transferError) {
        failures.push(`${lead.name || "Lead"}: ${toErrorMessage(transferError, "Transfer failed")}`);
      }
    }
    setSuccess("");
    if (updatedById.size) {
      setLeads((previous) => previous.map((lead) => updatedById.get(String(lead?._id || "")) || lead));
      setSelectedLeadKeys((previous) => previous.filter((id) => !updatedById.has(String(id))));
      setSuccess(`${updatedById.size} lead${updatedById.size === 1 ? "" : "s"} transferred`);
    }
    if (failures.length) setError(`Could not transfer ${failures.length} lead${failures.length === 1 ? "" : "s"}. ${failures.slice(0, 3).join("; ")}`);
    setBulkTransferAssignee("");
    setBulkTransferReason("");
    setIsBulkTransferOpen(false);
    setBulkActionBusy(false);
  };

  // Leads with a closed deal or deal payments are kept for finance and sale
  // records (the server refuses them with 409); the ones the list can already
  // see are skipped before starting.
  const BULK_DELETE_LOCKED_REASON = "Has a closed deal, payments, a sold property or coworking invoices, so it is kept for finance records";
  const bulkDeleteReason = (deleteError) => {
    const status = deleteError?.response?.status;
    if (status === 409) return BULK_DELETE_LOCKED_REASON;
    if (status === 404) return "Already deleted, or no longer exists";
    if (status === 429) return "The server was busy. Try this lead again in a minute";
    return toErrorMessage(deleteError, "Delete failed");
  };

  const handleBulkDeleteLeads = () => {
    if (!canDeleteLead || !selectedLeads.length) return;
    const isLockedForDelete = (lead) =>
      String(lead?.status || "").toUpperCase() === "CLOSED"
      || ["PENDING", "APPROVED"].includes(String(lead?.dealPayment?.approvalStatus || "").toUpperCase());
    setBulkDeleteRun({
      phase: "confirm",
      needsApproval: userRole === "MANAGER",
      items: selectedLeads.map((lead) => {
        const locked = isLockedForDelete(lead);
        return {
          id: String(lead._id),
          name: lead.name || "",
          phone: lead.phone || "",
          status: locked ? "NOT_DELETED" : "PENDING",
          message: locked ? BULK_DELETE_LOCKED_REASON : "",
          preSkipped: locked,
        };
      }),
      current: "",
      waitSeconds: 0,
      stopRequested: false,
      stopped: false,
    });
  };

  const updateBulkDeleteItem = (id, patch) => setBulkDeleteRun((previous) => (previous
    ? { ...previous, items: previous.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) }
    : previous));

  const startBulkDelete = async () => {
    const run = bulkDeleteRun;
    if (!run || run.phase !== "confirm") return;
    const queue = run.items.filter((item) => !item.preSkipped);
    if (!queue.length) return;

    bulkDeleteStopRef.current = false;
    setBulkActionBusy(true);
    setError("");
    setSuccess("");
    setBulkDeleteRun((previous) => ({ ...previous, phase: "running" }));

    const deletedIds = new Set();
    // Leads that leave the selection: deleted, sent for approval, or locked for good.
    const handledIds = new Set(run.items.filter((item) => item.preSkipped).map((item) => item.id));
    let deleted = 0;
    let approvals = 0;
    let stopped = false;

    for (const item of queue) {
      if (bulkDeleteStopRef.current) {
        stopped = true;
        break;
      }
      setBulkDeleteRun((previous) => ({ ...previous, current: item.name || item.phone || "Lead", waitSeconds: 0 }));
      try {
        const result = await runWithRateLimitRetry(
          () => deleteLead(item.id),
          (seconds) => setBulkDeleteRun((previous) => ({ ...previous, waitSeconds: seconds })),
        );
        handledIds.add(item.id);
        if (isDeleteApprovalPending(result)) {
          approvals += 1;
          updateBulkDeleteItem(item.id, { status: "APPROVAL", message: result?.message || "Sent to an Admin for approval" });
        } else {
          deleted += 1;
          deletedIds.add(item.id);
          updateBulkDeleteItem(item.id, { status: "DELETED", message: "Deleted" });
        }
      } catch (deleteError) {
        if (deleteError?.response?.status === 409 || deleteError?.response?.status === 404) handledIds.add(item.id);
        updateBulkDeleteItem(item.id, { status: "NOT_DELETED", message: bulkDeleteReason(deleteError) });
      }
    }

    setBulkDeleteRun((previous) => ({
      ...previous,
      phase: "done",
      current: "",
      waitSeconds: 0,
      stopped,
      items: stopped
        ? previous.items.map((item) => (item.status === "PENDING"
          ? { ...item, status: "STOPPED", message: "Not processed: you stopped the deletion" }
          : item))
        : previous.items,
    }));
    if (deletedIds.size) setLeads((previous) => previous.filter((lead) => !deletedIds.has(String(lead?._id || ""))));
    // Leads that could be retried (network, permission, busy server) stay selected.
    setSelectedLeadKeys((previous) => previous.filter((id) => !handledIds.has(String(id))));

    const parts = [];
    if (deleted) parts.push(`${deleted} deleted`);
    if (approvals) parts.push(`${approvals} sent for Admin approval`);
    // Everything selected that was neither deleted nor sent for approval
    // (locked, failed, or not reached because the user pressed Stop).
    const notDone = run.items.length - deleted - approvals;
    if (notDone) parts.push(`${notDone} not deleted`);
    if (parts.length) setSuccess(`${parts.join(" · ")}. Details are in the delete summary.`);
    setBulkActionBusy(false);
  };

  const stopBulkDelete = () => {
    bulkDeleteStopRef.current = true;
    setBulkDeleteRun((previous) => (previous ? { ...previous, stopRequested: true } : previous));
  };

  const closeBulkDelete = () => {
    if (bulkDeleteRun?.phase === "running") return;
    setBulkDeleteRun(null);
  };

  const pipelineListProps = {
    leads: filteredLeads,
    emptyState: pipelineEmptyState,
    loading,
    nowMs,
    showAssigned: canAssignLead,
    selectedKeys: selectedLeadKeys,
    onSelectionChange: setSelectedLeadKeys,
    onOpenLead: handleOpenLeadDetailsPage,
    onCall: (lead) => {
      const href = getDialerHref(lead?.phone);
      // A call from the CRM is a touch (requirements 16 Oct 2026, section 08).
      if (href && lead?._id) logLeadTouch(lead._id, { channel: "CALL", source: "CRM_ACTION" }).catch(() => {});
      if (href) window.location.href = href;
    },
    onEmail: (lead) => {
      const email = String(lead?.email || "").trim();
      if (email) window.location.href = `mailto:${email}`;
    },
    onCalendar: handleOpenLeadDetailsPage,
    onWhatsApp: (lead) => {
      const href = getWhatsAppHref(lead?.phone);
      if (href && lead?._id) logLeadTouch(lead._id, { channel: "WHATSAPP", source: "CRM_ACTION" }).catch(() => {});
      if (href) window.open(href, "_blank", "noopener");
    },
    // TODO(phase 7): swap for QuickLogPopover once it exists; until then Log
    // opens the record where the diary already lives.
    onLog: handleOpenLeadDetailsPage,
    statusOptions: canEditLead ? LEAD_STATUSES : [],
    onStatusChange: canEditLead ? handleInlineLeadStatusChange : undefined,
    updatingStatusId,
    canAssignLead,
    assignees: executives,
    onTransferLead: handlePipelineLeadTransfer,
  };

  useEffect(() => {
    if (!isRouteDetailsView) {
      return;
    }

    if (loading) return;

    const selectedId = String(selectedLead?._id || "").trim();
    if (selectedId && selectedId === normalizedRouteLeadId && isDetailsOpen) {
      return;
    }

    const targetLead = leads.find(
      (lead) => String(lead?._id || "").trim() === normalizedRouteLeadId,
    );

    if (!targetLead) {
      openLeadDetails({ _id: normalizedRouteLeadId });
      return;
    }

    openLeadDetails(targetLead);
  }, [
    closeDetails,
    isDetailsOpen,
    isRouteDetailsView,
    leads,
    loading,
    normalizedRouteLeadId,
    openLeadDetails,
    selectedLead?._id,
  ]);

  const applyUpdatedLeadState = (updatedLead) => {
    if (!updatedLead) return;

    setLeads((prev) =>
      prev.map((lead) => (lead._id === updatedLead._id ? updatedLead : lead)),
    );
    setSelectedLead(updatedLead);
    setNameDraft(String(updatedLead?.name || ""));
    setPhoneDraft(String(updatedLead?.phone || ""));
    setEmailDraft(String(updatedLead?.email || ""));
    setCityDraft(String(updatedLead?.city || ""));
    setProjectInterestedDraft(String(updatedLead?.projectInterested || ""));
    setClientProfessionDraft(String(updatedLead?.clientProfession || ""));
    setStatusDraft(String(updatedLead.status || "NEW"));
    setFollowUpDraft(toDateTimeInput(updatedLead?.nextFollowUp));

    const nextSiteLat = toCoordinateNumber(updatedLead?.siteLocation?.lat);
    const nextSiteLng = toCoordinateNumber(updatedLead?.siteLocation?.lng);
    setSiteLatDraft(nextSiteLat === null ? "" : String(nextSiteLat));
    setSiteLngDraft(nextSiteLng === null ? "" : String(nextSiteLng));
    setPaymentModeDraft(String(updatedLead?.dealPayment?.mode || ""));
    setPaymentTypeDraft(String(updatedLead?.dealPayment?.paymentType || ""));
    setPaymentRemainingDraft(
      updatedLead?.dealPayment?.remainingAmount === null
      || updatedLead?.dealPayment?.remainingAmount === undefined
        ? ""
        : String(updatedLead.dealPayment.remainingAmount),
    );
    setPaymentReferenceDraft(String(updatedLead?.dealPayment?.paymentReference || ""));
    setPaymentNoteDraft(String(updatedLead?.dealPayment?.note || ""));
    setPaymentApprovalStatusDraft("");
    setPaymentApprovalNoteDraft(String(updatedLead?.dealPayment?.approvalNote || ""));
    setBrokerageReceivedDraft(
      updatedLead?.brokerageReceived === null || updatedLead?.brokerageReceived === undefined
        ? ""
        : String(updatedLead.brokerageReceived),
    );
    setBrokerageDistributedDraft(
      updatedLead?.brokerageDistributed === null || updatedLead?.brokerageDistributed === undefined
        ? "0"
        : String(updatedLead.brokerageDistributed),
    );
    setBrokerageExtraDraft(toBrokerageExtraDraft(updatedLead));
    setClosureDocumentsDraft(sanitizeClosureDocumentList(updatedLead?.closureDocuments));
    setRequirementsDraft(mapLeadRequirementsToDraft(updatedLead?.requirements));
  };



  const handleInventorySelection = (inventoryId, checked = true) => {
    setFormData((prev) => {
      const normalizedInventoryId = String(inventoryId || "").trim();
      const currentRelatedInventoryIds = [
        ...new Set(
          [
            ...(Array.isArray(prev.relatedInventoryIds) ? prev.relatedInventoryIds : []),
            prev.inventoryId,
          ]
            .map((value) => String(value || "").trim())
            .filter(Boolean),
        ),
      ];
      const nextRelatedInventoryIds = checked
        ? [...new Set([...currentRelatedInventoryIds, normalizedInventoryId].filter(Boolean))]
        : currentRelatedInventoryIds.filter((value) => value !== normalizedInventoryId);
      const nextPrimaryInventoryId = checked
        ? (prev.inventoryId || normalizedInventoryId)
        : (prev.inventoryId === normalizedInventoryId ? (nextRelatedInventoryIds[0] || "") : prev.inventoryId);

      if (!checked) {
        return {
          ...prev,
          inventoryId: nextPrimaryInventoryId,
          relatedInventoryIds: nextRelatedInventoryIds,
        };
      }

      const selectedInventory = inventoryOptions.find((item) => item._id === normalizedInventoryId);
      if (!selectedInventory) {
        return {
          ...prev,
          inventoryId: nextPrimaryInventoryId,
          relatedInventoryIds: nextRelatedInventoryIds,
        };
      }

      if (prev.inventoryId && prev.inventoryId !== normalizedInventoryId) {
        return {
          ...prev,
          relatedInventoryIds: nextRelatedInventoryIds,
        };
      }

      const inventoryProjectLabel = getInventoryLeadLabel(selectedInventory);
      const inventorySiteLat = toCoordinateNumber(selectedInventory?.siteLocation?.lat);
      const inventorySiteLng = toCoordinateNumber(selectedInventory?.siteLocation?.lng);
      const inventoryType = String(selectedInventory?.inventoryType || "").trim().toUpperCase();
      const listingType = String(selectedInventory?.type || "").trim().toUpperCase();
      const price = toAmountNumber(selectedInventory?.price);
      const rent = toAmountNumber(selectedInventory?.rent);
      const commercialLayout = selectedInventory?.commercialDetails?.officeLayout || {};
      const commercialAmenities = selectedInventory?.commercialDetails?.amenities || {};
      const commercialBuilding = selectedInventory?.commercialDetails?.buildingDetails || {};
      const residentialDetails = selectedInventory?.residentialDetails || {};
      const residentialAmenities = residentialDetails?.amenities || {};
      // Inventory stores FLAT / HOUSE; the lead form calls them APARTMENT / INDEPENDENT_HOUSE.
      const rawInventorySubtype =
        inventoryType === "COMMERCIAL"
          ? String(selectedInventory?.commercialDetails?.officeType || "").trim().toUpperCase()
          : String(residentialDetails?.propertyType || "").trim().toUpperCase();
      const propertySubtype = inventoryType === "RESIDENTIAL"
        ? ({ FLAT: "APARTMENT", HOUSE: "INDEPENDENT_HOUSE" }[rawInventorySubtype] || rawInventorySubtype)
        : rawInventorySubtype;
      const commercialSeats = toAmountNumber(commercialLayout?.seats);
      const commercialCabins = toAmountNumber(commercialLayout?.totalCabins);
      const commercialConferenceRooms = toAmountNumber(commercialLayout?.conferenceRooms);
      const commercialParkingSlots = toAmountNumber(commercialBuilding?.parkingSlots);
      const commercialParkingType = String(commercialBuilding?.parkingType || "").trim().toUpperCase();
      const residentialFloor = toAmountNumber(selectedInventory?.floorNumber);
      const residentialParking = toAmountNumber(residentialDetails?.parking);

      // Deal type a lead for this listing would have. Commercial rentals are a
      // lease (the commercial dropdown has no "Rent"); Sale & Rent is left to the user.
      let inventoryTransactionType = "";
      if (listingType === "SALE") inventoryTransactionType = "SALE";
      else if (listingType === "RENT") inventoryTransactionType = inventoryType === "COMMERCIAL" ? "LEASE" : "RENT";
      // The lead pays the rent on a rental, not the (zero) sale price.
      let inventoryBudget = null;
      if (inventoryTransactionType === "SALE") inventoryBudget = price;
      else if (inventoryTransactionType) inventoryBudget = rent;

      // Linking a property only fills what the user has not entered yet; it
      // never overwrites a requirement that was already typed.
      const isBlank = (value) => String(value ?? "").trim() === "";
      const keepOrFill = (previousValue, nextValue) => (isBlank(previousValue) ? nextValue : previousValue);
      const previousSubtypeData = prev.requirementsSubtypeData || {};
      const hasTypedSubtypeData = Object.values(previousSubtypeData)
        .some((value) => value !== false && !isBlank(value));
      const hasTypedRequirement =
        !isBlank(prev.requirementsPropertySubtype)
        || !isBlank(prev.requirementsTransactionType)
        || !isBlank(prev.requirementsBudgetMin)
        || !isBlank(prev.requirementsBudgetMax)
        || hasTypedSubtypeData;
      const nextInventoryType = !hasTypedRequirement && ["COMMERCIAL", "RESIDENTIAL"].includes(inventoryType)
        ? inventoryType
        : prev.requirementsInventoryType;
      const nextPropertySubtype = !isBlank(prev.requirementsPropertySubtype)
        ? prev.requirementsPropertySubtype
        : (nextInventoryType === inventoryType && getPropertySubtypeConfig(inventoryType, propertySubtype)
          ? propertySubtype
          : prev.requirementsPropertySubtype);
      // Copy the property's own details (BHK, seats, plot size...) only when the
      // lead has none yet and uses the same property type.
      const leadSubtypeConfig = getPropertySubtypeConfig(nextInventoryType, nextPropertySubtype);
      const inventorySubtypeData = (
        inventoryType === "COMMERCIAL"
          ? selectedInventory?.commercialDetails?.subtypeData
          : residentialDetails?.subtypeData
      ) || {};
      const prefilledSubtypeData = leadSubtypeConfig && nextPropertySubtype === propertySubtype
        ? Object.fromEntries(
          (leadSubtypeConfig.fields || [])
            .filter((field) => inventorySubtypeData[field.key] !== undefined && !isBlank(inventorySubtypeData[field.key]))
            .map((field) => [field.key, inventorySubtypeData[field.key]]),
        )
        : {};
      const hasTypedBudget = !isBlank(prev.requirementsBudgetMin) || !isBlank(prev.requirementsBudgetMax);
      const fillBudget = !hasTypedBudget && inventoryBudget !== null && inventoryBudget > 0;
      const fillFlag = (previousValue, inventoryValue) => (hasTypedRequirement ? previousValue : Boolean(inventoryValue));
      const fillNumber = (previousValue, inventoryValue) =>
        keepOrFill(previousValue, inventoryValue === null ? "" : String(inventoryValue));

      return {
        ...prev,
        inventoryId: normalizedInventoryId,
        relatedInventoryIds: nextRelatedInventoryIds,
        projectInterested: keepOrFill(prev.projectInterested, inventoryProjectLabel || ""),
        city: keepOrFill(prev.city, getInventoryLeadCity(selectedInventory) || ""),
        siteLat: keepOrFill(prev.siteLat, inventorySiteLat === null ? "" : String(inventorySiteLat)),
        siteLng: keepOrFill(prev.siteLng, inventorySiteLng === null ? "" : String(inventorySiteLng)),
        requirementsInventoryType: nextInventoryType,
        requirementsPropertySubtype: nextPropertySubtype,
        requirementsSubtypeData: hasTypedSubtypeData ? previousSubtypeData : prefilledSubtypeData,
        requirementsTransactionType: keepOrFill(prev.requirementsTransactionType, inventoryTransactionType),
        requirementsFurnishingStatus: keepOrFill(
          prev.requirementsFurnishingStatus,
          String(selectedInventory?.furnishingStatus || "").trim().toUpperCase(),
        ),
        requirementsBudgetMin: fillBudget ? String(inventoryBudget) : prev.requirementsBudgetMin,
        requirementsBudgetMax: fillBudget ? String(inventoryBudget) : prev.requirementsBudgetMax,
        requirementsCommercialSeats: fillNumber(prev.requirementsCommercialSeats, commercialSeats),
        requirementsCommercialCabins: fillNumber(prev.requirementsCommercialCabins, commercialCabins),
        requirementsCommercialConferenceRooms: fillNumber(prev.requirementsCommercialConferenceRooms, commercialConferenceRooms),
        requirementsCommercialParkingAvailable: fillFlag(
          prev.requirementsCommercialParkingAvailable,
          (commercialParkingSlots !== null && commercialParkingSlots > 0)
          || (Boolean(commercialParkingType) && commercialParkingType !== "NONE"),
        ),
        requirementsCommercialPantry: fillFlag(prev.requirementsCommercialPantry, commercialAmenities?.pantry),
        requirementsCommercialReceptionArea: fillFlag(prev.requirementsCommercialReceptionArea, commercialAmenities?.receptionArea),
        requirementsCommercialWaitingArea: fillFlag(prev.requirementsCommercialWaitingArea, commercialAmenities?.waitingArea),
        requirementsCommercialCafeteria: fillFlag(prev.requirementsCommercialCafeteria, commercialAmenities?.cafeteria),
        requirementsCommercialServerRoom: fillFlag(prev.requirementsCommercialServerRoom, commercialAmenities?.serverRoom),
        requirementsCommercialStorageRoom: fillFlag(prev.requirementsCommercialStorageRoom, commercialAmenities?.storageRoom),
        requirementsCommercialBreakoutArea: fillFlag(prev.requirementsCommercialBreakoutArea, commercialAmenities?.breakoutArea),
        requirementsCommercialLiftAvailable: fillFlag(prev.requirementsCommercialLiftAvailable, commercialAmenities?.liftAvailable),
        requirementsCommercialPowerBackup: fillFlag(prev.requirementsCommercialPowerBackup, commercialAmenities?.powerBackup),
        requirementsCommercialCentralAC: fillFlag(prev.requirementsCommercialCentralAC, commercialAmenities?.centralAC),
        requirementsCommercialFireSafety: fillFlag(prev.requirementsCommercialFireSafety, commercialBuilding?.fireSafety),
        requirementsCommercialReadyToMove: fillFlag(prev.requirementsCommercialReadyToMove, commercialAmenities?.readyToMove),
        requirementsCommercialUnderConstruction: fillFlag(prev.requirementsCommercialUnderConstruction, commercialAmenities?.underConstruction),
        requirementsResidentialBhkType: keepOrFill(
          prev.requirementsResidentialBhkType,
          String(residentialDetails?.bhkType || "").trim().toUpperCase(),
        ),
        requirementsResidentialFloor: fillNumber(prev.requirementsResidentialFloor, residentialFloor),
        requirementsResidentialAmenityLift: fillFlag(prev.requirementsResidentialAmenityLift, residentialAmenities?.lift),
        requirementsResidentialAmenitySecurity: fillFlag(prev.requirementsResidentialAmenitySecurity, residentialAmenities?.security),
        requirementsResidentialAmenityGym: fillFlag(prev.requirementsResidentialAmenityGym, residentialAmenities?.gym),
        requirementsResidentialAmenitySwimmingPool: fillFlag(prev.requirementsResidentialAmenitySwimmingPool, residentialAmenities?.swimmingPool),
        requirementsResidentialAmenityClubhouse: fillFlag(prev.requirementsResidentialAmenityClubhouse, residentialAmenities?.clubhouse),
        requirementsResidentialAmenityPowerBackup: fillFlag(prev.requirementsResidentialAmenityPowerBackup, residentialAmenities?.powerBackup),
        requirementsResidentialAmenityParking: fillFlag(
          prev.requirementsResidentialAmenityParking,
          residentialParking !== null && residentialParking > 0,
        ),
        requirementsResidentialAmenityStudyRoom: fillFlag(prev.requirementsResidentialAmenityStudyRoom, residentialDetails?.studyRoom),
        requirementsResidentialAmenityServantRoom: fillFlag(prev.requirementsResidentialAmenityServantRoom, residentialDetails?.servantRoom),
        requirementsResidentialAmenityModularKitchen: fillFlag(prev.requirementsResidentialAmenityModularKitchen, residentialAmenities?.modularKitchen),
        requirementsResidentialAmenityElectricityBackup: fillFlag(prev.requirementsResidentialAmenityElectricityBackup, residentialDetails?.utilities?.electricityBackup),
        requirementsResidentialAmenityGasPipeline: fillFlag(prev.requirementsResidentialAmenityGasPipeline, residentialDetails?.utilities?.gasPipeline),
      };
    });
  };

  const handleSaveLead = async () => {
    if (!canAddLeadAllowed) return;

    if (!formData.name.trim() || !formData.phone.trim()) {
      setError("Name and phone are required");
      return;
    }

    if (!isValidLeadPhone(formData.phone)) {
      setError(LEAD_PHONE_ERROR);
      return;
    }

    const parsedSiteLat = toCoordinateNumber(formData.siteLat);
    const parsedSiteLng = toCoordinateNumber(formData.siteLng);
    const hasAnySiteCoordinate =
      parsedSiteLat !== null || parsedSiteLng !== null;

    if (
      hasAnySiteCoordinate
      && (parsedSiteLat === null || parsedSiteLng === null)
    ) {
      setError("Enter valid site latitude and longitude");
      return;
    }

    const requirementValidationError = validateLeadRequirementDraft({
      inventoryType: formData.requirementsInventoryType,
      propertySubtype: formData.requirementsPropertySubtype,
      budgetMin: formData.requirementsBudgetMin,
      budgetMax: formData.requirementsBudgetMax,
      subtypeData: formData.requirementsSubtypeData,
    });
    if (requirementValidationError) {
      setError(requirementValidationError);
      return;
    }

    try {
      setSavingLead(true);
      setError("");

      const payload = {
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        email: formData.email.trim(),
        city: formData.city.trim(),
        preferredLocations: toPreferredLocationsList(formData.preferredLocations),
        projectInterested: formData.projectInterested.trim(),
        clientProfession: formData.clientProfession.trim(),
      };

      const relatedInventoryIds = [
        ...new Set(
          [
            formData.inventoryId,
            ...(Array.isArray(formData.relatedInventoryIds) ? formData.relatedInventoryIds : []),
          ]
            .map((value) => String(value || "").trim())
            .filter(Boolean),
        ),
      ];

      if (formData.inventoryId) {
        payload.inventoryId = formData.inventoryId;
      }
      if (relatedInventoryIds.length) {
        payload.relatedInventoryIds = relatedInventoryIds;
      }

      if (hasAnySiteCoordinate) {
        payload.siteLocation = {
          lat: parsedSiteLat,
          lng: parsedSiteLng,
          radiusMeters: SITE_VISIT_RADIUS_METERS,
        };
      }

      if (hasLeadRequirements(formData)) {
        const propertySubtype = String(formData.requirementsPropertySubtype || "").trim().toUpperCase();
        payload.requirements = {
          inventoryType: String(formData.requirementsInventoryType || "").trim().toUpperCase(),
          propertySubtype,
          subtypeData: sanitizeRequirementSubtypeData(formData.requirementsSubtypeData),
          transactionType: toLeadDealType(formData.requirementsTransactionType, formData.requirementsInventoryType, propertySubtype),
          furnishingStatus: requirementFurnishing(formData.requirementsInventoryType, formData.requirementsFurnishingStatus),
          budgetMin: toAmountNumber(formData.requirementsBudgetMin),
          budgetMax: toAmountNumber(formData.requirementsBudgetMax),
          areaMin: null,
          areaMax: null,
          areaUnit: null,
        };

        if (!propertySubtype) {
          payload.requirements.commercial = {
            seats: toAmountNumber(formData.requirementsCommercialSeats),
            cabins: toAmountNumber(formData.requirementsCommercialCabins),
            conferenceRooms: toAmountNumber(formData.requirementsCommercialConferenceRooms),
            conferenceSeats: toAmountNumber(formData.requirementsCommercialConferenceSeats),
            parkingAvailable: Boolean(formData.requirementsCommercialParkingAvailable),
            pantry: Boolean(formData.requirementsCommercialPantry),
            receptionArea: Boolean(formData.requirementsCommercialReceptionArea),
            waitingArea: Boolean(formData.requirementsCommercialWaitingArea),
            cafeteria: Boolean(formData.requirementsCommercialCafeteria),
            serverRoom: Boolean(formData.requirementsCommercialServerRoom),
            storageRoom: Boolean(formData.requirementsCommercialStorageRoom),
            breakoutArea: Boolean(formData.requirementsCommercialBreakoutArea),
            liftAvailable: Boolean(formData.requirementsCommercialLiftAvailable),
            powerBackup: Boolean(formData.requirementsCommercialPowerBackup),
            centralAC: Boolean(formData.requirementsCommercialCentralAC),
            fireSafety: Boolean(formData.requirementsCommercialFireSafety),
            readyToMove: Boolean(formData.requirementsCommercialReadyToMove),
            underConstruction: Boolean(formData.requirementsCommercialUnderConstruction),
          };
          payload.requirements.residential = {
            bhkType: String(formData.requirementsResidentialBhkType || "").trim().toUpperCase(),
            floor: toAmountNumber(formData.requirementsResidentialFloor),
            amenities: {
              lift: Boolean(formData.requirementsResidentialAmenityLift),
              security: Boolean(formData.requirementsResidentialAmenitySecurity),
              gym: Boolean(formData.requirementsResidentialAmenityGym),
              swimmingPool: Boolean(formData.requirementsResidentialAmenitySwimmingPool),
              clubhouse: Boolean(formData.requirementsResidentialAmenityClubhouse),
              powerBackup: Boolean(formData.requirementsResidentialAmenityPowerBackup),
              parking: Boolean(formData.requirementsResidentialAmenityParking),
              studyRoom: Boolean(formData.requirementsResidentialAmenityStudyRoom),
              servantRoom: Boolean(formData.requirementsResidentialAmenityServantRoom),
              modularKitchen: Boolean(formData.requirementsResidentialAmenityModularKitchen),
              electricityBackup: Boolean(formData.requirementsResidentialAmenityElectricityBackup),
              gasPipeline: Boolean(formData.requirementsResidentialAmenityGasPipeline),
            },
          };
        }
      }

      applyCoworkingLeadFields(payload, formData);
      // Starting status chosen in the Add Lead form; the backend checks it.
      payload.status = String(formData.leadStatus || "NEW").toUpperCase();
      // Only a site visit needs a date when the lead is added.
      if (payload.status === "SITE_VISIT_SCHEDULED" && formData.leadStatusDate) payload.nextFollowUp = formData.leadStatusDate;
      // When the lead actually came in; empty means "now".
      if (formData.leadAt) payload.leadAt = formData.leadAt;

      const created = await createLead(payload);

      if (created) {
        setLeads((prev) => [created, ...prev]);
      } else {
        await fetchLeads(true);
      }

      setIsAddModalOpen(false);
      setFormData(getDefaultFormDataForRoleType());
      setSuccess("Lead created successfully");
    } catch (saveError) {
      const message = toErrorMessage(saveError, "Failed to save lead");
      console.error(`Create lead failed: ${message}`);
      setError(message);
    } finally {
      setSavingLead(false);
    }
  };

  const handleDeleteLead = async () => {
    if (!selectedLead?._id || !canDeleteLead) return;
    const leadName = String(selectedLead?.name || "this lead").trim();
    const needsApproval = userRole === "MANAGER";
    const confirmed = window.confirm(
      needsApproval
        ? `Ask an Admin to delete "${leadName}"? The lead stays until an Admin approves.`
        : `Delete "${leadName}" permanently? This cannot be undone.`,
    );
    if (!confirmed) return;

    try {
      setError("");
      const result = await deleteLead(selectedLead._id);
      if (isDeleteApprovalPending(result)) {
        setSuccess(deleteOutcomeMessage(result));
        return;
      }
      const deletedLeadId = String(selectedLead._id);
      setLeads((prev) => prev.filter((lead) => String(lead?._id || "") !== deletedLeadId));
      closeDetails();
      setSuccess("Lead deleted");
    } catch (deleteError) {
      setError(toErrorMessage(deleteError, "Failed to delete lead"));
    }
  };

  const handleOpenEditLeadForm = () => {
    if (!selectedLead || !canEditLead) return;
    setFormData(mapLeadToFormData(selectedLead));
    setIsEditLeadModalOpen(true);
  };

  const handleSaveEditedLead = async () => {
    if (!selectedLead || !canEditLead) return;

    if (!formData.name.trim() || !formData.phone.trim()) {
      setError("Name and phone are required");
      return;
    }

    if (!isValidLeadPhone(formData.phone)) {
      setError(LEAD_PHONE_ERROR);
      return;
    }

    const { payload, parsedSiteLat, parsedSiteLng, hasAnySiteCoordinate } =
      buildLeadFormPayload(formData);

    if (
      canConfigureSiteLocation
      && hasAnySiteCoordinate
      && (parsedSiteLat === null || parsedSiteLng === null)
    ) {
      setError("Enter valid site latitude and longitude");
      return;
    }

    const requirementValidationError = validateLeadRequirementDraft({
      inventoryType: formData.requirementsInventoryType,
      propertySubtype: formData.requirementsPropertySubtype,
      budgetMin: formData.requirementsBudgetMin,
      budgetMax: formData.requirementsBudgetMax,
      subtypeData: formData.requirementsSubtypeData,
    });
    if (requirementValidationError) {
      setError(requirementValidationError);
      return;
    }

    payload.status = statusDraft || selectedLead?.status || "NEW";
    if (!canConfigureSiteLocation) {
      delete payload.siteLocation;
    }
    if (String(followUpDraft || "").trim()) {
      payload.nextFollowUp = String(followUpDraft || "").trim();
    } else if (selectedLead?.nextFollowUp) {
      // Follow-up was marked complete (date cleared): tell the server to clear it.
      payload.nextFollowUp = "";
    }

    try {
      setSavingUpdates(true);
      setError("");
      const updatedLead = await updateLeadStatus(selectedLead._id, payload);

      if (updatedLead) {
        applyUpdatedLeadState(updatedLead);
      } else {
        await fetchLeads(true);
      }

      setIsEditLeadModalOpen(false);
      setFormData(getDefaultFormDataForRoleType());
      setSuccess("Lead updated");
    } catch (updateError) {
      const message = toErrorMessage(updateError, "Failed to update lead");
      console.error(`Edit lead form save failed: ${message}`);
      setError(message);
    } finally {
      setSavingUpdates(false);
    }
  };

  // Clears the file, its check and any report; keeps sheet type and assignment choice.
  const resetBulkUploadForm = () => {
    setBulkUploadText("");
    setBulkUploadParsedRows(null);
    setBulkUploadFileName("");
    setBulkUploadSkipped([]);
    setBulkUploadParseError("");
    setBulkUploadReport(null);
  };

  const closeBulkUploadModal = () => {
    if (bulkUploading) return;
    setIsBulkUploadModalOpen(false);
    if (bulkUploadReport) resetBulkUploadForm();
  };

  const handleBulkUploadFileSelect = async (file) => {
    if (!file) return;
    const skipped = [];
    setBulkUploadReport(null);
    setBulkUploadFileName(String(file.name || ""));

    try {
      const extension = String(file.name || "").split(".").pop()?.toLowerCase();
      if (["xlsx", "xls"].includes(extension)) {
        const rows = await parseBulkLeadWorkbookRows(file, bulkUploadSheetType, skipped);
        setBulkUploadParsedRows(rows);
        setBulkUploadText(`Parsed ${rows.length} lead rows from ${file.name}`);
      } else {
        const csvText = String((await file.text()) || "");
        setBulkUploadText(csvText);
        const rows = parseBulkLeadCsvRows(csvText, bulkUploadSheetType, skipped);
        setBulkUploadParsedRows(rows);
      }
      setBulkUploadSkipped(skipped);
      setBulkUploadParseError("");
      setError("");
    } catch (parseError) {
      setBulkUploadParsedRows(null);
      setBulkUploadSkipped(skipped);
      setBulkUploadParseError(toErrorMessage(parseError, "Unable to read the selected file"));
    }
  };

  const handleBulkUploadLeads = async () => {
    if (!canBulkUploadAllowed) return;
    if (canChooseBulkAssignment && bulkAssignMode === "USER" && !bulkAssignUserId) {
      setError("Choose the person to assign these leads to, or switch to auto-assign");
      return;
    }

    try {
      setBulkUploading(true);
      setError("");
      setSuccess("");

      let rows = bulkUploadParsedRows;
      let skipped = bulkUploadSkipped;
      if (!Array.isArray(rows)) {
        skipped = [];
        try {
          rows = parseBulkLeadCsvRows(bulkUploadText, bulkUploadSheetType, skipped);
        } catch (parseError) {
          setBulkUploadSkipped(skipped);
          setBulkUploadParseError(toErrorMessage(parseError, "Unable to read the pasted CSV"));
          return;
        }
      }
      const assignment = canChooseBulkAssignment
        ? (bulkAssignMode === "USER" ? { mode: "USER", userId: bulkAssignUserId } : { mode: "AUTO" })
        : null;
      // Sent in batches (see bulkUploadBatches.js) so the window shows real progress.
      bulkUploadStopRef.current = false;
      const { stoppedRows, ...merged } = await runBulkUploadInBatches({
        rows,
        assignment,
        send: bulkUploadLeads,
        retry: runWithRateLimitRetry,
        onProgress: (patch) => setBulkUploadProgress((previous) => ({ stopRequested: false, ...(previous || {}), ...patch })),
        shouldStop: () => bulkUploadStopRef.current,
        describeError: (batchError) => toErrorMessage(batchError, "the server did not accept this batch"),
      });
      const totals = { created: merged.createdCount, updated: merged.updatedCount, failed: merged.failedCount };
      const allSkipped = [...skipped, ...stoppedRows];

      await fetchLeads(true);

      const skippedRows = allSkipped.filter((row) => row.sourceRow).length;
      // Every row's outcome is in the report that now opens in the modal.
      setBulkUploadReport({
        ...merged,
        skipped: allSkipped,
        stopped: stoppedRows.length > 0,
        fileName: bulkUploadFileName,
        sheetLabel: availableBulkSheetTypes.find((option) => option.value === bulkUploadSheetType)?.label || bulkUploadSheetType,
        uploadedAt: new Date().toISOString(),
      });
      setSuccess(
        `${stoppedRows.length ? "Bulk upload stopped" : "Bulk upload complete"}: ${totals.created} created, ${totals.updated} updated, ${totals.failed} failed${skippedRows ? `, ${skippedRows} not uploaded` : ""}. See the report for every row.`,
      );
    } catch (uploadError) {
      const message = toErrorMessage(uploadError, "Failed to bulk upload leads");
      console.error(`Bulk upload leads failed: ${message}`);
      setError(message);
    } finally {
      setBulkUploading(false);
      setBulkUploadProgress(null);
    }
  };

  const stopBulkUpload = () => {
    bulkUploadStopRef.current = true;
    setBulkUploadProgress((previous) => (previous ? { ...previous, stopRequested: true } : previous));
  };

  const handleUpdateLead = async () => {
    if (!selectedLead) return;

    try {
      setSavingUpdates(true);
      setError("");

      const parsedSiteLat = toCoordinateNumber(siteLatDraft);
      const parsedSiteLng = toCoordinateNumber(siteLngDraft);
      const hasAnySiteCoordinate =
        parsedSiteLat !== null || parsedSiteLng !== null;
      const normalizedStatusDraft = String(statusDraft || "").trim().toUpperCase();
      const normalizedLeadStatus = String(selectedLead?.status || "").trim().toUpperCase();
      const normalizedNameDraft = String(nameDraft || "").trim();
      const normalizedPhoneDraft = String(phoneDraft || "").trim();
      const normalizedExistingPhone = String(selectedLead?.phone || "").trim();
      const normalizedEmailDraft = String(emailDraft || "").trim();
      const normalizedCityDraft = String(cityDraft || "").trim();
      const normalizedProjectInterestedDraft = String(projectInterestedDraft || "").trim();
      const normalizedClientProfessionDraft = String(clientProfessionDraft || "").trim();
      const normalizedFollowUpDraft = String(followUpDraft || "").trim();
      const hasFollowUpDraft = normalizedFollowUpDraft.length > 0;
      const parsedFollowUpDate = hasFollowUpDraft ? new Date(normalizedFollowUpDraft) : null;
      const parsedPaymentRemaining = toAmountNumber(paymentRemainingDraft);
      const existingPaymentRemaining = toAmountNumber(selectedLead?.dealPayment?.remainingAmount);
      const normalizedPaymentMode = String(paymentModeDraft || "").trim().toUpperCase();
      const normalizedPaymentType = String(paymentTypeDraft || "").trim().toUpperCase();
      const existingPaymentType = String(selectedLead?.dealPayment?.paymentType || "").trim().toUpperCase();
      const effectivePaymentType = normalizedPaymentType || existingPaymentType;
      const effectiveRemainingAmount =
        effectivePaymentType === "PARTIAL"
          ? (paymentRemainingDraft !== "" ? parsedPaymentRemaining : existingPaymentRemaining)
          : 0;
      const parsedBrokerageReceived = toAmountNumber(brokerageReceivedDraft);
      const parsedBrokerageDistributed = brokerageDistributedDraft === ""
        ? 0
        : toAmountNumber(brokerageDistributedDraft);
      const existingBrokerageReceived = toAmountNumber(selectedLead?.brokerageReceived);
      const effectiveBrokerageReceived =
        brokerageReceivedDraft !== "" ? parsedBrokerageReceived : existingBrokerageReceived;
      const normalizedApprovalStatus = String(paymentApprovalStatusDraft || "")
        .trim()
        .toUpperCase();
      const trimmedPaymentReference = String(paymentReferenceDraft || "").trim();
      const trimmedPaymentNote = String(paymentNoteDraft || "").trim();
      const trimmedApprovalNote = String(paymentApprovalNoteDraft || "").trim();
      const isClosedFlow =
        ["CLOSED", "REQUESTED"].includes(normalizedStatusDraft)
        || ["CLOSED", "REQUESTED"].includes(normalizedLeadStatus);
      const isClosingDealIntent =
        (
          normalizedStatusDraft === "CLOSED"
          && normalizedLeadStatus !== "CLOSED"
        )
        || (
          canReviewDealPayment
          && normalizedApprovalStatus === "APPROVED"
          && normalizedLeadStatus !== "CLOSED"
        );
      const isExecutiveClosingDeal =
        isExecutiveUser
        && normalizedStatusDraft === "CLOSED"
        && normalizedLeadStatus !== "CLOSED";
      const requiresRemainingPaymentFollowUp =
        isClosedFlow
        && effectivePaymentType === "PARTIAL"
        && Number.isFinite(effectiveRemainingAmount)
        && effectiveRemainingAmount > 0;

      if (
        canConfigureSiteLocation
        && hasAnySiteCoordinate
        && (parsedSiteLat === null || parsedSiteLng === null)
      ) {
        setError("Enter valid site latitude and longitude");
        setSavingUpdates(false);
        return;
      }

      if (!normalizedNameDraft) {
        setError("Name is required");
        setSavingUpdates(false);
        return;
      }

      if (
        normalizedPhoneDraft !== normalizedExistingPhone
        && !isValidLeadPhone(normalizedPhoneDraft)
      ) {
        setError(LEAD_PHONE_ERROR);
        setSavingUpdates(false);
        return;
      }

      if (hasFollowUpDraft && Number.isNaN(parsedFollowUpDate?.getTime())) {
        setError("Enter a valid follow-up date and time");
        setSavingUpdates(false);
        return;
      }

      if (trimmedPaymentNote.length > MAX_PAYMENT_NOTE_LENGTH) {
        setError(`Payment note can be up to ${MAX_PAYMENT_NOTE_LENGTH} characters only`);
        setSavingUpdates(false);
        return;
      }

      if (trimmedApprovalNote.length > MAX_PAYMENT_NOTE_LENGTH) {
        setError(`Approval note can be up to ${MAX_PAYMENT_NOTE_LENGTH} characters only`);
        setSavingUpdates(false);
        return;
      }

      if (isExecutiveClosingDeal) {
        if (!normalizedPaymentMode) {
          setError("Payment mode is required when closing the deal");
          setSavingUpdates(false);
          return;
        }
        if (!normalizedPaymentType) {
          setError("Payment type is required when closing the deal");
          setSavingUpdates(false);
          return;
        }
      }

      if (
        isClosedFlow
        && effectivePaymentType === "PARTIAL"
        && (effectiveRemainingAmount === null || effectiveRemainingAmount <= 0)
      ) {
        setError("Enter remaining amount greater than 0 for partial payment");
        setSavingUpdates(false);
        return;
      }

      if (isClosingDealIntent && (effectiveBrokerageReceived === null || effectiveBrokerageReceived < 0)) {
        setError("Brokerage Received is required and cannot be negative when closing the deal");
        setSavingUpdates(false);
        return;
      }

      if (isClosedFlow && (parsedBrokerageDistributed === null || parsedBrokerageDistributed < 0)) {
        setError("Brokerage Distributed cannot be negative");
        setSavingUpdates(false);
        return;
      }

      if (requiresRemainingPaymentFollowUp && !hasFollowUpDraft) {
        setError("Set follow-up date/time for remaining payment collection");
        setSavingUpdates(false);
        return;
      }

      if (
        isExecutiveUser
        && isClosedFlow
        && normalizedPaymentMode
        && normalizedPaymentMode !== "CASH"
        && !trimmedPaymentReference
      ) {
        setError("UTR / transaction / cheque number is required for non-cash payment");
        setSavingUpdates(false);
        return;
      }

      if (
        canReviewDealPayment
        && normalizedApprovalStatus
        && !["APPROVED", "REJECTED"].includes(normalizedApprovalStatus)
      ) {
        setError("Admin decision must be Approve or Reject");
        setSavingUpdates(false);
        return;
      }

      const requirementValidationError = validateLeadRequirementDraft(requirementsDraft);
      if (requirementValidationError) {
        setError(requirementValidationError);
        setSavingUpdates(false);
        return;
      }

      const payload = {
        name: normalizedNameDraft,
        phone: normalizedPhoneDraft,
        email: normalizedEmailDraft,
        city: normalizedCityDraft,
        projectInterested: normalizedProjectInterestedDraft,
        clientProfession: normalizedClientProfessionDraft,
        status: statusDraft,
        requirements: buildLeadRequirementsPayloadFromDraft(requirementsDraft),
      };

      if (hasFollowUpDraft) {
        payload.nextFollowUp = normalizedFollowUpDraft;
      } else if (selectedLead?.nextFollowUp) {
        // Follow-up was marked complete (date cleared): tell the server to clear it.
        payload.nextFollowUp = "";
      }

      if (canConfigureSiteLocation && hasAnySiteCoordinate) {
        payload.siteLocation = {
          lat: parsedSiteLat,
          lng: parsedSiteLng,
          radiusMeters: SITE_VISIT_RADIUS_METERS,
        };
      }

      if (isClosedFlow) {
        const dealPaymentPayload = {};

        if (normalizedPaymentMode) {
          dealPaymentPayload.mode = normalizedPaymentMode;
        }

        if (normalizedPaymentType) {
          dealPaymentPayload.paymentType = normalizedPaymentType;
        }

        if (effectivePaymentType === "FULL") {
          dealPaymentPayload.remainingAmount = 0;
        } else if (effectivePaymentType === "PARTIAL" && effectiveRemainingAmount !== null) {
          dealPaymentPayload.remainingAmount = effectiveRemainingAmount;
        }

        if (normalizedPaymentMode === "CASH") {
          dealPaymentPayload.paymentReference = "";
        } else if (trimmedPaymentReference) {
          dealPaymentPayload.paymentReference = trimmedPaymentReference;
        }

        if (trimmedPaymentNote) {
          dealPaymentPayload.note = trimmedPaymentNote;
        }

        if (canReviewDealPayment) {
          if (normalizedApprovalStatus) {
            dealPaymentPayload.approvalStatus = normalizedApprovalStatus;
          }
          if (trimmedApprovalNote) {
            dealPaymentPayload.approvalNote = trimmedApprovalNote;
          }
        }

        if (Object.keys(dealPaymentPayload).length > 0) {
          payload.dealPayment = dealPaymentPayload;
        }

        if (isClosingDealIntent || brokerageReceivedDraft !== "" || brokerageDistributedDraft !== "") {
          if (effectiveBrokerageReceived !== null) {
            payload.brokerageReceived = effectiveBrokerageReceived;
          }
          payload.brokerageDistributed = parsedBrokerageDistributed || 0;
        }
        Object.assign(payload, toBrokerageExtraPayload(brokerageExtraDraft, selectedLead));
      }

      if (String(statusDraft || "").toUpperCase() === "CLOSED") {
        payload.closureDocuments = sanitizeClosureDocumentList(closureDocumentsDraft);
      }

      const updatedLead = await updateLeadStatus(selectedLead._id, payload);

      if (!updatedLead) {
        await fetchLeads(true);
        setSuccess("Lead updated");
        return;
      }

      applyUpdatedLeadState(updatedLead);
      setSuccess("Lead updated");
    } catch (updateError) {
      const message = toErrorMessage(updateError, "Failed to update lead");
      console.error(`Update lead failed: ${message}`);
      setError(message);
    } finally {
      setSavingUpdates(false);
    }
  };

  const handleAssignLead = async () => {
    if (!canAssignLead || !selectedLead) return;
    if (!executiveDraft) {
      setError("Select a user to transfer this lead");
      return;
    }
    if (!String(transferReasonDraft || "").trim()) {
      setError("Enter a reason before transferring this lead");
      return;
    }
    try {
      setAssigning(true);
      setError("");

      const updatedLead = await assignLead(selectedLead._id, {
        assignedTo: executiveDraft,
        reason: transferReasonDraft,
      });

      if (!updatedLead) {
        await fetchLeads(true);
        setIsDetailsOpen(false);
        setSelectedLead(null);
        setTransferReasonDraft("");
        setAssigneeSearchDraft("");
        setSuccess("Lead is transferred");
        navigate(currentLeadRouteBase);
        return;
      }

      setLeads((prev) =>
        prev.map((lead) => (lead._id === updatedLead._id ? updatedLead : lead)),
      );
      setSelectedLead(updatedLead);
      setExecutiveDraft(
        typeof updatedLead.assignedTo === "string"
          ? updatedLead.assignedTo
          : updatedLead.assignedTo?._id || "",
      );
      setTransferReasonDraft("");
      setAssigneeSearchDraft("");
      setIsDetailsOpen(false);
      setSelectedLead(null);
      setSuccess("Lead is transferred");
      navigate(currentLeadRouteBase);
      await fetchLeads(true);
    } catch (assignError) {
      const message = toErrorMessage(assignError, "Failed to transfer lead");
      console.error(`Transfer lead failed: ${message}`);
      setError(message);
    } finally {
      setAssigning(false);
    }
  };

  const handleLinkPropertyToLead = async (inventoryIdOverride = "") => {
    const inventoryId = String(inventoryIdOverride || relatedInventoryDraft || "").trim();
    if (!selectedLead || !inventoryId) return;

    const selectedInventory = inventoryOptions.find(
      (inventory) => String(inventory?._id || "") === inventoryId,
    );
    if (!selectedInventory || toInventoryApiStatus(selectedInventory?.status) !== "Available") {
      setError("Only available properties can be linked");
      return;
    }

    try {
      setLinkingProperty(true);
      setError("");

      const updatedLead = await addLeadRelatedProperty(
        selectedLead._id,
        inventoryId,
      );

      if (!updatedLead) {
        await fetchLeads(true);
        setSuccess("Property linked");
        return;
      }

      applyUpdatedLeadState(updatedLead);
      setRelatedInventoryDraft("");
      setSuccess("Property linked");
    } catch (linkError) {
      const message = toErrorMessage(linkError, "Failed to link property");
      console.error(`Link property failed: ${message}`);
      setError(message);
    } finally {
      setLinkingProperty(false);
    }
  };

  const handleSelectRelatedProperty = async (
    inventoryId,
    options = {},
  ) => {
    const resolvedInventoryId = String(inventoryId || "").trim();
    if (!selectedLead || !resolvedInventoryId) return false;
    const { showSuccess = true } = options;

    try {
      setPropertyActionType("select");
      setPropertyActionInventoryId(resolvedInventoryId);
      setError("");

      const updatedLead = await selectLeadRelatedProperty(
        selectedLead._id,
        resolvedInventoryId,
      );

      if (!updatedLead) {
        await fetchLeads(true);
        if (showSuccess) {
          setSuccess("Property selected");
        }
        return false;
      }

      applyUpdatedLeadState(updatedLead);
      if (showSuccess) {
        setSuccess("Property selected");
      }
      return true;
    } catch (selectError) {
      const message = toErrorMessage(selectError, "Failed to select property");
      console.error(`Select related property failed: ${message}`);
      setError(message);
      return false;
    } finally {
      setPropertyActionType("");
      setPropertyActionInventoryId("");
    }
  };

  const handleOpenRelatedProperty = async (inventoryId) => {
    const resolvedInventoryId = String(inventoryId || "").trim();
    if (!resolvedInventoryId) return;

    await handleSelectRelatedProperty(resolvedInventoryId, {
      showSuccess: false,
    });

    navigate(`/inventory/${resolvedInventoryId}`);
  };

  const handleRemoveRelatedProperty = async (inventoryId) => {
    const resolvedInventoryId = String(inventoryId || "").trim();
    if (!selectedLead || !resolvedInventoryId) return;

    const confirmed = window.confirm("Remove this property from lead?");
    if (!confirmed) return;

    try {
      setPropertyActionType("remove");
      setPropertyActionInventoryId(resolvedInventoryId);
      setError("");

      const updatedLead = await removeLeadRelatedProperty(
        selectedLead._id,
        resolvedInventoryId,
      );

      if (!updatedLead) {
        await fetchLeads(true);
        setSuccess("Property removed");
        return;
      }

      applyUpdatedLeadState(updatedLead);
      setRelatedInventoryDraft("");
      setSuccess("Property removed");
    } catch (removeError) {
      const message = toErrorMessage(removeError, "Failed to remove property");
      console.error(`Remove related property failed: ${message}`);
      setError(message);
    } finally {
      setPropertyActionType("");
      setPropertyActionInventoryId("");
    }
  };

  const handleAddDiary = async () => {
    if (!selectedLead || !canFollowUpLead) return;

    const note = diaryDraft.trim();
    if (!note) {
      setError("Diary note cannot be empty");
      return;
    }

    try {
      setSavingDiary(true);
      setError("");

      const createdEntry = await addLeadDiaryEntry(selectedLead._id, note);
      if (createdEntry) {
        setDiaryEntries((prev) => [createdEntry, ...prev]);
      } else {
        const diary = await getLeadDiary(selectedLead._id);
        setDiaryEntries(Array.isArray(diary) ? diary : []);
      }

      const timeline = await getLeadActivity(selectedLead._id);
      setActivities(Array.isArray(timeline) ? timeline : []);
      setDiaryDraft("");
      setSuccess("Diary note added");
    } catch (saveError) {
      const message = toErrorMessage(saveError, "Failed to save diary note");
      console.error(`Save lead diary failed: ${message}`);
      setError(message);
    } finally {
      setSavingDiary(false);
    }
  };

  const handleDiaryVoiceToggle = () => {
    if (!isDiaryMicSupported || !diaryRecognitionRef.current) {
      setError("Voice-to-text is not supported in this browser.");
      return;
    }

    setError("");

    try {
      if (isDiaryListening) {
        diaryRecognitionRef.current.stop();
        return;
      }
      diaryRecognitionRef.current.start();
    } catch {
      setError("Unable to start microphone. Try again.");
    }
  };

  const selectedLeadDialerHref = getDialerHref(selectedLead?.phone);
  const selectedLeadWhatsAppHref = getWhatsAppHref(selectedLead?.phone);
  const selectedLeadMailHref = getMailHref(selectedLead?.email);
  const selectedLeadMapsHref = getMapsHref(selectedLead?.city);
  const selectedLeadSiteLat = toCoordinateNumber(selectedLead?.siteLocation?.lat);
  const selectedLeadSiteLng = toCoordinateNumber(selectedLead?.siteLocation?.lng);
  const selectedLeadRelatedInventories = getLeadRelatedInventories(selectedLead);
  const selectedLeadActiveInventoryId = toObjectIdString(selectedLead?.inventoryId);
  const selectedLeadRequirementInventoryType = String(selectedLead?.requirements?.inventoryType || "").trim().toUpperCase();
  const selectedLeadRequirementSubtype = String(selectedLead?.requirements?.propertySubtype || "").trim().toUpperCase();
  const availableRelatedInventoryOptions = inventoryOptions.filter(
    (inventory) => {
      if (toInventoryApiStatus(inventory?.status) !== "Available") return false;
      const inventoryType = String(inventory?.inventoryType || "").trim().toUpperCase();
      if (selectedLeadRequirementInventoryType && inventoryType !== selectedLeadRequirementInventoryType) {
        return false;
      }
      if (selectedLeadRequirementSubtype) {
        const inventorySubtype = inventoryType === "COMMERCIAL"
          ? String(inventory?.commercialDetails?.officeType || "").trim().toUpperCase()
          : String(inventory?.residentialDetails?.propertyType || "").trim().toUpperCase();
        if (inventorySubtype && inventorySubtype !== selectedLeadRequirementSubtype) return false;
      }
      return true;
    },
  );

  return (
    <div
      className={`ui-page-shell relative h-full w-full overflow-x-hidden overflow-y-auto custom-scrollbar ${
        isRouteDetailsView ? "route-details-page" : "pipeline-list-page"
      } ${isDark ? "bg-slate-950" : ""}`}
    >
      <div className={isRouteDetailsView ? "contents" : "relative z-10 flex flex-1 flex-col gap-4 p-5"}>
        {isRouteDetailsView ? (
          <>
            <LeadsMatrixAlerts isDark={isDark} error={error} success={success} />

            {loading && !selectedLead ? (
              <div className={`ui-soft-panel flex min-h-[220px] items-center justify-center rounded-2xl text-sm ${
                isDark
                  ? "border-slate-700 bg-slate-900/75 text-slate-400"
                  : "border-slate-200 bg-white text-slate-500"
              }`}>
                Loading lead details...
              </div>
            ) : null}

            {!loading && !selectedLead ? (
              <div className={`ui-soft-panel rounded-2xl p-4 text-sm ${
                isDark
                  ? "border-rose-500/35 bg-rose-500/10 text-rose-100"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}>
                Lead details unavailable. The lead may be deleted or not accessible in your scope.
              </div>
            ) : null}
          </>
        ) : (
          <>
            <PipelineToolbar
              view={view}
              onViewChange={setView}
              needsActionCount={needsActionCount}
              canSeeUnassigned={canAssignLead}
              canSeeTeam={canSeeTeam}
              query={query}
              onQueryChange={setQuery}
              refreshing={refreshing}
              onRefresh={() => fetchLeads(true)}
              sortBy={sortBy}
              onSortByChange={setSortBy}
              onOpenFiltersFlyout={() => setFiltersFlyoutOpen(true)}
              onOpenAddModal={() => { if (!canAddLeadAllowed) return; setFormData(getDefaultFormDataForRoleType()); setIsAddModalOpen(true); }}
              onOpenBulkUploadModal={() => setIsBulkUploadModalOpen(true)}
              canAddLead={canAddLeadAllowed}
              canBulkUploadLeads={canBulkUploadAllowed}
              filterState={filterState}
              onFilterChange={applyToolbarFilters}
              onResetFilters={resetAllLeadFilters}
              employees={executives}
              propertySubtypes={ALL_PROPERTY_SUBTYPE_OPTIONS}
              metrics={pipelineMetrics}
            />

            <LeadsMatrixAlerts isDark={isDark} error={error} success={success} />
            {(Object.values(advancedFilters).some(Boolean) || statusFilter !== "ALL" || propertySubtypeFilter) && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span>{loading ? "Finding matching leads…" : `${leadPagination?.totalCount ?? leads.length} matching leads · ${filteredLeads.length} shown in this view`}</span><span className="flex items-center gap-3">{canSeeTeam && advancedFilters.assignedTo && /^[a-f0-9]{24}$/i.test(String(advancedFilters.assignedTo)) ? <button type="button" className="font-medium text-blue-600 dark:text-blue-400" onClick={() => setSynopsisEmployee(executives.find((person) => String(person._id) === String(advancedFilters.assignedTo)) || { _id: advancedFilters.assignedTo, name: "Employee" })}>View their pipeline summary</button> : null}<button type="button" className="font-medium text-blue-600 dark:text-blue-400" onClick={() => { setAdvancedFilters({}); setStatusFilter("ALL"); setPropertySubtypeFilter(""); }}>Clear all filters</button></span></div>}
            <LeadFiltersFlyout
              isOpen={filtersFlyoutOpen}
              onClose={() => setFiltersFlyoutOpen(false)}
              status={statusFilter}
              source={advancedFilters.source}
              assignedTo={advancedFilters.assignedTo}
              inventoryType={advancedFilters.inventoryType}
              propertyType={advancedFilters.subtype}
              budgetRange={advancedFilters.budgetRange || ""}
              followUpDate={advancedFilters.followUpDate || ""}
              createdDate={advancedFilters.createdDate || ""}
              quickFilter={quickFilter}
              employees={executives}
              statuses={LEAD_STATUSES}
              propertySubtypes={ALL_PROPERTY_SUBTYPE_OPTIONS}
              onApply={applyFlyoutFilters}
              onReset={resetAllLeadFilters}
            />

            {view === PIPELINE_VIEWS.TEAM && canSeeTeam ? (
              <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <PipelineTeam
                  leads={filteredLeads}
                  summary={teamSummary}
                  employees={executives}
                  search={debouncedQuery}
                  loading={loading || (teamSummaryLoading && !teamSummary)}
                  onOpenEmployee={handleOpenTeamEmployee}
                />
              </div>
            ) : null}

            {synopsisEmployee ? (
              <ExecutiveSynopsis
                employee={synopsisEmployee}
                onClose={() => setSynopsisEmployee(null)}
                onOpenLeads={(status) => openEmployeeLeads(synopsisEmployee, status)}
              />
            ) : null}

            {view !== PIPELINE_VIEWS.TEAM ? <div className="lg:rounded-xl lg:border lg:border-slate-200 lg:bg-white lg:dark:border-slate-700 lg:dark:bg-slate-900">
              {/*
                Same data, same callbacks, two presentations: a table needs
                columns a phone does not have, and cards waste a wide screen.
                The props are built once so the two can never drift.
              */}
              <PipelineCards {...pipelineListProps} className="lg:hidden" />
              <PipelineTable {...pipelineListProps} className="hidden lg:block" />
              <PipelineSelectionBar
                count={selectedLeadKeys.length}
                onClear={() => setSelectedLeadKeys([])}
                onExport={canExportLeads ? handleExportSelectedLeads : undefined}
              >
                {canAssignLead ? <Button size="sm" variant="secondary" leftIcon={ArrowRightLeft} onClick={() => setIsBulkTransferOpen(true)} disabled={bulkActionBusy}>Transfer</Button> : null}
                {canDeleteLead ? <Button size="sm" variant="danger" leftIcon={Trash2} onClick={handleBulkDeleteLeads} disabled={bulkActionBusy}>Delete</Button> : null}
              </PipelineSelectionBar>
            </div> : null}

            {view !== PIPELINE_VIEWS.TEAM && leadPagination?.hasNextPage ? (
              <div className="px-1 py-4">
                <button
                  type="button"
                  onClick={() =>
                    fetchLeads(true, {
                      page: Number(leadPagination.page || 1) + 1,
                      append: true,
                    })
                  }
                  disabled={loadingMoreLeads}
                  className={cn(
                    "flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-3",
                    "text-[13px] font-semibold outline-none transition",
                    "focus-visible:ring-2 focus-visible:ring-blue-500/40",
                    "disabled:cursor-not-allowed disabled:opacity-60",
                    isDark
                      ? "border border-slate-700 bg-slate-900 text-blue-300 hover:bg-slate-800"
                      : "border border-slate-200 bg-white text-blue-700 hover:bg-slate-50",
                  )}
                >
                  {loadingMoreLeads ? "Loading…" : "Load more leads"}
                  <ChevronDown aria-hidden="true" size={15} />
                </button>
                <p className="mt-2 text-center text-[11.5px] text-slate-500 dark:text-slate-400">
                  {/* Only claims a total when the API actually sent one. */}
                  {leadTotalCount
                    ? `Showing ${filteredLeads.length} of ${leadTotalCount} leads`
                    : `Showing ${filteredLeads.length} leads`}
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>

      <AnimatePresence>
        {isAddModalOpen && canAddLeadAllowed && (
          <AddLeadModal
            isDark={isDark}
            formData={formData}
            setFormData={setFormData}
            inventoryOptions={inventoryOptions}
            availableInventoryTypes={availableLeadInventoryTypes}
            getInventoryLeadLabel={getInventoryLeadLabel}
            onInventorySelection={handleInventorySelection}
            hideInventoryStep={isCoworkingExecutive}
            onClose={() => setIsAddModalOpen(false)}
            onSave={handleSaveLead}
            savingLead={savingLead}
            saveError={error}
            showLeadStatus
            canSetClosingStatus={canConfigureSiteLocation}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isEditLeadModalOpen && selectedLead && (
          <AddLeadModal
            isDark={isDark}
            title="Edit Lead"
            saveLabel="Update Lead"
            savingLabel="Updating..."
            formData={formData}
            setFormData={setFormData}
            inventoryOptions={inventoryOptions}
            availableInventoryTypes={editLeadInventoryTypes}
            getInventoryLeadLabel={getInventoryLeadLabel}
            onInventorySelection={handleInventorySelection}
            hideInventoryStep={isCoworkingExecutive}
            onClose={() => {
              setIsEditLeadModalOpen(false);
              setFormData(getDefaultFormDataForRoleType());
            }}
            onSave={handleSaveEditedLead}
            savingLead={savingUpdates}
            saveError={error}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isBulkUploadModalOpen && canBulkUploadAllowed && (
          <BulkLeadUploadModal
            isDark={isDark}
            csvText={bulkUploadText}
            sheetType={bulkUploadSheetType}
            availableInventoryTypes={availableBulkSheetTypes}
            onSheetTypeChange={(value) => {
              setBulkUploadSheetType(value);
              setBulkUploadParsedRows(null);
              setBulkUploadSkipped([]);
              setBulkUploadParseError("");
              if (bulkUploadFileName) {
                setBulkUploadText("");
                setBulkUploadFileName("");
              }
            }}
            onCsvTextChange={(value) => {
              setBulkUploadParsedRows(null);
              setBulkUploadSkipped([]);
              setBulkUploadParseError("");
              setBulkUploadText(value);
            }}
            selectedFileName={bulkUploadFileName}
            onFileSelect={handleBulkUploadFileSelect}
            onClose={closeBulkUploadModal}
            fileCheck={bulkUploadFileName || bulkUploadParseError || bulkUploadSkipped.length
              ? {
                readyCount: Array.isArray(bulkUploadParsedRows) ? bulkUploadParsedRows.length : null,
                skipped: bulkUploadSkipped,
                parseError: bulkUploadParseError,
              }
              : null}
            report={bulkUploadReport}
            onUploadAnother={resetBulkUploadForm}
            uploadProgress={bulkUploadProgress}
            onStopUpload={stopBulkUpload}
            onUpload={handleBulkUploadLeads}
            canChooseAssignment={canChooseBulkAssignment}
            assignMode={bulkAssignMode}
            onAssignModeChange={setBulkAssignMode}
            assignUserId={bulkAssignUserId}
            onAssignUserChange={setBulkAssignUserId}
            assigneeOptions={bulkAssigneeOptions}
            uploading={bulkUploading}
          />
        )}
      </AnimatePresence>

      {bulkDeleteRun ? (
        <BulkDeleteDialog
          run={bulkDeleteRun}
          onConfirm={startBulkDelete}
          onStop={stopBulkDelete}
          onClose={closeBulkDelete}
        />
      ) : null}

      <AnimatePresence>
        {isBulkTransferOpen ? (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !bulkActionBusy) setIsBulkTransferOpen(false); }}>
            <form onSubmit={handleBulkTransferLeads} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Transfer {selectedLeads.length} selected lead{selectedLeads.length === 1 ? "" : "s"}</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Choose an active teammate and add a reason. Each transfer is recorded in the lead history.</p>
              <label className="mt-5 block text-sm font-semibold text-slate-700 dark:text-slate-200" htmlFor="bulk-lead-assignee">Assign to</label>
              <select id="bulk-lead-assignee" required value={bulkTransferAssignee} onChange={(event) => setBulkTransferAssignee(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
                <option value="">Select a teammate</option>
                {executives.map((user) => <option key={user._id} value={user._id}>{user.name}{user.role ? ` · ${String(user.role).replaceAll("_", " ")}` : ""}</option>)}
              </select>
              <label className="mt-4 block text-sm font-semibold text-slate-700 dark:text-slate-200" htmlFor="bulk-lead-transfer-reason">Transfer reason</label>
              <textarea id="bulk-lead-transfer-reason" required maxLength={500} rows={3} value={bulkTransferReason} onChange={(event) => setBulkTransferReason(event.target.value)} placeholder="Why are these leads being transferred?" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
              <div className="mt-5 flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setIsBulkTransferOpen(false)} disabled={bulkActionBusy}>Cancel</Button>
                <Button type="submit" variant="primary" leftIcon={ArrowRightLeft} disabled={bulkActionBusy || !selectedLeads.length}>{bulkActionBusy ? "Transferring..." : "Transfer selected"}</Button>
              </div>
            </form>
          </div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {isRouteDetailsView && isDetailsOpen && selectedLead && (
          <div className="lead-details-route-content w-full">
            <div
              className="w-full"
            >
              <LeadDetailsRebuilt
                isDark={isDark}
                selectedLead={selectedLead}
                openCloseDealRequest={location.state?.openCloseDeal || null}
                onCloseDealRequestHandled={handleCloseDealRequestHandled}
                onClose={closeDetails}
            selectedLeadDialerHref={selectedLeadDialerHref}
            selectedLeadWhatsAppHref={selectedLeadWhatsAppHref}
            selectedLeadMailHref={selectedLeadMailHref}
            selectedLeadMapsHref={selectedLeadMapsHref}
            selectedLeadRelatedInventories={selectedLeadRelatedInventories}
            selectedLeadActiveInventoryId={selectedLeadActiveInventoryId}
            propertyActionType={propertyActionType}
            propertyActionInventoryId={propertyActionInventoryId}
            canManageLeadProperties={canManageLeadProperties}
            toInventoryApiStatus={toInventoryApiStatus}
            toInventoryStatusLabel={toInventoryStatusLabel}
            onSelectRelatedProperty={handleSelectRelatedProperty}
            onOpenRelatedProperty={handleOpenRelatedProperty}
            onRemoveRelatedProperty={handleRemoveRelatedProperty}
            availableRelatedInventoryOptions={availableRelatedInventoryOptions}
            relatedInventoryDraft={relatedInventoryDraft}
            setRelatedInventoryDraft={setRelatedInventoryDraft}
            linkingProperty={linkingProperty}
            onLinkPropertyToLead={handleLinkPropertyToLead}
            onOpenEditLeadForm={handleOpenEditLeadForm}
            canDeleteLead={canDeleteLead}
            onDeleteLead={handleDeleteLead}
            leadStatuses={LEAD_STATUSES}
            nameDraft={nameDraft}
            setNameDraft={setNameDraft}
            phoneDraft={phoneDraft}
            setPhoneDraft={setPhoneDraft}
            emailDraft={emailDraft}
            setEmailDraft={setEmailDraft}
            cityDraft={cityDraft}
            setCityDraft={setCityDraft}
            projectInterestedDraft={projectInterestedDraft}
            setProjectInterestedDraft={setProjectInterestedDraft}
            clientProfessionDraft={clientProfessionDraft}
            setClientProfessionDraft={setClientProfessionDraft}
            statusDraft={statusDraft}
            setStatusDraft={setStatusDraft}
            requirementsDraft={requirementsDraft}
            setRequirementsDraft={setRequirementsDraft}
            followUpDraft={followUpDraft}
            setFollowUpDraft={setFollowUpDraft}
            dealPaymentModes={DEAL_PAYMENT_MODES}
            dealPaymentTypes={DEAL_PAYMENT_TYPES}
            dealPaymentAdminDecisions={DEAL_PAYMENT_ADMIN_DECISIONS}
            paymentModeDraft={paymentModeDraft}
            setPaymentModeDraft={setPaymentModeDraft}
            paymentTypeDraft={paymentTypeDraft}
            setPaymentTypeDraft={setPaymentTypeDraft}
            paymentRemainingDraft={paymentRemainingDraft}
            setPaymentRemainingDraft={setPaymentRemainingDraft}
            paymentReferenceDraft={paymentReferenceDraft}
            setPaymentReferenceDraft={setPaymentReferenceDraft}
            paymentNoteDraft={paymentNoteDraft}
            setPaymentNoteDraft={setPaymentNoteDraft}
            paymentApprovalStatusDraft={paymentApprovalStatusDraft}
            setPaymentApprovalStatusDraft={setPaymentApprovalStatusDraft}
            paymentApprovalNoteDraft={paymentApprovalNoteDraft}
            setPaymentApprovalNoteDraft={setPaymentApprovalNoteDraft}
            brokerageReceivedDraft={brokerageReceivedDraft}
            setBrokerageReceivedDraft={setBrokerageReceivedDraft}
            brokerageDistributedDraft={brokerageDistributedDraft}
            brokerageExtraDraft={brokerageExtraDraft}
            setBrokerageExtraDraft={setBrokerageExtraDraft}
            setBrokerageDistributedDraft={setBrokerageDistributedDraft}
            closureDocumentsDraft={closureDocumentsDraft}
            setClosureDocumentsDraft={setClosureDocumentsDraft}
            canReviewDealPayment={canReviewDealPayment}
            canEditLead={canEditLead}
            siteLatDraft={siteLatDraft}
            setSiteLatDraft={setSiteLatDraft}
            siteLngDraft={siteLngDraft}
            setSiteLngDraft={setSiteLngDraft}
            canConfigureSiteLocation={canConfigureSiteLocation}
            selectedLeadSiteLat={selectedLeadSiteLat}
            selectedLeadSiteLng={selectedLeadSiteLng}
            siteVisitRadiusMeters={SITE_VISIT_RADIUS_METERS}
            userRole={userRole}
            onUpdateLead={handleUpdateLead}
            savingUpdates={savingUpdates}
            canAssignLead={canAssignLead}
            executiveDraft={executiveDraft}
            setExecutiveDraft={setExecutiveDraft}
            executives={executives}
            onToggleHotClient={async () => {
              try { const updated = await updateLeadStatus(selectedLead._id, { status: selectedLead.status, hotClient: !selectedLead.hotClient }); applyUpdatedLeadState(updated); }
              catch (error) { setError(toErrorMessage(error, "Failed to update qualification")); }
            }}
            transferReasonDraft={transferReasonDraft}
            setTransferReasonDraft={setTransferReasonDraft}
            assigneeSearchDraft={assigneeSearchDraft}
            setAssigneeSearchDraft={setAssigneeSearchDraft}
            onAssignLead={handleAssignLead}
            assigning={assigning}
            diaryDraft={diaryDraft}
            setDiaryDraft={setDiaryDraft}
            onDiaryVoiceToggle={handleDiaryVoiceToggle}
            savingDiary={savingDiary}
            isDiaryMicSupported={isDiaryMicSupported}
            isDiaryListening={isDiaryListening}
            onAddDiary={handleAddDiary}
            diaryLoading={diaryLoading}
            diaryEntries={diaryEntries}
            activityLoading={activityLoading}
            activities={activities}
            formatDate={formatDate}
            getInventoryLeadLabel={getInventoryLeadLabel}
            toObjectIdString={toObjectIdString}
            WhatsAppIcon={WhatsAppIcon}
              />
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default LeadsMatrix;

