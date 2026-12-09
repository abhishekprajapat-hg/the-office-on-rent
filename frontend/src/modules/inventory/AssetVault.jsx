import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { getProjectsWithMeta } from "../../services/projectService";
import { motion as Motion, AnimatePresence } from "framer-motion";
import {
  Building2,
  Check,
  ChevronDown,
  MapPin,
  X,
  Loader,
  UploadCloud,
  Trash2,
  ImageOff,
} from "lucide-react";
import {
  getInventoryAssetsWithMeta,
  getInventoryAssetById,
  createInventoryAsset,
  createInventoryCreateRequest,
  updateInventoryAsset,
  deleteInventoryAsset,
  requestInventoryDelete,
  requestInventoryStatusChange,
  requestInventoryUpdateChange,
  getPendingInventoryRequests,
  getMyInventoryRequests,
  approveInventoryRequest,
  rejectInventoryRequest,
} from "../../services/inventoryService";
import { getAllLeads } from "../../services/leadService";
import { deleteOutcomeMessage, isDeleteApprovalPending } from "../../services/deleteRequestService";
import { uploadFile } from "../../services/uploadService";
import { getBuilding, getContactLinks } from "../../services/databaseService";
import { toErrorMessage } from "../../utils/errorMessage";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { usePermissions } from "../../context/usePermissions";
import ToastNotice from "../../components/ui/ToastNotice";
import FormWizard from "../../components/ui/FormWizard";
import InventoryAmenityEditor from "./components/InventoryAmenityEditor";
import InventoryContactLinker from "./components/InventoryContactLinker";
import InventoryRevenueFields, { EMPTY_ENTERPRISE_DETAILS } from "./components/InventoryRevenueFields";
import FittedImage from "../../components/ui/FittedImage";
import GoogleMapPicker from "../../components/common/GoogleMapPicker";
import {
  createPlacesAutocompleteSession,
  fetchPlacePredictions,
  geocodeAddress,
  loadPlaces,
  resolvePlaceSuggestion,
} from "../../utils/googlePlaces";
import {
  AssetVaultFilters,
  PendingInventoryRequestsPanel,
} from "./components/AssetVaultSections";
import {
  PropertyWorkspace,
} from "./components/PropertyWorkspace";
import InventoryToolbar, { InventoryCategoryTabs } from "./components/InventoryToolbar";
import {
  FURNISHING_OPTIONS,
  getInventorySubtypeConfig,
  getInventorySubtypeOptions,
} from "../../config/propertyRequirementConfig";

const STATUS_OPTIONS = ["Available", "Blocked", "Sold", "Unavailable"];
const CUSTOM_NUMBER_OPTION_VALUE = "__CUSTOM_NUMBER__";
const SHOW_LEGACY_INVENTORY_DETAIL_FIELDS = false;
const UNFURNISHED_LIKE_STATUSES = ["UNFURNISHED", "BARE_SHELL", "WARM_SHELL"];
const OFFICE_UNFURNISHED_VISIBLE_FIELD_KEYS = new Set(["washroom"]);

const uploadFileToServer = async (file, category) => {
  const result = await uploadFile(file, category);
  return result.url;
};

const toPositivePlotMeasure = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const IMAGE_EXTENSION_PATTERN = /\.(png|jpe?g|gif|webp|svg)$/i;
const PDF_EXTENSION_PATTERN = /\.pdf$/i;

const FileThumbnail = ({ url, fallbackLabel }) => {
  const [pdfThumbnailFailed, setPdfThumbnailFailed] = useState(false);

  if (IMAGE_EXTENSION_PATTERN.test(url)) {
    return <FittedImage src={url} alt={fallbackLabel} backdrop={false} />;
  }

  if (PDF_EXTENSION_PATTERN.test(url) && !pdfThumbnailFailed) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block h-full w-full">
        <img
          src={url.replace(PDF_EXTENSION_PATTERN, ".jpg")}
          className="w-full h-full bg-slate-100 object-contain"
          alt={fallbackLabel}
          onError={() => setPdfThumbnailFailed(true)}
        />
      </a>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex h-full w-full flex-col items-center justify-center text-[9px] font-bold text-slate-400"
    >
      {fallbackLabel}
    </a>
  );
};

const ImageThumbnail = ({ url, alt }) => {
  const [imageFailed, setImageFailed] = useState(false);

  if (imageFailed) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="flex h-full w-full flex-col items-center justify-center gap-0.5 bg-slate-100 text-[8px] font-bold text-slate-400 text-center px-1"
        title="Image failed to load — click to open the raw URL"
      >
        <ImageOff size={16} />
        Unavailable
      </a>
    );
  }

  return (
    <FittedImage src={url} alt={alt} backdrop={false} onError={() => setImageFailed(true)} />
  );
};

const formatCalculatedPlotArea = (area) =>
  Number.isInteger(area) ? String(area) : String(Number(area.toFixed(2)));
const INVENTORY_MODAL_INPUT_CLASS =
  "h-[46px] w-full rounded-[13px] border-[1.5px] border-[var(--g-edge)] bg-[var(--g-glassHi)] px-3.5 text-[14px] text-[var(--g-ink)] outline-none transition focus:border-[var(--g-b)] focus:shadow-[0_0_0_4px_var(--g-bs)]";
const INVENTORY_MODAL_FIELD_TITLE_CLASS =
  "text-[13px] font-medium text-[var(--g-mut)]";
const INVENTORY_MODAL_SECTION_CLASS =
  "gl-form-section rounded-2xl p-4";
const INVENTORY_MODAL_SECTION_HEADING_CLASS =
  "mb-3 text-[14px] font-semibold text-[var(--g-ink)]";
const INVENTORY_MODAL_CHECKBOX_CLASS =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--g-edge)] bg-[var(--g-glassHi)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--g-ink)]";

const InventoryModalSelect = ({ value, onChange, className = "", children }) => (
  <div className="relative">
    <select
      value={value}
      onChange={onChange}
      className={`${INVENTORY_MODAL_INPUT_CLASS} appearance-none pr-10 ${className}`}
    >
      {children}
    </select>
    <ChevronDown
      size={16}
      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--g-fnt)]"
    />
  </div>
);
const STATUS_UPDATE_OPTIONS = [
  { label: "Available", value: "Available" },
  { label: "Blocked", value: "Blocked" },
  { label: "Sold", value: "Sold" },
  // 3 Nov 2026: withdrawn / not for sale right now. Kept, never deleted.
  { label: "Unavailable", value: "Unavailable" },
];
const INVENTORY_LIST_PAGE_LIMIT = 200;

/*
 * R13 (30 Sep 2026): the add / edit form as six short steps instead of one
 * long page. Each step holds one kind of information, in the order a property
 * is usually described. Every step stays mounted (only hidden), so moving
 * between steps never loses what was typed, and Save works from any step.
 */
const INVENTORY_FORM_STEPS = [
  { id: "basics", label: "Basics", hint: "Type, deal and status" },
  { id: "details", label: "Property details", hint: "Size, layout and features" },
  { id: "location", label: "Location", hint: "Address and map" },
  { id: "pricing", label: "Price & terms", hint: "Price, rent and deal" },
  { id: "owner", label: "Owner & contacts", hint: "Owner and key manager" },
  { id: "media", label: "Photos & documents", hint: "Images, floor plans, papers" },
];

// Which step a validation message belongs to, so the form opens it for the user.
const INVENTORY_ERROR_STEP_RULES = [
  // A message naming several fields opens the first step that has one of them.
  { step: "basics", pattern: /property name|project name|title/i },
  { step: "owner", pattern: /owner|key manager/i },
  { step: "media", pattern: /image|photo|floor ?plan|video|document|upload/i },
  { step: "location", pattern: /location|city|locality|pincode|latitude|longitude|coordinate|address|map/i },
  { step: "pricing", pattern: /price|rent|deposit|agreement|lock-?in|maintenance|deal/i },
  { step: "basics", pattern: /block|sold|lead|payment|status|title|project name|property name|reason/i },
  { step: "details", pattern: /area|floor|cabin|seat|bhk|bed|bath|property type|subtype|building|office|furnish|plot|width|length/i },
];
const INVENTORY_LIST_FIELDS = [
  "_id",
  "projectName",
  "projectId",
  "towerName",
  "unitNumber",
  "propertyId",
  "inventoryType",
  "price",
  "rent",
  "deposit",
  "type",
  "category",
  "furnishingStatus",
  "status",
  "reservationReason",
  "reservationLeadId",
  "saleDetails",
  "location",
  "city",
  "area",
  "pincode",
  "buildingName",
  "floorNumber",
  "totalFloors",
  "totalArea",
  "carpetArea",
  "builtUpArea",
  "areaUnit",
  "maintenanceCharges",
  "commercialDetails",
  "residentialDetails",
  "siteLocation",
  "images",
  "officeNumber",
  "ownerName",
  "ownerNumber",
  "keyManagerName",
  "keyManagerNumber",
  "brokerName",
  "brokerNumber",
  "developerName",
  "developerNumber",
  "dealType",
  "propertyDate",
  "gstApplicable",
  "createdAt",
  "updatedAt",
].join(",");
// No longer offered when adding inventory.
const RETIRED_INVENTORY_SUBTYPES = new Set(["COWORKING", "MANAGED_OFFICE", "ROOFTOP"]);
const OWNER_CONTACT_ROLE_OPTIONS = [
  { value: "MANAGER", label: "Manager" },
  { value: "PA", label: "PA" },
  { value: "ACCOUNTANT", label: "Accountant" },
  { value: "RELATIVE", label: "Relative" },
  { value: "BROKER", label: "Broker" },
  { value: "OTHER", label: "Other" },
];
const getOwnerContactRoleLabel = (role) =>
  OWNER_CONTACT_ROLE_OPTIONS.find((option) => option.value === role)?.label || "Other";
const SOLD_PAYMENT_MODE_OPTIONS = [
  { value: "UPI", label: "UPI" },
  { value: "CASH", label: "Cash" },
  { value: "CHECK", label: "Check / Cheque" },
  { value: "NET_BANKING_NEFTRTGSIMPS", label: "Net Banking (NEFT/RTGS/IMPS)" },
];
const SOLD_PAYMENT_TYPE_OPTIONS = [
  { value: "FULL", label: "Full Payment" },
  { value: "PARTIAL", label: "Partial Payment" },
];

const toApiStatus = (status) => {
  if (status === "Reserved") return "Blocked";
  return status;
};

const isReservedStatusValue = (status) => toApiStatus(status) === "Blocked";
const isSoldStatusValue = (status) => toApiStatus(status) === "Sold";
const isNonCashPaymentMode = (value) => {
  const normalized = String(value || "").trim().toUpperCase();
  return Boolean(normalized) && normalized !== "CASH";
};

const DEFAULT_FORM = {
  propertyId: "",
  title: "",
  inventoryType: "COMMERCIAL",
  location: "",
  city: "",
  area: "",
  pincode: "",
  buildingName: "",
  floorNumber: "",
  totalFloors: "",
  totalArea: "",
  carpetArea: "",
  builtUpArea: "",
  superBuiltUpArea: "",
  length: "",
  width: "",
  height: "",
  areaUnit: "SQ_FT",
  maintenanceCharges: "",
  deposit: "",
  depositMonths: "",
  agreementYears: "",
  lockInYears: "",
  currentRentalIncome: "",
  officeNumber: "",
  documentsAvailable: {
    registry: false,
    searchReport: false,
    electricityNoc: false,
    maintenanceNoc: false,
    taxReceipt: false,
    loanNoc: false,
  },
  ownerName: "",
  ownerNumber: "",
  ownerWhatsappNumber: "",
  // Manager / PA / accountant etc. who speak for the owner: [{ role, name, number }].
  ownerContacts: [],
  ownerType: "",
  ownershipType: "",
  businessModel: "",
  sourceType: "",
  // The project this unit belongs to (21 Oct 2026); "" = not part of one.
  projectLinkId: "",
  // PLCs from that project's list that apply to this unit (3 Nov 2026).
  appliedPlcs: [],
  enterpriseDetails: { ...EMPTY_ENTERPRISE_DETAILS },
  keyManagerName: "",
  keyManagerNumber: "",
  brokerName: "",
  brokerNumber: "",
  developerName: "",
  developerNumber: "",
  dealType: "",
  propertyDate: "",
  gstApplicable: false,
  furnishingStatus: "",
  locationLat: "",
  locationLng: "",
  price: "",
  // Commercial sale price can be quoted as a total or as a rate per area unit.
  priceBasis: "TOTAL",
  pricePerArea: "",
  rent: "",
  type: "Sale",
  category: "Office",
  status: "Available",
  officeType: "",
  commercialTotalCabins: "",
  commercialCabinSeats: "",
  commercialWorkstations: "",
  commercialSeats: "",
  commercialConferenceRooms: "",
  commercialConferenceSeats: "",
  commercialReceptionArea: false,
  commercialWaitingArea: false,
  commercialPantry: false,
  commercialCafeteria: false,
  commercialWashroomType: "",
  commercialServerRoom: false,
  commercialStorageRoom: false,
  commercialBreakoutArea: false,
  commercialLiftAvailable: false,
  commercialPowerBackup: false,
  commercialCentralAC: false,
  commercialBuildingTotalFloors: "",
  commercialParkingType: "",
  commercialParkingSlots: "",
  commercialSecurityType: "",
  commercialFireSafety: false,
  commercialReadyToMove: false,
  commercialUnderConstruction: false,
  commercialAvailableFrom: "",
  inventorySubtypeData: {},
  residentialPropertyType: "",
  residentialBhkType: "",
  residentialBedrooms: "",
  residentialBathrooms: "",
  residentialBalcony: "",
  residentialStudyRoom: false,
  residentialServantRoom: false,
  residentialParking: "",
  residentialModularKitchen: false,
  residentialLift: false,
  residentialSecurity: false,
  residentialPowerBackup: false,
  residentialGym: false,
  residentialSwimmingPool: false,
  residentialClubhouse: false,
  residentialWaterSupply: "",
  residentialElectricityBackup: false,
  residentialGasPipeline: false,
  reservationReason: "",
  reservationLeadId: "",
  saleLeadId: "",
  salePaymentMode: "",
  salePaymentType: "",
  saleTotalAmount: "",
  saleRemainingAmount: "",
  salePaymentReference: "",
  saleNote: "",
  images: [],
  floorPlans: [],
  documents: [],
  videoTours: [],
};

const getStoredUserRole = () =>
  String(localStorage.getItem("role") || "").trim().toUpperCase();

const getStoredUserRoleType = () => {
  try {
    const parsedUser = JSON.parse(localStorage.getItem("user") || "{}");
    const normalized = String(parsedUser?.roleType || "").trim().toUpperCase();
    return ["RESIDENTIAL", "BOTH"].includes(normalized) ? normalized : "COMMERCIAL";
  } catch {
    return "COMMERCIAL";
  }
};

const getDefaultInventoryForm = () => {
  const roleType = getStoredUserRoleType() === "RESIDENTIAL" ? "RESIDENTIAL" : "COMMERCIAL";
  return {
    ...DEFAULT_FORM,
    inventoryType: roleType,
    category: roleType === "COMMERCIAL" ? "Office" : "Flat",
  };
};

const getDefaultInventoryTypeFilter = () =>
  getStoredUserRole() === "ADMIN" || getStoredUserRoleType() === "BOTH" ? "all" : getStoredUserRoleType();

/** Blank, or a 6-digit Indian PIN code not starting with 0 (same rule as the server). */
const isValidPincode = (value) => {
  const pincode = String(value || "").replace(/\s+/g, "");
  return !pincode || /^[1-9][0-9]{5}$/.test(pincode);
};

const isInventoryPriceRequired = (type) => String(type || "").trim() !== "Rent";
const isInventoryRentRequired = (type) => ["Rent", "Both"].includes(String(type || "").trim());

const toNumberOrNull = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Any sale listing may quote a rate per sq ft / sq m instead of a total. */
const canQuotePricePerArea = (form) => isInventoryPriceRequired(form.type);
const isPricedPerArea = (form) => canQuotePricePerArea(form) && form.priceBasis === "PER_AREA";
const getAreaUnitShortLabel = (unit) => (String(unit || "").toUpperCase() === "SQ_M" ? "sq m" : "sq ft");
// The rate applies to the largest area entered: super built-up, then built-up, then carpet.
// Houses, bungalows and farm houses are measured as Plot Area (L x W) + Total Construction Area.
const PLOT_BASED_SUBTYPES = new Set(["INDEPENDENT_HOUSE", "BUNGALOW", "FARM_HOUSE"]);
const getPricingArea = (form) => {
  const subtype = getInventorySubtypeValue(form);
  if (PLOT_BASED_SUBTYPES.has(subtype)) {
    const plotArea = toNumberOrNull(form.totalArea);
    return plotArea && plotArea > 0 ? { label: "plot", area: plotArea } : null;
  }
  const candidates = [
    ["super built-up", form.superBuiltUpArea],
    ["built-up", form.builtUpArea],
    [["PLOT", "FARM_HOUSE"].includes(getInventorySubtypeValue(form)) ? "total" : "carpet", form.totalArea],
    ["carpet", form.carpetArea],
  ];
  for (const [label, value] of candidates) {
    const area = toNumberOrNull(value);
    if (area && area > 0) return { label, area };
  }
  return null;
};
const SQ_FT_PER_SQ_M = 10.7639;
// Maintenance is always quoted per sq ft per month, whatever unit the area is in.
const getMaintenanceEstimate = (form) => {
  const rate = toNumberOrNull(form.maintenanceCharges);
  const pricingArea = getPricingArea(form);
  if (!rate || !pricingArea) return null;
  const areaSqFt = String(form.areaUnit || "").toUpperCase() === "SQ_M"
    ? pricingArea.area * SQ_FT_PER_SQ_M
    : pricingArea.area;
  return { total: Math.round(rate * areaSqFt), areaSqFt: Math.round(areaSqFt), label: pricingArea.label };
};
/** The total sale price to save: typed directly, or rate x area ("" when it can't be worked out). */
const getEffectiveSalePrice = (form) => {
  if (!isPricedPerArea(form)) return form.price;
  const rate = toNumberOrNull(form.pricePerArea);
  const pricingArea = getPricingArea(form);
  if (rate === null || !pricingArea) return "";
  return String(Math.round(rate * pricingArea.area));
};

const normalizeInventoryResidentialPropertyType = (value) => {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === "INDEPENDENT_HOUSE" || normalized === "VILLA" || normalized === "BUILDER_FLOOR") {
    return "HOUSE";
  }
  if (normalized === "APARTMENT") return "FLAT";
  if (normalized === "PG" || normalized === "HOSTEL" || normalized === "PG / HOSTEL") return "PG_HOSTEL";
  if (["FLAT", "HOUSE", "PLOT", "PG_HOSTEL", "BUNGALOW", "FARM_HOUSE", "OTHER"].includes(normalized)) return normalized;
  return "";
};

const normalizeInventoryCategory = (value, inventoryType = "COMMERCIAL") => {
  const normalized = String(value || "").trim().toLowerCase();
  if (String(inventoryType || "").trim().toUpperCase() === "RESIDENTIAL") {
    if (["apartment", "apartments", "flat", "flats"].includes(normalized)) return "Flat";
    if ([
      "house",
      "houses",
      "independent house",
      "independent_house",
      "villa",
      "villas",
      "builder floor",
      "builder_floor",
    ].includes(normalized)) {
      return "House";
    }
    if (["pg", "hostel", "pg / hostel", "pg_hostel"].includes(normalized)) return "PG / Hostel";
    if (["plot", "plots", "land"].includes(normalized)) return "Plot";
    if (["bungalow", "bungalows"].includes(normalized)) return "Bungalow";
    if (["farm_house", "farmhouse", "farm house"].includes(normalized)) return "Farm House";
    if (normalized === "other") return "Other";
    return "Flat";
  }

  if (["coworking"].includes(normalized)) return "Coworking";
  if (["managed office", "managed_office"].includes(normalized)) return "Managed Office";
  if (["shop", "showroom", "cafe", "rooftop", "warehouse", "industrial", "other"].includes(normalized)) {
    return normalized.charAt(0).toUpperCase() + normalized.slice(1);
  }
  return "Office";
};

const titleCaseFromToken = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const toSubtypeDataNumber = (subtypeData = {}, ...keys) => {
  for (const key of keys) {
    const value = toNumberOrNull(subtypeData?.[key]);
    if (value !== null) return value;
  }
  return null;
};

const getSubtypeCheckbox = (subtypeData = {}, ...keys) =>
  keys.some((key) => Boolean(subtypeData?.[key]));

const getInventorySubtypeValue = (formDataLike = {}) => {
  if (formDataLike.inventoryType === "COMMERCIAL") {
    return String(formDataLike.officeType || "").trim().toUpperCase();
  }
  // The form keeps FLAT / HOUSE (the values the server stores), while the
  // dropdown and the subtype config use APARTMENT / INDEPENDENT_HOUSE.
  const residentialType = String(formDataLike.residentialPropertyType || "").trim().toUpperCase();
  if (residentialType === "FLAT") return "APARTMENT";
  if (residentialType === "HOUSE") return "INDEPENDENT_HOUSE";
  return residentialType;
};

const BHK_TYPE_VALUES = new Set(["1BHK", "2BHK", "3BHK", "4BHK", "5BHK", "STUDIO", "OTHER"]);

/** "3 BHK" (subtype dropdown) -> "3BHK" (server enum). */
const toBhkTypeValue = (value) => {
  const normalized = String(value || "").trim().toUpperCase().replace(/\s+/g, "");
  return BHK_TYPE_VALUES.has(normalized) ? normalized : "";
};

/** "2 Bathrooms" / "5+ Bathrooms" -> 2 / 5. */
const toLeadingNumber = (value) => {
  const match = String(value ?? "").match(/\d+/);
  return match ? Number(match[0]) : null;
};

/** "10-20" -> {min: 10, max: 20}; "50-" -> {min: 50, max: Infinity}. */
const parseRangeInput = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const [minRaw = "", maxRaw = ""] = raw.split("-").map((part) => part.trim());
  const min = minRaw === "" ? 0 : Number(minRaw);
  const max = maxRaw === "" ? Infinity : Number(maxRaw);
  if (!Number.isFinite(min) || Number.isNaN(max)) return null;
  return { min, max };
};

/**
 * Budget filter values look like "sale:5000000-10000000" or "rent:25000-50000".
 * Sale ranges compare the sale price, rent ranges the monthly rent, so rental
 * listings (whose sale price is 0) can be found by budget too.
 */
const parseBudgetFilter = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const [mode, range] = raw.includes(":") ? raw.split(":") : ["any", raw];
  const parsed = parseRangeInput(range);
  return parsed ? { ...parsed, mode } : null;
};

const getAssetSubtypeData = (asset) => ({
  ...(asset?.commercialDetails?.subtypeData || {}),
  ...(asset?.residentialDetails?.subtypeData || {}),
});

const assetHasParking = (asset) => {
  const slots = toNumberOrNull(
    asset?.commercialDetails?.buildingDetails?.parkingSlots
      ?? asset?.residentialDetails?.parking,
  );
  if (slots !== null) return slots >= 1;
  return getSubtypeCheckbox(getAssetSubtypeData(asset), "parking", "privateParking", "reservedParking");
};

/** Price a card shows first: monthly rent for rentals, sale price otherwise. */
const getAssetSortPrice = (asset) => (
  asset?.type === "Rent"
    ? Number(asset?.rent ?? asset?.price) || 0
    : Number(asset?.price) || 0
);

const parseBooleanInput = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return null;
  if (["true", "1", "yes", "y"].includes(normalized)) return true;
  if (["false", "0", "no", "n"].includes(normalized)) return false;
  return null;
};

const listToTextareaValue = (value) =>
  Array.isArray(value) ? value.join("\n") : "";

const parseTextareaList = (value) => {
  const tokens = String(value || "")
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(tokens)];
};

const normalizeToken = (value) =>
  String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");

const hasAmenity = (asset, amenityToken) => {
  const c = asset?.commercialDetails || {};
  const r = asset?.residentialDetails || {};
  const cAmenities = c.amenities || {};
  const cBuilding = c.buildingDetails || {};
  const cLayout = c.officeLayout || {};
  const rAmenities = r.amenities || {};
  const rUtilities = r.utilities || {};
  // Records saved before the amenity sync fix only have the ticks in subtypeData.
  const sub = getAssetSubtypeData(asset);
  const token = String(amenityToken || "").replace(/_/g, "");

  switch (token) {
    case "PANTRY": return Boolean(cAmenities.pantry || sub.pantry);
    case "LIFT": return Boolean(cAmenities.liftAvailable || rAmenities.lift || sub.liftAvailable || sub.liftAccess || sub.lift);
    case "SECURITY":
      return Boolean(
        rAmenities.security
        || sub.security
        || ["SECURITY_24X7", "CCTV", "BOTH"].includes(String(cBuilding.securityType || "").toUpperCase()),
      );
    case "POWERBACKUP": return Boolean(cAmenities.powerBackup || rAmenities.powerBackup || sub.powerBackup);
    case "CENTRALAC": case "AC": return Boolean(cAmenities.centralAC || sub.centralAC);
    case "CAFETERIA": return Boolean(cAmenities.cafeteria || sub.cafeteria);
    case "SERVERROOM": return Boolean(cAmenities.serverRoom || sub.serverRoom);
    case "STORAGEROOM": return Boolean(cAmenities.storageRoom || sub.storageRoom);
    case "BREAKOUTAREA": return Boolean(cAmenities.breakoutArea || sub.breakoutArea);
    case "RECEPTION": case "RECEPTIONAREA": return Boolean(cLayout.receptionArea || sub.receptionArea || sub.reception);
    case "FIRESAFETY": return Boolean(cBuilding.fireSafety || sub.fireSafety);
    case "PARKING": return assetHasParking(asset);
    case "INTERNET": case "WIFI": return Boolean(sub.internetRequired || sub.wifi);
    case "GYM": return Boolean(rAmenities.gym || sub.gym);
    case "SWIMMINGPOOL": return Boolean(rAmenities.swimmingPool || sub.swimmingPool);
    case "CLUBHOUSE": return Boolean(rAmenities.clubhouse || sub.clubhouse);
    case "MODULARKITCHEN": return Boolean(rAmenities.modularKitchen || sub.modularKitchen);
    case "GASPIPELINE": return Boolean(rUtilities.gasPipeline || sub.gasPipeline);
    default: return false;
  }
};

const formatPrice = (asset) => {
  if (asset.type === "Rent") {
    const value = Number(asset.rent ?? asset.price) || 0;
    return `Rs ${value.toLocaleString("en-IN")}/mo`;
  }

  const value = Number(asset.price) || 0;
  if (asset.type === "Both" && Number(asset.rent) > 0) {
    return `Rs ${value.toLocaleString("en-IN")} · Rs ${Number(asset.rent).toLocaleString("en-IN")}/mo`;
  }
  return `Rs ${value.toLocaleString("en-IN")}`;
};

const formatCurrency = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "-";
  return `Rs ${parsed.toLocaleString("en-IN")}`;
};

/* A raw figure like 10710000 is hard to read while typing (14 Nov 2026 video).
   Shown under the amount inputs as "Rs 1,07,10,000". */
const AmountHint = ({ value, suffix = "" }) => {
  const parsed = Number(value);
  if (value === "" || value === null || value === undefined || !Number.isFinite(parsed) || parsed <= 0) return null;
  return <p className="mt-1 text-[11.5px] font-medium text-emerald-700">= Rs {parsed.toLocaleString("en-IN")}{suffix}</p>;
};

const formatSoldPaymentModeLabel = (value) => {
  const normalized = String(value || "").trim().toUpperCase();
  if (!normalized) return "-";
  if (normalized === "NET_BANKING_NEFTRTGSIMPS") return "Net Banking (NEFT/RTGS/IMPS)";
  if (normalized === "CHECK") return "Check / Cheque";
  return normalized;
};

const formatSoldPaymentTypeLabel = (value) => {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === "FULL") return "Full Payment";
  if (normalized === "PARTIAL") return "Partial Payment";
  return normalized || "-";
};

const formatSoldLeadLabel = (value) => {
  if (!value) return "-";
  if (typeof value === "string") return value;

  const name = String(value?.name || "").trim();
  const phone = String(value?.phone || "").trim();
  if (name && phone) return `${name} (${phone})`;
  if (name) return name;

  const id = String(value?._id || "").trim();
  return id || "-";
};

const toSharePayload = (asset) => {
  if (!asset?._id) return null;
  const firstImage = Array.isArray(asset.images) ? asset.images[0] || "" : "";

  return {
    inventoryId: asset._id,
    title: asset.title || "",
    location: asset.location || "",
    price: Number(asset.price) || 0,
    status: asset.status || "",
    image: firstImage,
  };
};

const getInventoryUnitLabel = (inventoryLike = {}) =>
  [inventoryLike.projectName, inventoryLike.towerName, inventoryLike.unitNumber]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join(" - ") || "Inventory Unit";

const getAssetTitle = (asset = {}) => {
  const explicitTitle = String(asset?.title || "").trim();
  if (explicitTitle) return explicitTitle;
  return getInventoryUnitLabel(asset);
};

const REQUEST_FIELD_LABELS = {
  propertyId: "Property ID",
  inventoryType: "Inventory Type",
  projectName: "Project",
  towerName: "Tower",
  unitNumber: "Unit",
  price: "Price",
  rent: "Rent",
  type: "Transaction Type",
  category: "Category",
  furnishingStatus: "Furnishing",
  status: "Status",
  reservationReason: "Reservation Reason",
  saleDetails: "Sold Details",
  location: "Location",
  city: "City",
  area: "Area",
  pincode: "Pincode",
  buildingName: "Building",
  floorNumber: "Floor",
  totalFloors: "Total Floors",
  totalArea: "Total Area",
  carpetArea: "Carpet Area",
  builtUpArea: "Built-up Area",
  superBuiltUpArea: "Super Built-up Area",
  length: "Length",
  width: "Width",
  height: "Height",
  maintenanceCharges: "Maintenance",
  deposit: "Deposit",
  depositMonths: "Security Deposit (Months)",
  agreementYears: "Agreement (Years)",
  lockInYears: "Lock-in (Years)",
  currentRentalIncome: "Current Rental Income",
  officeNumber: "Office Number",
  ownerName: "Owner Name",
  ownerNumber: "Owner Number",
  ownerWhatsappNumber: "Owner WhatsApp Number",
  ownerContacts: "Owner Contacts",
  ownerType: "Ownership",
  ownershipType: "Ownership Type",
  businessModel: "Business Model",
  enterpriseDetails: "Enterprise Details",
  keyManagerName: "Key Manager Name",
  keyManagerNumber: "Key Manager Number",
  brokerName: "Broker Name",
  brokerNumber: "Broker Number",
  developerName: "Developer Name",
  developerNumber: "Developer Number",
  dealType: "Deal Type",
  propertyDate: "Property Date",
  gstApplicable: "GST Applicable",
  commercialDetails: "Commercial Details",
  residentialDetails: "Residential Details",
  siteLocation: "Coordinates",
  images: "Images",
  documents: "Documents",
  floorPlans: "Floor Plans",
  videoTours: "Video Tours",
};

const CREATE_REQUEST_ROLES = new Set([
  "ADMIN",
  "MANAGER",
  "EXECUTIVE",
  "FIELD_EXECUTIVE",
  "CHANNEL_PARTNER",
]);

const UPDATE_STATUS_REQUEST_ROLES = new Set([
  "ADMIN",
  "MANAGER",
  "EXECUTIVE",
  "FIELD_EXECUTIVE",
]);

const toCoordinateNumber = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toSiteLocationPayload = ({ lat, lng }) => {
  const parsedLat = toCoordinateNumber(lat);
  const parsedLng = toCoordinateNumber(lng);
  const hasAnyCoordinate = parsedLat !== null || parsedLng !== null;

  if (!hasAnyCoordinate) {
    return { value: null };
  }

  if (parsedLat === null || parsedLng === null) {
    return { error: "Enter both latitude and longitude, or leave both empty" };
  }

  if (parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180) {
    return { error: "Invalid latitude/longitude range" };
  }

  return {
    value: {
      lat: parsedLat,
      lng: parsedLng,
    },
  };
};

const formatRequestValue = (key, value) => {
  if (key === "ownerContacts") {
    const contacts = Array.isArray(value) ? value : [];
    return contacts.length
      ? contacts.map((c) => `${getOwnerContactRoleLabel(c?.role)}: ${[c?.name, c?.number].filter(Boolean).join(" ")}`).join(", ")
      : "-";
  }
  if (key === "maintenanceCharges") {
    return value === null || value === undefined || value === "" ? "-" : `${formatCurrency(value)} / sq ft`;
  }
  if (key === "price" || key === "rent" || key === "deposit") {
    return formatCurrency(value);
  }
  if (key === "siteLocation") {
    const lat = toCoordinateNumber(value?.lat);
    const lng = toCoordinateNumber(value?.lng);
    return lat !== null && lng !== null ? `${lat}, ${lng}` : "-";
  }
  if (key === "saleDetails") {
    const leadText = formatSoldLeadLabel(value?.leadId);
    const modeText = formatSoldPaymentModeLabel(value?.paymentMode);
    const typeText = formatSoldPaymentTypeLabel(value?.paymentType);
    const totalText = formatCurrency(value?.totalAmount);
    const remainingText =
      String(value?.paymentType || "").toUpperCase() === "PARTIAL"
        ? formatCurrency(value?.remainingAmount)
        : formatCurrency(0);
    return `${leadText} | ${modeText} | ${typeText} | Total: ${totalText} | Remaining: ${remainingText}`;
  }
  if (Array.isArray(value)) return `${value.length} item(s)`;
  if (value === null || value === undefined || value === "") return "-";
  return String(value);
};

const AssetVault = () => {
  const navigate = useNavigate();
  const googleMapsApiKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();
  const googlePlacesCountry = String(import.meta.env.VITE_GOOGLE_MAPS_PLACES_COUNTRY || "in")
    .trim()
    .toLowerCase();
  const useGooglePlaces = Boolean(googleMapsApiKey);
  const [assets, setAssets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMoreAssets, setLoadingMoreAssets] = useState(false);
  const [assetPagination, setAssetPagination] = useState(null);
  // Set when a background page load fails, so it is not retried in a loop.
  const autoLoadStoppedRef = useRef(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [databaseLink, setDatabaseLink] = useState(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingAssetId, setEditingAssetId] = useState("");
  const [modeType, setModeType] = useState("all");
  const [viewMode, setViewMode] = useState("cards");
  const [sortOrder, setSortOrder] = useState("latest");
  const [uploading, setUploading] = useState(false);
  const [uploadingFloorPlans, setUploadingFloorPlans] = useState(false);
  const [uploadingDocuments, setUploadingDocuments] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resolvingLocation, setResolvingLocation] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [updatingStatusId, setUpdatingStatusId] = useState("");
  const [requestingStatusId, setRequestingStatusId] = useState("");
  const [isReserveModalOpen, setIsReserveModalOpen] = useState(false);
  const [reserveMode, setReserveMode] = useState("direct");
  const [reserveAssetId, setReserveAssetId] = useState("");
  const [reserveLeadId, setReserveLeadId] = useState("");
  const [reserveReason, setReserveReason] = useState("");
  const [reserveSubmitting, setReserveSubmitting] = useState(false);
  const [pendingRequests, setPendingRequests] = useState([]);
  const pendingDeleteAssetIds = useMemo(() => new Set(
    pendingRequests
      .filter((request) =>
        String(request?.type || "").toLowerCase() === "delete"
        && String(request?.status || "PENDING").toUpperCase() === "PENDING")
      .map((request) => String(request?.inventoryId?._id || request?.inventoryId || ""))
      .filter(Boolean),
  ), [pendingRequests]);
  const [reviewingRequestId, setReviewingRequestId] = useState("");
  const [leadOptions, setLeadOptions] = useState([]);
  const [loadingLeadOptions, setLoadingLeadOptions] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  // Opened from a project's Units tab: show all of its units, whatever their status.
  const [projectFilter, setProjectFilter] = useState(() => searchParams.get("projectId") || "");
  const [projectOptions, setProjectOptions] = useState([]);
  // Narrows the project dropdown in the form (3 Nov 2026, 5).
  const [projectQuery, setProjectQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState(() => (searchParams.get("projectId") ? "all" : "Available"));
  const [inventoryTypeFilter, setInventoryTypeFilter] = useState(getDefaultInventoryTypeFilter);
  const [furnishingFilter, setFurnishingFilter] = useState("");
  const [bhkFilter, setBhkFilter] = useState("");
  const [cabinsFilter, setCabinsFilter] = useState("");
  const [seatsFilter, setSeatsFilter] = useState("");
  const [budgetRangeFilter, setBudgetRangeFilter] = useState("");
  const [floorFilter, setFloorFilter] = useState("");
  const [parkingFilter, setParkingFilter] = useState("");
  const [pantryFilter, setPantryFilter] = useState("");
  const [amenitiesFilter, setAmenitiesFilter] = useState("");
  const debouncedSearchTerm = useDebouncedValue(searchTerm, 180);
  const debouncedCabinsFilter = useDebouncedValue(cabinsFilter, 160);
  const debouncedSeatsFilter = useDebouncedValue(seatsFilter, 160);
  const debouncedBudgetRangeFilter = useDebouncedValue(budgetRangeFilter, 180);
  const debouncedFloorFilter = useDebouncedValue(floorFilter, 160);
  const debouncedAmenitiesFilter = useDebouncedValue(amenitiesFilter, 180);
  const [error, setError] = useState("");
  const [formError, setFormErrorMessage] = useState("");
  const [formErrorPersistent, setFormErrorPersistent] = useState(true);
  const [formStep, setFormStep] = useState(INVENTORY_FORM_STEPS[0].id);
  const formStepIndex = Math.max(0, INVENTORY_FORM_STEPS.findIndex((step) => step.id === formStep));
  const [formStepDir, setFormStepDir] = useState(1);
  // Every step stays mounted (only hidden); the shown one slides in from the side it came from.
  const inventoryFormStepClass = (stepId) => (formStep === stepId
    ? `flex flex-col gap-[18px] ${formStepDir < 0 ? "gl-step-back" : "gl-step-in"}`
    : "hidden");
  const goToFormStep = (stepId) => {
    const nextIndex = INVENTORY_FORM_STEPS.findIndex((step) => step.id === stepId);
    setFormStepDir(nextIndex >= formStepIndex ? 1 : -1);
    setFormStep(stepId);
  };
  const formErrorStep = formError
    ? INVENTORY_ERROR_STEP_RULES.find((rule) => rule.pattern.test(formError))?.step || ""
    : "";
  const formBusy = uploading || uploadingFloorPlans || uploadingDocuments || saving || resolvingLocation;
  const setFormError = (message, persistent = true) => {
    setFormErrorMessage(message);
    setFormErrorPersistent(persistent);
  };
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const handleInventorySearch = (event) => {
      setSearchTerm(String(event.detail || ""));
    };
    window.addEventListener("inventory:search", handleInventorySearch);
    return () => window.removeEventListener("inventory:search", handleInventorySearch);
  }, []);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("inventory:search-sync", { detail: searchTerm }));
  }, [searchTerm]);

  const [formData, setFormData] = useState(getDefaultInventoryForm);
  const [inventoryCustomNumberFields, setInventoryCustomNumberFields] = useState({});
  const [locationSuggestions, setLocationSuggestions] = useState([]);
  const [loadingLocationSuggestions, setLoadingLocationSuggestions] = useState(false);
  const [showLocationSuggestions, setShowLocationSuggestions] = useState(false);
  const [googlePlacesReady, setGooglePlacesReady] = useState(
    Boolean(useGooglePlaces && typeof window !== "undefined" && window.google?.maps?.places),
  );
  const [locationBaseline, setLocationBaseline] = useState({
    location: "",
    locationLat: "",
    locationLng: "",
  });
  const locationSuggestionFetchIdRef = useRef(0);
  const googleAutocompleteServiceRef = useRef(null);

  const role = getStoredUserRole();
  const { canPageAction, enforcePageAccess } = usePermissions();
  const userRoleType = getStoredUserRoleType();
  const canChooseInventoryRoleType = role === "ADMIN" || userRoleType === "BOTH";
  const canManage = role === "ADMIN" || role === "MANAGER"
    || (enforcePageAccess && canPageAction("inventory", "edit"));
  // A Manager never deletes directly: their delete is a request an Admin
  // approves, even when their page access includes Delete.
  const canDeleteDirect = role === "ADMIN"
    || (role !== "MANAGER" && enforcePageAccess && canPageAction("inventory", "delete"));
  const canRequestDelete = !canDeleteDirect
    && (UPDATE_STATUS_REQUEST_ROLES.has(role)
      || (enforcePageAccess && canPageAction("inventory", "delete")));
  // Admin and Manager both review partner / executive inventory requests
  // (the backend review roles are ADMIN + MANAGER).
  const canReviewInventoryRequests = role === "ADMIN" || role === "MANAGER"
    || (enforcePageAccess && canPageAction("inventory", "approve"));
  const canCreateInventory = CREATE_REQUEST_ROLES.has(role)
    || (enforcePageAccess && canPageAction("inventory", "create"));
  const canOpenCreateModal = canCreateInventory;
  const canRequestEdit = UPDATE_STATUS_REQUEST_ROLES.has(role)
    || (enforcePageAccess && canPageAction("inventory", "edit"));
  const canOpenEditModal = canManage || canRequestEdit;
  const canRequestStatusChange = UPDATE_STATUS_REQUEST_ROLES.has(role);
  const inventorySubtype = getInventorySubtypeValue(formData);
  // Retired types stay selectable only on a listing that already has one.
  const inventorySubtypeOptions = getInventorySubtypeOptions(formData.inventoryType)
    .filter((option) => !RETIRED_INVENTORY_SUBTYPES.has(option.value) || option.value === inventorySubtype)
    // Plots are only sold, never rented.
    .filter((option) => option.value !== "PLOT" || !isInventoryRentRequired(formData.type) || option.value === inventorySubtype);
  const inventorySubtypeConfig = getInventorySubtypeConfig(formData.inventoryType, inventorySubtype);
  const isLandOnlyPropertyType = ["PLOT", "FARM_HOUSE"].includes(inventorySubtype);
  const isPlotBasedPropertyType = PLOT_BASED_SUBTYPES.has(inventorySubtype);
  const plotAreaIsCalculated = isPlotBasedPropertyType
    && toNumberOrNull(formData.length) > 0 && toNumberOrNull(formData.width) > 0;
  // Warehouses, houses and bungalows skip building name and floors too.
  const hidesBuildingFields = isLandOnlyPropertyType || ["WAREHOUSE", "INDEPENDENT_HOUSE", "BUNGALOW"].includes(inventorySubtype);
  const isUnfurnishedLikeOffice =
    inventorySubtype === "OFFICE"
    && UNFURNISHED_LIKE_STATUSES.includes(String(formData.furnishingStatus || "").toUpperCase());
  const inventoryFurnishingOptions =
    inventorySubtypeConfig?.showFurnishing === false
      ? []
      : FURNISHING_OPTIONS.filter((option) => (
        option.value
        // Bare / warm shell only describe commercial handovers.
        && (formData.inventoryType !== "RESIDENTIAL" || !["BARE_SHELL", "WARM_SHELL"].includes(option.value))
      ));
  const updateInventorySubtypeData = useCallback((fieldKey, value) => {
    setFormData((prev) => {
      const nextSubtypeData = {
        ...(prev.inventorySubtypeData || {}),
        [fieldKey]: value,
      };

      if (["plotLength", "plotWidth"].includes(fieldKey)) {
        const length = toPositivePlotMeasure(nextSubtypeData.plotLength);
        const width = toPositivePlotMeasure(nextSubtypeData.plotWidth);
        if (length !== null && width !== null) {
          nextSubtypeData.plotArea = formatCalculatedPlotArea(length * width);
        }
      }

      return {
        ...prev,
        inventorySubtypeData: nextSubtypeData,
      };
    });
  }, []);
  const setInventoryCustomNumberField = useCallback((fieldKey, isCustom) => {
    setInventoryCustomNumberFields((prev) => ({ ...prev, [fieldKey]: isCustom }));
  }, []);
  const updateInventoryDimensionField = useCallback((fieldKey, value) => {
    setFormData((prev) => {
      const next = { ...prev, [fieldKey]: value };

      if (["length", "width"].includes(fieldKey)) {
        const length = toPositivePlotMeasure(next.length);
        const width = toPositivePlotMeasure(next.width);
        if (length !== null && width !== null) {
          next.totalArea = formatCalculatedPlotArea(length * width);
        }
      }

      return next;
    });
  }, []);
  const reserveTargetAsset = useMemo(
    () => assets.find((asset) => String(asset?._id || "") === String(reserveAssetId || "")) || null,
    [assets, reserveAssetId],
  );
  const totalInventoryCount = Math.max(Number(assetPagination?.totalCount || 0), assets.length);
  const statusCounts = useMemo(() => {
    const visibleTypeAssets = assets.filter((asset) =>
      !inventoryTypeFilter || inventoryTypeFilter === "all"
        || String(asset.inventoryType || "").toUpperCase() === inventoryTypeFilter);
    const counts = { all: visibleTypeAssets.length, Available: 0, Blocked: 0, Sold: 0, Unavailable: 0, Rented: 0 };
    visibleTypeAssets.forEach((asset) => {
      const status = toApiStatus(asset?.status);
      if (counts[status] !== undefined) counts[status] += 1;
      if (["RENT", "BOTH"].includes(String(asset?.type || "").trim().toUpperCase())) counts.Rented += 1;
    });
    return counts;
  }, [assets, inventoryTypeFilter]);

  const categoryCounts = useMemo(() => {
    const counts = { all: assets.length, COMMERCIAL: 0, RESIDENTIAL: 0 };
    assets.forEach((asset) => {
      const type = String(asset?.inventoryType || "").toUpperCase();
      if (counts[type] !== undefined) counts[type] += 1;
    });
    return counts;
  }, [assets]);

  // Switching category drops filters that only mean something for the other one.
  const handleCategoryChange = (nextCategory) => {
    setInventoryTypeFilter(nextCategory);
    if (nextCategory !== "RESIDENTIAL") setBhkFilter("");
    if (nextCategory !== "COMMERCIAL") {
      setCabinsFilter("");
      setSeatsFilter("");
      setPantryFilter("");
    }
  };

  const sortedLeadOptions = useMemo(
    () =>
      [...leadOptions].sort((a, b) =>
        String(a?.name || "").localeCompare(String(b?.name || ""), "en", { sensitivity: "base" })),
    [leadOptions],
  );

  const renderInventorySubtypeField = useCallback((field) => {
    if (field.key === "plotWidth") return null;

    if (field.key === "plotLength") {
      const plotLengthValue = String(formData.inventorySubtypeData?.plotLength ?? "");
      const plotWidthValue = String(formData.inventorySubtypeData?.plotWidth ?? "");
      return (
        <div key="plotDimension">
          <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
            Plot Dimension (L x W, ft)
          </label>
          <div className="mt-1 flex items-center gap-1.5">
            <input
              type="number"
              min="0"
              step="any"
              value={plotLengthValue}
              onChange={(event) => updateInventorySubtypeData("plotLength", event.target.value)}
              placeholder="Length"
              className={INVENTORY_MODAL_INPUT_CLASS}
            />
            <span className="text-slate-400">×</span>
            <input
              type="number"
              min="0"
              step="any"
              value={plotWidthValue}
              onChange={(event) => updateInventorySubtypeData("plotWidth", event.target.value)}
              placeholder="Width"
              className={INVENTORY_MODAL_INPUT_CLASS}
            />
          </div>
        </div>
      );
    }

    const value = formData.inventorySubtypeData?.[field.key] ?? "";
    const selectOptions = field.options || [];
    const normalizedValue = String(value || "");
    const isCustomNumberValue =
      field.allowCustomNumber
      && normalizedValue
      && !selectOptions.includes(normalizedValue);
    const isCustomNumberMode = Boolean(
      inventoryCustomNumberFields[field.key] || isCustomNumberValue,
    );
    const selectValue = isCustomNumberMode ? CUSTOM_NUMBER_OPTION_VALUE : normalizedValue;

    if (field.type === "checkbox") {
      return (
        <label
          key={field.key}
          className={INVENTORY_MODAL_CHECKBOX_CLASS}
        >
          <input
            type="checkbox"
            checked={Boolean(value)}
            onChange={(event) => updateInventorySubtypeData(field.key, event.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          {field.label}
        </label>
      );
    }

    return (
      <div key={field.key} className={field.fullWidth ? "sm:col-span-2" : ""}>
        <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
          {field.label}
        </label>
        {field.type === "select" ? (
          <>
            <InventoryModalSelect
              value={selectValue}
              onChange={(event) => {
                if (event.target.value === CUSTOM_NUMBER_OPTION_VALUE) {
                  setInventoryCustomNumberField(field.key, true);
                  updateInventorySubtypeData(field.key, "");
                  return;
                }
                setInventoryCustomNumberField(field.key, false);
                updateInventorySubtypeData(field.key, event.target.value);
              }}
              className="mt-1"
            >
              <option value="">{field.label}</option>
              {selectOptions.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
              {field.allowCustomNumber ? (
                <option value={CUSTOM_NUMBER_OPTION_VALUE}>Custom Number</option>
              ) : null}
            </InventoryModalSelect>
            {field.allowCustomNumber && isCustomNumberMode ? (
              <input
                type="number"
                min="0"
                step="1"
                value={normalizedValue === CUSTOM_NUMBER_OPTION_VALUE ? "" : normalizedValue}
                onChange={(event) => updateInventorySubtypeData(field.key, event.target.value)}
                placeholder="Enter custom number"
                className={`${INVENTORY_MODAL_INPUT_CLASS} mt-2`}
              />
            ) : null}
          </>
        ) : field.type === "textarea" ? (
          <textarea
            value={normalizedValue}
            onChange={(event) => updateInventorySubtypeData(field.key, event.target.value)}
            placeholder={field.placeholder || field.label}
            rows={3}
            className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1 h-auto min-h-24 py-2`}
          />
        ) : (
          <input
            type={field.type === "date" ? "date" : field.type === "number" ? "number" : "text"}
            min={field.min}
            max={field.max}
            step={field.step || (field.type === "number" ? "any" : undefined)}
            value={normalizedValue}
            onChange={(event) => updateInventorySubtypeData(field.key, event.target.value)}
            placeholder={field.placeholder || field.label}
            readOnly={field.readOnly}
            className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1 ${field.readOnly ? "cursor-not-allowed opacity-70" : ""}`}
          />
        )}
      </div>
    );
  }, [
    formData.inventorySubtypeData,
    inventoryCustomNumberFields,
    setInventoryCustomNumberField,
    updateInventorySubtypeData,
  ]);

  const closeReserveModal = useCallback(() => {
    setIsReserveModalOpen(false);
    setReserveMode("direct");
    setReserveAssetId("");
    setReserveLeadId("");
    setReserveReason("");
    setReserveSubmitting(false);
  }, []);

  const openReserveModal = useCallback((assetId, mode = "direct") => {
    const targetAsset = assets.find((asset) => String(asset?._id || "") === String(assetId || ""));
    if (!targetAsset) return;

    const existingLeadId = String(
      targetAsset?.reservationLeadId?._id
      || targetAsset?.reservationLeadId
      || targetAsset?.reservationLead?._id
      || "",
    ).trim();

    setReserveMode(mode === "request" ? "request" : "direct");
    setReserveAssetId(String(assetId || ""));
    setReserveLeadId(existingLeadId);
    setReserveReason(String(targetAsset?.reservationReason || "").trim());
    setIsReserveModalOpen(true);
  }, [assets]);

  const fetchAssets = useCallback(async (options = {}) => {
    const page = Number(options.page || 1);
    const append = Boolean(options.append);
    try {
      if (append) {
        setLoadingMoreAssets(true);
      } else {
        setLoading(true);
      }
      setError("");

      const [result, requests] = await Promise.all([
        getInventoryAssetsWithMeta({
          page,
          limit: INVENTORY_LIST_PAGE_LIMIT,
          fields: INVENTORY_LIST_FIELDS,
        }),
        !append
          ? (canReviewInventoryRequests ? getPendingInventoryRequests() : getMyInventoryRequests())
          : Promise.resolve(null),
      ]);

      const list = Array.isArray(result?.assets) ? result.assets : [];
      autoLoadStoppedRef.current = false;
      setAssetPagination(result?.pagination || null);
      setAssets((prev) => {
        if (!append) return list;
        const rowsById = new Map(prev.map((asset) => [String(asset?._id || ""), asset]));
        list.forEach((asset) => {
          const id = String(asset?._id || "");
          if (id) rowsById.set(id, asset);
        });
        return [...rowsById.values()];
      });
      if (Array.isArray(requests)) {
        setPendingRequests(requests);
      } else if (!append) {
        setPendingRequests([]);
      }
    } catch (fetchError) {
      console.error(`Error loading inventory: ${toErrorMessage(fetchError, "Unknown error")}`);
      if (!append) {
        setAssets([]);
        setPendingRequests([]);
        setAssetPagination(null);
      } else {
        autoLoadStoppedRef.current = true;
      }
      setError(toErrorMessage(fetchError, "Failed to load inventory"));
    } finally {
      setLoading(false);
      setLoadingMoreAssets(false);
    }
  }, [canReviewInventoryRequests]);

  useEffect(() => {
    fetchAssets();
  }, [fetchAssets]);

  /*
   * R13: search, filters and the status counts all work on the loaded list, so
   * a list that stopped at the first page quietly hid every property after it.
   * Keep loading the remaining pages in the background until the list is whole.
   */
  useEffect(() => {
    if (loading || loadingMoreAssets || !assetPagination?.hasNextPage || autoLoadStoppedRef.current) return;
    const nextPage = Number(assetPagination.page || 1) + 1;
    if (nextPage > 60) return;
    fetchAssets({ page: nextPage, append: true });
  }, [assetPagination, fetchAssets, loading, loadingMoreAssets]);

  useEffect(() => {
    if (!canOpenEditModal) {
      setLeadOptions([]);
      setLoadingLeadOptions(false);
      return undefined;
    }

    let cancelled = false;

    const loadLeadOptions = async () => {
      try {
        setLoadingLeadOptions(true);
        const rows = await getAllLeads({
          page: 1,
          limit: 200,
          fields: "_id,name,phone,status,projectInterested",
        });
        if (cancelled) return;

        const options = Array.isArray(rows)
          ? rows
            .map((lead) => ({
              _id: String(lead?._id || "").trim(),
              name: String(lead?.name || "").trim(),
              phone: String(lead?.phone || "").trim(),
              status: String(lead?.status || "").trim(),
              projectInterested: String(lead?.projectInterested || "").trim(),
            }))
            .filter((lead) => lead._id)
          : [];

        setLeadOptions(options);
      } catch {
        if (!cancelled) {
          setLeadOptions([]);
        }
      } finally {
        if (!cancelled) {
          setLoadingLeadOptions(false);
        }
      }
    };

    loadLeadOptions();

    return () => {
      cancelled = true;
    };
  }, [canOpenEditModal]);

  useEffect(() => {
    if (!useGooglePlaces || !(isAddModalOpen || isEditModalOpen)) {
      googleAutocompleteServiceRef.current = null;
      setGooglePlacesReady(false);
      return undefined;
    }

    let cancelled = false;

    loadPlaces(googleMapsApiKey)
      .then(() => {
        if (cancelled) return;
        googleAutocompleteServiceRef.current = createPlacesAutocompleteSession();
        setGooglePlacesReady(true);
      })
      .catch((loadError) => {
        if (cancelled) return;
        console.error(`Google Places init failed: ${toErrorMessage(loadError, "Unknown error")}`);
        setGooglePlacesReady(false);
      });

    return () => {
      cancelled = true;
    };
  }, [googleMapsApiKey, isAddModalOpen, isEditModalOpen, useGooglePlaces]);

  const filteredAssets = useMemo(() => {
    const normalizedSearch = debouncedSearchTerm.trim().toLowerCase();
    const budgetRange = parseBudgetFilter(debouncedBudgetRangeFilter);
    const minCabins = toNumberOrNull(debouncedCabinsFilter);
    const minSeats = toNumberOrNull(debouncedSeatsFilter);
    const minFloor = toNumberOrNull(debouncedFloorFilter);
    const parkingAvailable = parseBooleanInput(parkingFilter);
    const pantryAvailable = parseBooleanInput(pantryFilter);
    const amenityTokens = String(debouncedAmenitiesFilter || "")
      .split(",")
      .map((item) => normalizeToken(item))
      .filter(Boolean);

    return assets.filter((asset) => {
      const typeMatch = modeType !== "rent"
        || asset.type === "Rent" || asset.type === "Both";
      const statusMatch =
        statusFilter === "all"
          ? true
          : toApiStatus(asset.status) === toApiStatus(statusFilter);
      const inventoryTypeMatch = !inventoryTypeFilter || inventoryTypeFilter === "all"
        ? true
        : String(asset.inventoryType || "").toUpperCase() === inventoryTypeFilter;

      const searchMatch =
        !normalizedSearch ||
        [
          getAssetTitle(asset),
          asset.projectName,
          asset.towerName,
          asset.unitNumber,
          asset.location,
          asset.category,
          asset.propertyId,
          asset.city,
          asset.area,
          asset.pincode,
          asset.buildingName,
        ].some((value) =>
          String(value || "")
            .toLowerCase()
            .includes(normalizedSearch),
        );

      const furnishingMatch = furnishingFilter
        ? normalizeToken(asset.furnishingStatus) === normalizeToken(furnishingFilter)
        : true;

      const bhkMatch = bhkFilter
        ? normalizeToken(asset?.residentialDetails?.bhkType) === normalizeToken(bhkFilter)
        : true;

      const subtypeData = getAssetSubtypeData(asset);
      const cabinsValue = toNumberOrNull(asset?.commercialDetails?.officeLayout?.totalCabins)
        ?? toSubtypeDataNumber(subtypeData, "cabins", "privateCabins");
      const cabinsMatch = minCabins === null
        ? true
        : (cabinsValue !== null && cabinsValue >= minCabins);

      const seatsValue = toNumberOrNull(
        asset?.commercialDetails?.officeLayout?.seats
          ?? asset?.commercialDetails?.officeLayout?.workstations,
      ) ?? toSubtypeDataNumber(subtypeData, "seats", "workstations", "workstation");
      const seatsMatch = minSeats === null
        ? true
        : (seatsValue !== null && seatsValue >= minSeats);

      const inBudget = (value) => value !== null && value >= budgetRange.min && value <= budgetRange.max;
      const salePriceValue = asset.type === "Rent" ? null : toNumberOrNull(asset.price);
      const monthlyRentValue = asset.type === "Sale" ? null : toNumberOrNull(asset.rent);
      let budgetMatch = true;
      if (budgetRange?.mode === "sale") budgetMatch = inBudget(salePriceValue);
      else if (budgetRange?.mode === "rent") budgetMatch = inBudget(monthlyRentValue);
      else if (budgetRange) budgetMatch = inBudget(salePriceValue) || inBudget(monthlyRentValue);

      const floorNumberValue = toNumberOrNull(asset.floorNumber);
      const floorMatch = minFloor === null
        ? true
        : (floorNumberValue !== null && floorNumberValue >= minFloor);

      const parkingMatch = parkingAvailable === null
        ? true
        : assetHasParking(asset) === parkingAvailable;

      const pantryMatch = pantryAvailable === null
        ? true
        : hasAmenity(asset, "PANTRY") === pantryAvailable;

      const amenitiesMatch = amenityTokens.every((token) => hasAmenity(asset, token));

      const projectMatch = !projectFilter
        || String(asset.projectId?._id || asset.projectId || "") === projectFilter;

      return (
        typeMatch
        && projectMatch
        && statusMatch
        && inventoryTypeMatch
        && searchMatch
        && furnishingMatch
        && bhkMatch
        && cabinsMatch
        && seatsMatch
        && budgetMatch
        && floorMatch
        && parkingMatch
        && pantryMatch
        && amenitiesMatch
      );
    });
  }, [
    assets,
    bhkFilter,
    debouncedAmenitiesFilter,
    debouncedBudgetRangeFilter,
    debouncedCabinsFilter,
    debouncedFloorFilter,
    debouncedSearchTerm,
    debouncedSeatsFilter,
    furnishingFilter,
    inventoryTypeFilter,
    modeType,
    pantryFilter,
    parkingFilter,
    projectFilter,
    statusFilter,
  ]);

  const sortedAssets = useMemo(() => {
    const rows = [...filteredAssets];
    if (sortOrder === "price-high") return rows.sort((a, b) => getAssetSortPrice(b) - getAssetSortPrice(a));
    if (sortOrder === "price-low") return rows.sort((a, b) => getAssetSortPrice(a) - getAssetSortPrice(b));
    return rows.sort((a, b) => new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime());
  }, [filteredAssets, sortOrder]);

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    setUploading(true);
    const newImageUrls = [];
    const failedFiles = [];

    for (const file of files) {
      try {
        newImageUrls.push(await uploadFileToServer(file, "inventory-images"));
      } catch (uploadError) {
        console.error(`Upload Error: ${toErrorMessage(uploadError, "Unknown error")}`);
        failedFiles.push(`${file.name}: ${toErrorMessage(uploadError, "unknown error")}`);
      }
    }

    if (newImageUrls.length) {
      setFormData((prev) => ({
        ...prev,
        images: [...prev.images, ...newImageUrls],
      }));
    }
    if (failedFiles.length) {
      setError(`Failed to upload: ${failedFiles.join(", ")}`);
    }

    setUploading(false);
    e.target.value = null;
  };

  const removeImage = (urlToRemove) => {
    setFormData((prev) => ({
      ...prev,
      images: prev.images.filter((url) => url !== urlToRemove),
    }));
  };

  const handleFloorPlanUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    setUploadingFloorPlans(true);
    const newFloorPlanUrls = [];
    const failedFiles = [];

    for (const file of files) {
      try {
        newFloorPlanUrls.push(await uploadFileToServer(file, "inventory-floorplans"));
      } catch (uploadError) {
        console.error(`Upload Error: ${toErrorMessage(uploadError, "Unknown error")}`);
        failedFiles.push(`${file.name}: ${toErrorMessage(uploadError, "unknown error")}`);
      }
    }

    if (newFloorPlanUrls.length) {
      setFormData((prev) => ({
        ...prev,
        floorPlans: [...prev.floorPlans, ...newFloorPlanUrls],
      }));
    }
    if (failedFiles.length) {
      setError(`Failed to upload: ${failedFiles.join(", ")}`);
    }

    setUploadingFloorPlans(false);
    e.target.value = null;
  };

  const removeFloorPlan = (urlToRemove) => {
    setFormData((prev) => ({
      ...prev,
      floorPlans: prev.floorPlans.filter((url) => url !== urlToRemove),
    }));
  };

  const handleDocumentUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    setUploadingDocuments(true);
    const newDocumentUrls = [];
    const failedFiles = [];

    for (const file of files) {
      try {
        newDocumentUrls.push(await uploadFileToServer(file, "inventory-documents"));
      } catch (uploadError) {
        console.error(`Upload Error: ${toErrorMessage(uploadError, "Unknown error")}`);
        failedFiles.push(`${file.name}: ${toErrorMessage(uploadError, "unknown error")}`);
      }
    }

    if (newDocumentUrls.length) {
      setFormData((prev) => ({
        ...prev,
        documents: [...prev.documents, ...newDocumentUrls],
      }));
    }
    if (failedFiles.length) {
      setError(`Failed to upload: ${failedFiles.join(", ")}`);
    }

    setUploadingDocuments(false);
    e.target.value = null;
  };

  const removeDocument = (urlToRemove) => {
    setFormData((prev) => ({
      ...prev,
      documents: prev.documents.filter((url) => url !== urlToRemove),
    }));
  };

  const clearLocationSuggestionState = () => {
    locationSuggestionFetchIdRef.current += 1;
    setLocationSuggestions([]);
    setLoadingLocationSuggestions(false);
    setShowLocationSuggestions(false);
  };

  const resetForm = () => {
    setFormData(getDefaultInventoryForm());
    setFormError("");
    clearLocationSuggestionState();
    setLocationBaseline({
      location: "",
      locationLat: "",
      locationLng: "",
    });
  };

  const closeFormModal = () => {
    setDatabaseLink(null);
    setFormStep(INVENTORY_FORM_STEPS[0].id);
    setIsAddModalOpen(false);
    setIsEditModalOpen(false);
    setEditingAssetId("");
    setFormError("");
    resetForm();
  };

  useEffect(() => {
    let alive = true;
    getProjectsWithMeta({ page: 1, limit: 200 })
      .then((result) => { if (alive) setProjectOptions(Array.isArray(result?.projects) ? result.projects : []); })
      .catch(() => { if (alive) setProjectOptions([]); });
    return () => { alive = false; };
  }, []);

  // Choosing a project links the unit and fills what's still empty from it.
  const applyProjectToForm = useCallback((project, { adding = false } = {}) => {
    setFormData((prev) => {
      if (!project) return { ...prev, projectLinkId: "" };
      const category = String(project.projectCategory || "").toUpperCase();
      return {
        ...prev,
        projectLinkId: String(project._id),
        title: prev.title || project.projectName || "",
        location: prev.location || project.location || "",
        city: prev.city || project.city || "",
        pincode: prev.pincode || project.pincode || "",
        ...(adding && ["RESIDENTIAL", "COMMERCIAL"].includes(category) ? { inventoryType: category } : {}),
      };
    });
  }, []);

  const openAddModal = () => {
    setError("");
    setFormError("");
    setSuccess("");
    setIsEditModalOpen(false);
    setEditingAssetId("");
    resetForm();
    setFormStep(INVENTORY_FORM_STEPS[0].id);
    setIsAddModalOpen(true);
  };

  /*
   * /inventory?databaseBuilding=<id>&databaseSource=<contactId> opens Add
   * Property from a Database profile (Oct 2026 update 01): the unit is filed
   * under that building and the contact is recorded as where it came from.
   * An owner's name and number are filled in so the existing owner link
   * finds the same Owner Database record.
   */
  const databaseBuildingId = searchParams.get("databaseBuilding") || "";
  const databaseSourceId = searchParams.get("databaseSource") || "";
  useEffect(() => {
    if ((!databaseBuildingId && !databaseSourceId) || !canOpenCreateModal) return undefined;
    let cancelled = false;
    (async () => {
      const [b, c] = await Promise.all([
        databaseBuildingId ? getBuilding(databaseBuildingId).catch(() => null) : null,
        databaseSourceId ? getContactLinks(databaseSourceId).catch(() => null) : null,
      ]);
      if (cancelled) return;
      const building = b?.building || null;
      const contact = c?.contact || null;
      openAddModal();
      setDatabaseLink({ buildingId: building?._id || "", buildingName: building?.name || "", sourceId: contact?._id || "", sourceName: contact?.name || "" });
      setFormData((prev) => ({
        ...prev,
        ...(building ? { buildingName: building.name, location: prev.location || [building.address, building.locality, building.city].filter(Boolean).join(", ") } : {}),
        ...(contact?.kind === "OWNER" ? { ownerName: contact.name, ownerNumber: contact.phone || "" } : {}),
      }));
      setSearchParams((prev) => { const next = new URLSearchParams(prev); next.delete("databaseBuilding"); next.delete("databaseSource"); return next; }, { replace: true });
    })();
    return () => { cancelled = true; };
    // openAddModal is recreated each render; this should run once per request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [databaseBuildingId, databaseSourceId, canOpenCreateModal]);

  // /inventory?addToProject=<id> opens Add Property already linked to that project.
  const addToProjectId = searchParams.get("addToProject") || "";
  useEffect(() => {
    if (!addToProjectId || !projectOptions.length || !canOpenCreateModal) return;
    const project = projectOptions.find((p) => String(p._id) === addToProjectId);
    openAddModal();
    if (project) applyProjectToForm(project, { adding: true });
    setSearchParams((prev) => { const next = new URLSearchParams(prev); next.delete("addToProject"); return next; }, { replace: true });
    // openAddModal is recreated each render; this should run once per request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addToProjectId, projectOptions, canOpenCreateModal]);

  useEffect(() => {
    if (!formError) return;
    const match = INVENTORY_ERROR_STEP_RULES.find((rule) => rule.pattern.test(formError));
    if (match) setFormStep(match.step);
  }, [formError]);

  const lookupCoordinatesByLocation = useCallback(async (rawLocation) => {
    const query = String(rawLocation || "").trim();
    if (!query) return null;
    return geocodeAddress(query, googlePlacesCountry);
  }, [googlePlacesCountry]);

  const lookupGoogleLocationSuggestions = useCallback((rawLocation) => {
    if (!useGooglePlaces) return Promise.resolve([]);

    const query = String(rawLocation || "").trim();
    if (!query) return Promise.resolve([]);

    return fetchPlacePredictions(
      googleAutocompleteServiceRef.current,
      query,
      googlePlacesCountry,
    );
  }, [googlePlacesCountry, useGooglePlaces]);

  const resolveGooglePlaceSuggestion = useCallback((suggestion) => {
    if (!useGooglePlaces) return Promise.resolve(null);

    return resolvePlaceSuggestion(suggestion).then((resolved) => {
      googleAutocompleteServiceRef.current = createPlacesAutocompleteSession();
      return resolved
        ? {
          ...resolved,
          id: suggestion?.placeId || suggestion?.id || resolved.label,
          placeId: suggestion?.placeId || "",
        }
        : null;
    });
  }, [useGooglePlaces]);

  const applyLocationSuggestion = useCallback(async (suggestion) => {
    if (!suggestion) return;

    try {
      setResolvingLocation(true);
      setError("");

      const resolvedSuggestion = await resolveGooglePlaceSuggestion(suggestion);
      const lat = toCoordinateNumber(resolvedSuggestion?.lat);
      const lng = toCoordinateNumber(resolvedSuggestion?.lng);

      if (!resolvedSuggestion || lat === null || lng === null) {
        setError("Unable to resolve selected location coordinates");
        return;
      }

      setFormData((prev) => ({
        ...prev,
        location: resolvedSuggestion.label,
        locationLat: String(lat),
        locationLng: String(lng),
      }));
      setShowLocationSuggestions(false);
      setLocationSuggestions([]);
      setSuccess("Location selected and coordinates auto-filled");
    } catch (applyError) {
      setError(toErrorMessage(applyError, "Unable to resolve selected location"));
    } finally {
      setResolvingLocation(false);
    }
  }, [resolveGooglePlaceSuggestion]);

  const resolveCoordinatesFromLocation = async (rawLocation) => {
    const query = String(rawLocation || "").trim();
    if (!query || resolvingLocation) return;

    try {
      setResolvingLocation(true);
      setError("");
      const resolved = await lookupCoordinatesByLocation(query);
      if (!resolved) {
        setError("Location not found. Try entering full address");
        return;
      }

      setFormData((prev) => ({
        ...prev,
        location: resolved.query,
        locationLat: String(resolved.lat),
        locationLng: String(resolved.lng),
      }));
      setShowLocationSuggestions(false);
      setLocationSuggestions([]);
      setSuccess("Coordinates auto-filled from location");
    } catch (lookupError) {
      setError(toErrorMessage(lookupError, "Unable to fetch coordinates"));
    } finally {
      setResolvingLocation(false);
    }
  };

  const handleLocationInputKeyDown = (e) => {
    if (e.key === "Escape") {
      setShowLocationSuggestions(false);
      return;
    }

    if (e.key !== "Enter") return;

    e.preventDefault();
    if (showLocationSuggestions && locationSuggestions.length > 0) {
      void applyLocationSuggestion(locationSuggestions[0]);
      return;
    }

    resolveCoordinatesFromLocation(e.currentTarget.value);
  };

  useEffect(() => {
    if (!showLocationSuggestions || !(isAddModalOpen || isEditModalOpen)) return undefined;

    const query = String(formData.location || "").trim();
    if (query.length < 3) {
      setLocationSuggestions([]);
      setLoadingLocationSuggestions(false);
      return undefined;
    }

    const fetchId = locationSuggestionFetchIdRef.current + 1;
    locationSuggestionFetchIdRef.current = fetchId;

    const timer = setTimeout(async () => {
      try {
        setLoadingLocationSuggestions(true);
        const rows = useGooglePlaces && googlePlacesReady && googleAutocompleteServiceRef.current
          ? await lookupGoogleLocationSuggestions(query)
          : [];

        if (locationSuggestionFetchIdRef.current !== fetchId) return;
        setLocationSuggestions(rows);
      } catch {
        if (locationSuggestionFetchIdRef.current !== fetchId) return;
        setLocationSuggestions([]);
      } finally {
        if (locationSuggestionFetchIdRef.current === fetchId) {
          setLoadingLocationSuggestions(false);
        }
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [
    formData.location,
    isAddModalOpen,
    isEditModalOpen,
    useGooglePlaces,
    googlePlacesReady,
    lookupGoogleLocationSuggestions,
    showLocationSuggestions,
  ]);

  const getLeadOptionLabel = useCallback((lead) => {
    const name = String(lead?.name || "").trim() || "Lead";
    const phone = String(lead?.phone || "").trim();
    const project = String(lead?.projectInterested || "").trim();
    const status = String(lead?.status || "").trim();

    return [name, phone, status, project].filter(Boolean).join(" | ");
  }, []);

  const buildSaleDetailsPayload = useCallback(() => {
    if (!isSoldStatusValue(formData.status)) {
      return { value: null };
    }

    const saleLeadId = String(formData.saleLeadId || "").trim();
    const salePaymentMode = String(formData.salePaymentMode || "").trim().toUpperCase();
    const salePaymentType = String(formData.salePaymentType || "").trim().toUpperCase();
    const saleTotalAmount = Number(formData.saleTotalAmount);
    const saleRemainingAmount =
      formData.saleRemainingAmount === "" ? null : Number(formData.saleRemainingAmount);
    const salePaymentReference = String(formData.salePaymentReference || "").trim();
    const saleNote = String(formData.saleNote || "").trim();

    if (!saleLeadId) {
      return { error: "Lead selection is required when status is Sold" };
    }

    if (!salePaymentMode) {
      return { error: "Payment mode is required when status is Sold" };
    }

    if (!salePaymentType) {
      return { error: "Payment type is required when status is Sold" };
    }

    if (!Number.isFinite(saleTotalAmount) || saleTotalAmount <= 0) {
      return { error: "Total sold amount must be greater than 0" };
    }

    let remainingAmount = 0;
    if (salePaymentType === "PARTIAL") {
      if (!Number.isFinite(saleRemainingAmount) || saleRemainingAmount <= 0) {
        return { error: "Remaining amount is required for partial payment" };
      }
      remainingAmount = saleRemainingAmount;
    }

    if (isNonCashPaymentMode(salePaymentMode) && !salePaymentReference) {
      return { error: "Payment reference is required for non-cash sold payment" };
    }

    return {
      value: {
        leadId: saleLeadId,
        paymentMode: salePaymentMode,
        paymentType: salePaymentType,
        totalAmount: saleTotalAmount,
        remainingAmount,
        paymentReference: isNonCashPaymentMode(salePaymentMode) ? salePaymentReference : "",
        note: saleNote,
        soldAt: new Date().toISOString(),
      },
    };
  }, [formData]);

  const buildInventoryPayloadFromForm = useCallback(({
    finalLocation,
    trimmedReservationReason,
    saleDetails,
    parsedSiteLocation,
  }) => {
    const inventoryType = String(formData.inventoryType || "COMMERCIAL").toUpperCase();
    const subtypeData = formData.inventorySubtypeData || {};
    const payloadSubtype = getInventorySubtypeValue(formData);
    const isLandOnlyPayload = ["PLOT", "FARM_HOUSE"].includes(payloadSubtype);
    // Their main area is the plot, so it is not also saved as carpet area.
    const keepsCarpetSeparate = isLandOnlyPayload || PLOT_BASED_SUBTYPES.has(payloadSubtype);
    const subtypeFieldKeys = new Set(
      (getInventorySubtypeConfig(inventoryType, payloadSubtype)?.fields || []).map((field) => field.key),
    );
    const subtypeHasField = (...keys) => keys.some((key) => subtypeFieldKeys.has(key));
    // When the chosen property type shows its own checkbox for an amenity, that
    // checkbox is the source of truth; otherwise keep the older form field.
    const subtypeFlag = (keys, legacyValue) =>
      (subtypeHasField(...keys) ? getSubtypeCheckbox(subtypeData, ...keys) : Boolean(legacyValue));

    const payload = {
      title: formData.title.trim(),
      projectName: formData.title.trim(),
      towerName: String(formData.buildingName || "Main").trim() || "Main",
      unitNumber: formData.propertyId.trim(),
      propertyId: formData.propertyId.trim(),
      inventoryType,
      location: finalLocation,
      city: String(formData.city || "").trim(),
      area: String(formData.area || "").trim(),
      pincode: String(formData.pincode || "").trim(),
      buildingName: String(formData.buildingName || "").trim(),
      floorNumber: toNumberOrNull(formData.floorNumber),
      totalFloors: toNumberOrNull(formData.totalFloors),
      // Plots / farm houses fall back to the plot or land area from their details.
      totalArea: toNumberOrNull(formData.totalArea)
        ?? (isLandOnlyPayload ? toSubtypeDataNumber(subtypeData, "plotArea", "landArea") : null),
      // The "Carpet Area" input edits totalArea; save it as carpet area too.
      carpetArea: keepsCarpetSeparate
        ? toNumberOrNull(formData.carpetArea)
        : (toNumberOrNull(formData.totalArea) ?? toNumberOrNull(formData.carpetArea)),
      builtUpArea: toNumberOrNull(formData.builtUpArea),
      superBuiltUpArea: toNumberOrNull(formData.superBuiltUpArea),
      length: toNumberOrNull(formData.length),
      width: toNumberOrNull(formData.width),
      height: toNumberOrNull(formData.height),
      areaUnit: String(formData.areaUnit || "SQ_FT").toUpperCase(),
      price: isInventoryPriceRequired(formData.type)
        ? Number(getEffectiveSalePrice(formData))
        : toNumberOrNull(formData.price),
      priceBasis: isPricedPerArea(formData) ? "PER_AREA" : "TOTAL",
      pricePerArea: isPricedPerArea(formData) ? toNumberOrNull(formData.pricePerArea) : null,
      rent: toNumberOrNull(formData.rent),
      maintenanceCharges: toNumberOrNull(formData.maintenanceCharges),
      // Rental-only terms are cleared for sale-only listings.
      deposit: isInventoryRentRequired(formData.type) ? toNumberOrNull(formData.deposit) : null,
      depositMonths: isInventoryRentRequired(formData.type) ? toNumberOrNull(formData.depositMonths) : null,
      agreementYears: isInventoryRentRequired(formData.type) ? toNumberOrNull(formData.agreementYears) : null,
      lockInYears: isInventoryRentRequired(formData.type) ? toNumberOrNull(formData.lockInYears) : null,
      // Only a property that is for sale can come with a tenant already paying rent.
      currentRentalIncome: isInventoryPriceRequired(formData.type) ? toNumberOrNull(formData.currentRentalIncome) : null,
      officeNumber: String(formData.officeNumber || "").trim(),
      documentsAvailable: {
        registry: Boolean(formData.documentsAvailable?.registry),
        searchReport: Boolean(formData.documentsAvailable?.searchReport),
        electricityNoc: Boolean(formData.documentsAvailable?.electricityNoc),
        maintenanceNoc: Boolean(formData.documentsAvailable?.maintenanceNoc),
        taxReceipt: Boolean(formData.documentsAvailable?.taxReceipt),
        loanNoc: Boolean(formData.documentsAvailable?.loanNoc),
      },
      ownerName: String(formData.ownerName || "").trim(),
      ownerNumber: String(formData.ownerNumber || "").trim(),
      ownerWhatsappNumber: String(formData.ownerWhatsappNumber || "").trim(),
      ownerContacts: (formData.ownerContacts || [])
        .map((contact) => ({
          role: contact.role || "OTHER",
          name: String(contact.name || "").trim(),
          number: String(contact.number || "").trim(),
        }))
        .filter((contact) => contact.name || contact.number),
      ownerType: String(formData.ownerType || "").toUpperCase(),
      ownershipType: String(formData.ownershipType || "").toUpperCase(),
      businessModel: String(formData.businessModel || "").toUpperCase(),
      sourceType: String(formData.sourceType || "").toUpperCase(),
      projectId: formData.projectLinkId || null,
      appliedPlcs: formData.projectLinkId && Array.isArray(formData.appliedPlcs) ? formData.appliedPlcs : [],
      enterpriseDetails: formData.businessModel === "ENTERPRISE"
        ? {
          leaseRent: formData.enterpriseDetails?.leaseRent === "" ? null : Number(formData.enterpriseDetails?.leaseRent),
          clientRent: formData.enterpriseDetails?.clientRent === "" ? null : Number(formData.enterpriseDetails?.clientRent),
          clientName: String(formData.enterpriseDetails?.clientName || "").trim(),
          rentDueDay: formData.enterpriseDetails?.rentDueDay === "" ? null : Number(formData.enterpriseDetails?.rentDueDay),
          paymentStatus: String(formData.enterpriseDetails?.paymentStatus || "").toUpperCase(),
          lastPaymentDate: formData.enterpriseDetails?.lastPaymentDate || null,
        }
        : null,
      keyManagerName: String(formData.keyManagerName || "").trim(),
      keyManagerNumber: String(formData.keyManagerNumber || "").trim(),
      brokerName: String(formData.brokerName || "").trim(),
      brokerNumber: String(formData.brokerNumber || "").trim(),
      developerName: String(formData.developerName || "").trim(),
      developerNumber: String(formData.developerNumber || "").trim(),
      dealType: String(formData.dealType || "").toUpperCase(),
      propertyDate: formData.propertyDate || null,
      gstApplicable: Boolean(formData.gstApplicable),
      type: formData.type,
      // Derive the residential category from the chosen property type so a
      // House is never saved (or kept, on edit) as the default "Flat".
      category: inventoryType === "RESIDENTIAL" && formData.residentialPropertyType
        ? normalizeInventoryCategory(formData.residentialPropertyType, "RESIDENTIAL")
        : formData.category,
      furnishingStatus: String(formData.furnishingStatus || "").toUpperCase(),
      status: formData.status,
      reservationReason: isReservedStatusValue(formData.status)
        ? trimmedReservationReason
        : "",
      saleDetails: saleDetails,
      images: Array.isArray(formData.images) ? formData.images : [],
      floorPlans: Array.isArray(formData.floorPlans) ? formData.floorPlans : [],
      documents: Array.isArray(formData.documents) ? formData.documents : [],
      videoTours: Array.isArray(formData.videoTours) ? formData.videoTours : [],
    };

    if (inventoryType === "COMMERCIAL") {
      payload.commercialDetails = {
        officeType: String(formData.officeType || "").toUpperCase(),
        officeLayout: {
          totalCabins:
            toSubtypeDataNumber(subtypeData, "cabins", "privateCabins")
            ?? toNumberOrNull(formData.commercialTotalCabins),
          cabinSeats: toSubtypeDataNumber(subtypeData, "cabinSeats") ?? toNumberOrNull(formData.commercialCabinSeats),
          workstations:
            toSubtypeDataNumber(subtypeData, "workstations", "workstation")
            ?? toNumberOrNull(formData.commercialWorkstations),
          seats:
            toSubtypeDataNumber(subtypeData, "seats", "requiredSeats")
            ?? toNumberOrNull(formData.commercialSeats),
          conferenceRooms:
            toSubtypeDataNumber(subtypeData, "conferenceRooms")
            ?? toNumberOrNull(formData.commercialConferenceRooms),
          conferenceSeats:
            toSubtypeDataNumber(subtypeData, "conferenceSeats")
            ?? toNumberOrNull(formData.commercialConferenceSeats),
          receptionArea: getSubtypeCheckbox(subtypeData, "receptionArea", "reception") || Boolean(formData.commercialReceptionArea),
          waitingArea: getSubtypeCheckbox(subtypeData, "waitingArea") || Boolean(formData.commercialWaitingArea),
        },
        subtypeData,
        amenities: {
          pantry: subtypeFlag(["pantry"], formData.commercialPantry),
          cafeteria: subtypeFlag(["cafeteria"], formData.commercialCafeteria),
          washroomType: String(formData.commercialWashroomType || "").toUpperCase(),
          serverRoom: subtypeFlag(["serverRoom"], formData.commercialServerRoom),
          storageRoom: subtypeFlag(["storageRoom"], formData.commercialStorageRoom),
          breakoutArea: subtypeFlag(["breakoutArea"], formData.commercialBreakoutArea),
          liftAvailable: subtypeFlag(["liftAvailable", "liftAccess"], formData.commercialLiftAvailable),
          powerBackup: subtypeFlag(["powerBackup"], formData.commercialPowerBackup),
          centralAC: subtypeFlag(["centralAC"], formData.commercialCentralAC),
        },
        buildingDetails: {
          totalFloors: toNumberOrNull(formData.commercialBuildingTotalFloors),
          parkingType:
            String(formData.commercialParkingType || "").toUpperCase()
            || (getSubtypeCheckbox(subtypeData, "parking", "reservedParking") ? "COVERED" : ""),
          parkingSlots:
            toNumberOrNull(formData.commercialParkingSlots)
            ?? (getSubtypeCheckbox(subtypeData, "parking", "reservedParking") ? 1 : null),
          securityType: String(formData.commercialSecurityType || "").toUpperCase(),
          fireSafety: subtypeFlag(["fireSafety"], formData.commercialFireSafety),
        },
        availability: {
          readyToMove: Boolean(formData.commercialReadyToMove),
          underConstruction: Boolean(formData.commercialUnderConstruction),
          availableFrom: formData.commercialAvailableFrom || null,
        },
      };
    }

    if (inventoryType === "RESIDENTIAL") {
      payload.residentialDetails = {
        propertyType: normalizeInventoryResidentialPropertyType(formData.residentialPropertyType),
        subtypeData,
        bhkType: subtypeHasField("bhkType")
          ? toBhkTypeValue(subtypeData.bhkType)
          : String(formData.residentialBhkType || "").toUpperCase(),
        bedrooms: toNumberOrNull(formData.residentialBedrooms),
        bathrooms: subtypeHasField("bathrooms")
          ? toLeadingNumber(subtypeData.bathrooms)
          : toNumberOrNull(formData.residentialBathrooms),
        balcony: subtypeHasField("balconies")
          ? toSubtypeDataNumber(subtypeData, "balconies")
          : toNumberOrNull(formData.residentialBalcony),
        studyRoom: subtypeFlag(["studyRoom"], formData.residentialStudyRoom),
        servantRoom: subtypeFlag(["servantRoom"], formData.residentialServantRoom),
        parking: subtypeHasField("parking", "privateParking")
          ? (getSubtypeCheckbox(subtypeData, "parking", "privateParking")
            ? (toNumberOrNull(formData.residentialParking) || 1)
            : null)
          : toNumberOrNull(formData.residentialParking),
        amenities: {
          modularKitchen: subtypeFlag(["modularKitchen"], formData.residentialModularKitchen),
          lift: subtypeFlag(["lift"], formData.residentialLift),
          security: subtypeFlag(["security"], formData.residentialSecurity),
          powerBackup: subtypeFlag(["powerBackup"], formData.residentialPowerBackup),
          gym: subtypeFlag(["gym"], formData.residentialGym),
          swimmingPool: subtypeFlag(["swimmingPool"], formData.residentialSwimmingPool),
          clubhouse: subtypeFlag(["clubhouse"], formData.residentialClubhouse),
        },
        utilities: {
          waterSupply: String(formData.residentialWaterSupply || "").toUpperCase(),
          electricityBackup: Boolean(formData.residentialElectricityBackup),
          gasPipeline: subtypeFlag(["gasPipeline"], formData.residentialGasPipeline),
        },
      };
    }

    if (isReservedStatusValue(formData.status)) {
      payload.reservationLeadId = String(formData.reservationLeadId || "").trim() || null;
    }

    if (parsedSiteLocation.value) {
      payload.siteLocation = parsedSiteLocation.value;
    }

    return payload;
  }, [formData]);

  const handleSaveAsset = async () => {
    if (!canOpenCreateModal) return;

    const derivedLocation = [formData.city, formData.area, formData.pincode]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .join(", ");
    const finalLocation = String(formData.location || "").trim() || derivedLocation;

    if (!formData.title.trim() || !finalLocation) {
      setFormError("Property name and location are required");
      return;
    }

    if (!isValidPincode(formData.pincode)) {
      setFormError("Pincode must be a 6-digit Indian PIN code");
      return;
    }

    if (isInventoryPriceRequired(formData.type) && getEffectiveSalePrice(formData) === "") {
      setFormError(isPricedPerArea(formData)
        ? "Enter the rate and an area (carpet, built-up or super built-up) to work out the price"
        : "Price is required for Sale listings");
      return;
    }

    if (isInventoryRentRequired(formData.type) && formData.rent === "") {
      setFormError("Rent is required for Rent listings");
      return;
    }

    const parsedSiteLocation = toSiteLocationPayload({
      lat: formData.locationLat,
      lng: formData.locationLng,
    });

    if (parsedSiteLocation.error) {
      setFormError(parsedSiteLocation.error);
      return;
    }

    const trimmedReservationReason = String(formData.reservationReason || "").trim();
    if (isReservedStatusValue(formData.status) && !String(formData.reservationLeadId || "").trim()) {
      setFormError("Select the lead this property is blocked for");
      return;
    }
    if (isReservedStatusValue(formData.status) && !trimmedReservationReason) {
      setFormError("Block reason is required when status is Blocked");
      return;
    }

    const saleDetailsPayload = buildSaleDetailsPayload();
    if (saleDetailsPayload.error) {
      setFormError(saleDetailsPayload.error);
      return;
    }

    try {
      setSaving(true);
      setError("");
      setFormError("");
      setSuccess("");

      const payload = buildInventoryPayloadFromForm({
        finalLocation,
        trimmedReservationReason,
        saleDetails: saleDetailsPayload.value,
        parsedSiteLocation,
      });
      if (databaseLink?.buildingId) payload.buildingId = databaseLink.buildingId;
      if (databaseLink?.sourceId) payload.initialSourceContactId = databaseLink.sourceId;

      // A Channel Partner's property waits for Admin / Manager approval.
      if (role === "CHANNEL_PARTNER") {
        await createInventoryCreateRequest(payload);
        setSuccess("Property sent to Admin / Manager for approval");
        closeFormModal();
        fetchAssets();
        return;
      }

      const createdAsset = await createInventoryAsset(payload);
      if (createdAsset) {
        setAssets((prev) => [createdAsset, ...prev]);
        setSuccess("Asset added to inventory");
      } else {
        setSuccess("Property sent for approval");
        fetchAssets();
      }
      closeFormModal();
    } catch (saveError) {
      console.error(`Save asset failed: ${toErrorMessage(saveError, "Unknown error")}`);
      setFormError(toErrorMessage(saveError, "Failed to save asset"), [400, 403, 409, 422].includes(saveError.response?.status));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenEditModal = async (asset, options = {}) => {
    if (!canOpenEditModal || !asset?._id) return;

    try {
      const detail = await getInventoryAssetById(asset._id);
      const fullAsset = detail?.asset || detail?.inventory || null;
      if (fullAsset?._id) {
        asset = { ...asset, ...fullAsset };
        setAssets((prev) =>
          prev.map((row) => (row._id === fullAsset._id ? { ...row, ...fullAsset } : row)),
        );
      }
    } catch (detailError) {
      console.error(`Load inventory detail failed: ${toErrorMessage(detailError, "Unknown error")}`);
    }

    const forcedStatus = String(options?.status || "").trim();
    // The API reports Blocked as the legacy "Reserved"; map it back so the
    // Status dropdown shows Blocked instead of falling back to Available.
    const resolvedStatus = toApiStatus(forcedStatus || asset.status || "Available");
    const existingSaleDetails = asset?.saleDetails || {};

    const existingSiteLat = toCoordinateNumber(asset?.siteLocation?.lat);
    const existingSiteLng = toCoordinateNumber(asset?.siteLocation?.lng);

    setError("");
    setFormError("");
    setSuccess("");
    clearLocationSuggestionState();
    setIsAddModalOpen(false);
    setEditingAssetId(asset._id);
    const existingCommercial = asset.commercialDetails || {};
    const existingCommercialLayout = existingCommercial.officeLayout || {};
    const existingCommercialAmenities = existingCommercial.amenities || {};
    const existingCommercialBuilding = existingCommercial.buildingDetails || {};
    const existingCommercialAvailability = existingCommercial.availability || {};
    const existingResidential = asset.residentialDetails || {};
    const existingResidentialAmenities = existingResidential.amenities || {};
    const existingResidentialUtilities = existingResidential.utilities || {};

    setFormData({
      ...DEFAULT_FORM,
      propertyId: String(asset.propertyId || asset.unitNumber || "").trim(),
      title: asset.projectName || asset.title || "",
      inventoryType: String(asset.inventoryType || "COMMERCIAL").toUpperCase(),
      location: asset.location || "",
      city: asset.city || "",
      area: asset.area || "",
      pincode: asset.pincode || "",
      buildingName: asset.buildingName || asset.towerName || "",
      floorNumber: asset.floorNumber ?? "",
      totalFloors: asset.totalFloors ?? "",
      totalArea: asset.totalArea ?? "",
      carpetArea: asset.carpetArea ?? "",
      builtUpArea: asset.builtUpArea ?? "",
      superBuiltUpArea: asset.superBuiltUpArea ?? "",
      priceBasis: asset.priceBasis === "PER_AREA" ? "PER_AREA" : "TOTAL",
      pricePerArea: asset.pricePerArea ?? "",
      length: asset.length ?? "",
      width: asset.width ?? "",
      height: asset.height ?? "",
      areaUnit: asset.areaUnit || "SQ_FT",
      maintenanceCharges: asset.maintenanceCharges ?? "",
      deposit: asset.deposit ?? "",
      depositMonths: asset.depositMonths ?? "",
      agreementYears: asset.agreementYears ?? "",
      lockInYears: asset.lockInYears ?? "",
      currentRentalIncome: asset.currentRentalIncome ?? "",
      officeNumber: asset.officeNumber || "",
      documentsAvailable: {
        registry: Boolean(asset.documentsAvailable?.registry),
        searchReport: Boolean(asset.documentsAvailable?.searchReport),
        electricityNoc: Boolean(asset.documentsAvailable?.electricityNoc),
        maintenanceNoc: Boolean(asset.documentsAvailable?.maintenanceNoc),
        taxReceipt: Boolean(asset.documentsAvailable?.taxReceipt),
        loanNoc: Boolean(asset.documentsAvailable?.loanNoc),
      },
      ownerName: asset.ownerName || "",
      ownerNumber: asset.ownerNumber || "",
      ownerWhatsappNumber: asset.ownerWhatsappNumber || "",
      ownerContacts: Array.isArray(asset.ownerContacts)
        ? asset.ownerContacts.map((contact) => ({
          role: contact?.role || "OTHER",
          name: contact?.name || "",
          number: contact?.number || "",
        }))
        : [],
      ownerType: asset.ownerType || "",
      ownershipType: asset.ownershipType || "",
      businessModel: asset.businessModel || "",
      sourceType: asset.sourceType || "",
      projectLinkId: String(asset.projectId?._id || asset.projectId || ""),
      appliedPlcs: Array.isArray(asset.appliedPlcs) ? asset.appliedPlcs : [],
      enterpriseDetails: {
        leaseRent: asset.enterpriseDetails?.leaseRent ?? "",
        clientRent: asset.enterpriseDetails?.clientRent ?? "",
        clientName: asset.enterpriseDetails?.clientName || "",
        rentDueDay: asset.enterpriseDetails?.rentDueDay ?? "",
        paymentStatus: asset.enterpriseDetails?.paymentStatus || "",
        lastPaymentDate: asset.enterpriseDetails?.lastPaymentDate ? String(asset.enterpriseDetails.lastPaymentDate).slice(0, 10) : "",
      },
      keyManagerName: asset.keyManagerName || "",
      keyManagerNumber: asset.keyManagerNumber || "",
      brokerName: asset.brokerName || "",
      brokerNumber: asset.brokerNumber || "",
      developerName: asset.developerName || "",
      developerNumber: asset.developerNumber || "",
      dealType: asset.dealType || "",
      propertyDate: asset.propertyDate ? String(asset.propertyDate).slice(0, 10) : "",
      gstApplicable: Boolean(asset.gstApplicable),
      furnishingStatus: asset.furnishingStatus || "",
      locationLat: existingSiteLat === null ? "" : String(existingSiteLat),
      locationLng: existingSiteLng === null ? "" : String(existingSiteLng),
      price:
        asset.price === null || asset.price === undefined || Number.isNaN(Number(asset.price))
          ? ""
          : String(asset.price),
      rent:
        asset.rent === null || asset.rent === undefined || Number.isNaN(Number(asset.rent))
          ? ""
          : String(asset.rent),
      type: asset.type || "Sale",
      category: normalizeInventoryCategory(asset.category, asset.inventoryType || "COMMERCIAL"),
      status: resolvedStatus,
      officeType: existingCommercial.officeType || "",
      commercialTotalCabins: existingCommercialLayout.totalCabins ?? "",
      commercialCabinSeats: existingCommercialLayout.cabinSeats ?? "",
      commercialWorkstations: existingCommercialLayout.workstations ?? "",
      commercialSeats: existingCommercialLayout.seats ?? "",
      commercialConferenceRooms: existingCommercialLayout.conferenceRooms ?? "",
      commercialConferenceSeats: existingCommercialLayout.conferenceSeats ?? "",
      commercialReceptionArea: Boolean(existingCommercialLayout.receptionArea),
      commercialWaitingArea: Boolean(existingCommercialLayout.waitingArea),
      commercialPantry: Boolean(existingCommercialAmenities.pantry),
      commercialCafeteria: Boolean(existingCommercialAmenities.cafeteria),
      commercialWashroomType: existingCommercialAmenities.washroomType || "",
      commercialServerRoom: Boolean(existingCommercialAmenities.serverRoom),
      commercialStorageRoom: Boolean(existingCommercialAmenities.storageRoom),
      commercialBreakoutArea: Boolean(existingCommercialAmenities.breakoutArea),
      commercialLiftAvailable: Boolean(existingCommercialAmenities.liftAvailable),
      commercialPowerBackup: Boolean(existingCommercialAmenities.powerBackup),
      commercialCentralAC: Boolean(existingCommercialAmenities.centralAC),
      commercialBuildingTotalFloors: existingCommercialBuilding.totalFloors ?? "",
      commercialParkingType: existingCommercialBuilding.parkingType || "",
      commercialParkingSlots: existingCommercialBuilding.parkingSlots ?? "",
      commercialSecurityType: existingCommercialBuilding.securityType || "",
      commercialFireSafety: Boolean(existingCommercialBuilding.fireSafety),
      commercialReadyToMove: Boolean(existingCommercialAvailability.readyToMove),
      commercialUnderConstruction: Boolean(existingCommercialAvailability.underConstruction),
      commercialAvailableFrom: existingCommercialAvailability.availableFrom
        ? new Date(existingCommercialAvailability.availableFrom).toISOString().slice(0, 10)
        : "",
      inventorySubtypeData:
        String(asset.inventoryType || "COMMERCIAL").toUpperCase() === "COMMERCIAL"
          ? { ...(existingCommercial.subtypeData || {}) }
          : { ...(existingResidential.subtypeData || {}) },
      residentialPropertyType: normalizeInventoryResidentialPropertyType(existingResidential.propertyType),
      residentialBhkType: existingResidential.bhkType || "",
      residentialBedrooms: existingResidential.bedrooms ?? "",
      residentialBathrooms: existingResidential.bathrooms ?? "",
      residentialBalcony: existingResidential.balcony ?? "",
      residentialStudyRoom: Boolean(existingResidential.studyRoom),
      residentialServantRoom: Boolean(existingResidential.servantRoom),
      residentialParking: existingResidential.parking ?? "",
      residentialModularKitchen: Boolean(existingResidentialAmenities.modularKitchen),
      residentialLift: Boolean(existingResidentialAmenities.lift),
      residentialSecurity: Boolean(existingResidentialAmenities.security),
      residentialPowerBackup: Boolean(existingResidentialAmenities.powerBackup),
      residentialGym: Boolean(existingResidentialAmenities.gym),
      residentialSwimmingPool: Boolean(existingResidentialAmenities.swimmingPool),
      residentialClubhouse: Boolean(existingResidentialAmenities.clubhouse),
      residentialWaterSupply: existingResidentialUtilities.waterSupply || "",
      residentialElectricityBackup: Boolean(existingResidentialUtilities.electricityBackup),
      residentialGasPipeline: Boolean(existingResidentialUtilities.gasPipeline),
      reservationReason: asset.reservationReason || "",
      reservationLeadId: String(asset?.reservationLeadId?._id || asset?.reservationLeadId || "").trim(),
      saleLeadId: String(existingSaleDetails?.leadId?._id || existingSaleDetails?.leadId || "").trim(),
      salePaymentMode: String(existingSaleDetails?.paymentMode || "").trim().toUpperCase(),
      salePaymentType: String(existingSaleDetails?.paymentType || "").trim().toUpperCase(),
      saleTotalAmount:
        existingSaleDetails?.totalAmount === null
        || existingSaleDetails?.totalAmount === undefined
        || Number.isNaN(Number(existingSaleDetails?.totalAmount))
          ? ""
          : String(existingSaleDetails.totalAmount),
      saleRemainingAmount:
        existingSaleDetails?.remainingAmount === null
        || existingSaleDetails?.remainingAmount === undefined
        || Number.isNaN(Number(existingSaleDetails?.remainingAmount))
          ? ""
          : String(existingSaleDetails.remainingAmount),
      salePaymentReference: String(existingSaleDetails?.paymentReference || "").trim(),
      saleNote: String(existingSaleDetails?.note || "").trim(),
      images: Array.isArray(asset.images) ? asset.images : [],
      floorPlans: Array.isArray(asset.floorPlans) ? asset.floorPlans : [],
      documents: Array.isArray(asset.documents) ? asset.documents : [],
      videoTours: Array.isArray(asset.videoTours) ? asset.videoTours : [],
    });
    setLocationBaseline({
      location: asset.location || "",
      locationLat: existingSiteLat === null ? "" : String(existingSiteLat),
      locationLng: existingSiteLng === null ? "" : String(existingSiteLng),
    });
    setFormStep(INVENTORY_FORM_STEPS[0].id);
    setIsEditModalOpen(true);
  };

  const handleUpdateAsset = async () => {
    if (!canOpenEditModal || !editingAssetId) return;

    const derivedLocation = [formData.city, formData.area, formData.pincode]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .join(", ");
    const finalLocation = String(formData.location || "").trim() || derivedLocation;

    if (!formData.title.trim() || !finalLocation) {
      setFormError("Property name and location are required");
      return;
    }

    if (!isValidPincode(formData.pincode)) {
      setFormError("Pincode must be a 6-digit Indian PIN code");
      return;
    }

    if (isInventoryPriceRequired(formData.type) && getEffectiveSalePrice(formData) === "") {
      setFormError(isPricedPerArea(formData)
        ? "Enter the rate and an area (carpet, built-up or super built-up) to work out the price"
        : "Price is required for Sale listings");
      return;
    }

    if (isInventoryRentRequired(formData.type) && formData.rent === "") {
      setFormError("Rent is required for Rent listings");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setFormError("");
      setSuccess("");

      let locationLatInput = formData.locationLat;
      let locationLngInput = formData.locationLng;

      const currentLocation = formData.location.trim();
      const baselineLocation = String(locationBaseline.location || "").trim();
      const locationChanged = currentLocation !== baselineLocation;

      const currentLat = toCoordinateNumber(locationLatInput);
      const currentLng = toCoordinateNumber(locationLngInput);
      const baselineLat = toCoordinateNumber(locationBaseline.locationLat);
      const baselineLng = toCoordinateNumber(locationBaseline.locationLng);

      const hasCompleteCoordinates = currentLat !== null && currentLng !== null;
      const coordinatesUnchangedFromBaseline =
        currentLat === baselineLat && currentLng === baselineLng;

      if (locationChanged && (!hasCompleteCoordinates || coordinatesUnchangedFromBaseline)) {
        setResolvingLocation(true);
        const resolved = await lookupCoordinatesByLocation(currentLocation);
        if (!resolved) {
          setFormError(
            "Location changed but coordinates could not be resolved. Use Get Lat/Lng or enter coordinates manually.",
          );
          return;
        }

        locationLatInput = String(resolved.lat);
        locationLngInput = String(resolved.lng);
        setFormData((prev) => ({
          ...prev,
          location: resolved.query,
          locationLat: locationLatInput,
          locationLng: locationLngInput,
        }));
      }

      const parsedSiteLocation = toSiteLocationPayload({
        lat: locationLatInput,
        lng: locationLngInput,
      });

      if (parsedSiteLocation.error) {
        setFormError(parsedSiteLocation.error);
        return;
      }

      const trimmedReservationReason = String(formData.reservationReason || "").trim();
      if (isReservedStatusValue(formData.status) && !String(formData.reservationLeadId || "").trim()) {
        setFormError("Select the lead this property is blocked for");
        return;
      }
      if (isReservedStatusValue(formData.status) && !trimmedReservationReason) {
        setFormError("Block reason is required when status is Blocked");
        return;
      }

      const saleDetailsPayload = buildSaleDetailsPayload();
      if (saleDetailsPayload.error) {
        setFormError(saleDetailsPayload.error);
        return;
      }

      const payload = buildInventoryPayloadFromForm({
        finalLocation,
        trimmedReservationReason,
        saleDetails: saleDetailsPayload.value,
        parsedSiteLocation,
      });

      if (canManage) {
        const updatedAsset = await updateInventoryAsset(editingAssetId, payload);
        setAssets((prev) =>
          prev.map((asset) => (String(asset._id) === String(editingAssetId) ? updatedAsset : asset)),
        );
        setSuccess("Asset updated");
      } else {
        await requestInventoryUpdateChange(editingAssetId, payload);
        setSuccess("Edit request submitted for admin approval");
      }
      closeFormModal();
    } catch (updateError) {
      console.error(`Update asset failed: ${toErrorMessage(updateError, "Unknown error")}`);
      setFormError(toErrorMessage(updateError, "Failed to update asset"), [400, 403, 409, 422].includes(updateError.response?.status));
    } finally {
      setSaving(false);
      setResolvingLocation(false);
    }
  };

  const handleDeleteAsset = async (assetId) => {
    if (!canDeleteDirect && !canRequestDelete) return;
    if (pendingDeleteAssetIds.has(String(assetId || ""))) {
      setError("Delete has already been requested for this property");
      return;
    }

    const shouldDelete = window.confirm(
      canDeleteDirect
        ? "Delete this asset from inventory?"
        : "Submit delete request to Admin for approval?",
    );
    if (!shouldDelete) return;

    try {
      setDeletingId(assetId);
      setError("");
      setSuccess("");

      if (canDeleteDirect) {
        const result = await deleteInventoryAsset(assetId);
        if (isDeleteApprovalPending(result)) {
          setSuccess(deleteOutcomeMessage(result));
        } else {
          setAssets((prev) => prev.filter((asset) => asset._id !== assetId));
          setSuccess("Asset deleted");
        }
      } else {
        const request = await requestInventoryDelete(assetId, "Delete requested from inventory workspace");
        if (request) {
          setPendingRequests((prev) => [
            request,
            ...prev.filter((row) => String(row?._id || "") !== String(request?._id || "")),
          ]);
        }
        setSuccess("Delete request submitted for admin approval");
      }
    } catch (deleteError) {
      console.error(`Delete asset failed: ${toErrorMessage(deleteError, "Unknown error")}`);
      setError(toErrorMessage(deleteError, "Failed to delete or request delete"));
    } finally {
      setDeletingId("");
    }
  };

  const handleStatusChange = async (assetId, status) => {
    if (!canManage) return;

    const asset = assets.find((row) => String(row._id) === String(assetId));
    if (!asset) return;

    if (status === "Sold") {
      setError("");
      handleOpenEditModal(asset, { status: "Sold" });
      setSuccess("Fill sold payment details and update the property");
      return;
    }

    if (status === "Blocked") {
      setError("");
      openReserveModal(assetId, "direct");
      return;
    }

    try {
      setUpdatingStatusId(assetId);
      setError("");
      setSuccess("");
      const optimisticUpdatedAt = new Date().toISOString();
      setAssets((prev) =>
        prev.map((row) =>
          String(row?._id || "") === String(assetId)
            ? {
              ...row,
              status,
              reservationReason: "",
              reservationLeadId: null,
              reservationLead: null,
              updatedAt: optimisticUpdatedAt,
            }
            : row),
      );

      const updated = await updateInventoryAsset(assetId, {
        status,
        reservationReason: "",
      });
      setAssets((prev) => prev.map((asset) => (asset._id === assetId ? updated : asset)));
      setSuccess("Asset status updated");
    } catch (statusError) {
      console.error(`Update status failed: ${toErrorMessage(statusError, "Unknown error")}`);
      setAssets((prev) =>
        prev.map((row) => (String(row?._id || "") === String(assetId) ? asset : row)),
      );
      setError(toErrorMessage(statusError, "Failed to update status"));
    } finally {
      setUpdatingStatusId("");
    }
  };

  const handleStatusChangeRequest = async (assetId, status) => {
    if (!canRequestStatusChange) return;

    const asset = assets.find((row) => String(row._id) === String(assetId));
    const currentStatus = toApiStatus(asset?.status || "");
    if (!asset || !status || status === currentStatus) {
      setError("Please select a different status");
      return;
    }

    if (status === "Sold") {
      setError("");
      handleOpenEditModal(asset, { status: "Sold" });
      setSuccess("Fill sold details and submit request for admin approval");
      return;
    }

    if (status === "Blocked") {
      setError("");
      openReserveModal(assetId, "request");
      return;
    }

    try {
      setRequestingStatusId(assetId);
      setError("");
      setSuccess("");

      await requestInventoryStatusChange(assetId, status);
      setSuccess("Status change request submitted for admin approval");
    } catch (requestError) {
      console.error(`Request status change failed: ${toErrorMessage(requestError, "Unknown error")}`);
      setError(toErrorMessage(requestError, "Failed to submit status change request"));
    } finally {
      setRequestingStatusId("");
    }
  };

  const handleReserveSubmit = async () => {
    if (!reserveAssetId) return;

    const normalizedLeadId = String(reserveLeadId || "").trim();
    const normalizedReason = String(reserveReason || "").trim();

    if (!normalizedLeadId) {
      setError("Lead selection is required when status is Blocked");
      return;
    }

    if (!normalizedReason) {
      setError("Block reason is required when status is Blocked");
      return;
    }

    try {
      setReserveSubmitting(true);
      setError("");
      setSuccess("");

      if (reserveMode === "request") {
        setRequestingStatusId(reserveAssetId);
        await requestInventoryStatusChange(reserveAssetId, "Blocked", {
          leadId: normalizedLeadId,
          reservationReason: normalizedReason,
        });
        setSuccess("Block request submitted for admin approval");
      } else {
        setUpdatingStatusId(reserveAssetId);
        const updated = await updateInventoryAsset(reserveAssetId, {
          status: "Blocked",
          reservationLeadId: normalizedLeadId,
          reservationReason: normalizedReason,
        });
        setAssets((prev) =>
          prev.map((asset) => (String(asset._id) === String(reserveAssetId) ? updated : asset)));
        setSuccess("Property blocked successfully");
      }

      closeReserveModal();
    } catch (reserveError) {
      console.error(`Block property failed: ${toErrorMessage(reserveError, "Unknown error")}`);
      setError(toErrorMessage(reserveError, "Failed to block property"));
    } finally {
      setReserveSubmitting(false);
      setUpdatingStatusId("");
      setRequestingStatusId("");
    }
  };

  const handleOpenDetails = (assetId) => {
    if (!assetId) return;
    navigate(`/inventory/${assetId}`);
  };

  const handleShareAsset = (asset) => {
    const shareProperty = toSharePayload(asset);
    if (!shareProperty) return;

    navigate("/chat", {
      state: { shareProperty },
    });
  };

  const handleApproveRequest = async (requestId) => {
    if (!canReviewInventoryRequests || !requestId) return;

    try {
      setReviewingRequestId(requestId);
      setError("");
      setSuccess("");

      await approveInventoryRequest(requestId);
      setSuccess("Request approved and inventory updated");
      await fetchAssets();
    } catch (approveError) {
      console.error(`Approve request failed: ${toErrorMessage(approveError, "Unknown error")}`);
      setError(toErrorMessage(approveError, "Failed to approve request"));
    } finally {
      setReviewingRequestId("");
    }
  };

  const handleRejectRequest = async (requestId) => {
    if (!canReviewInventoryRequests || !requestId) return;

    const reason = window.prompt("Reject reason:");
    if (!reason || !reason.trim()) return;

    try {
      setReviewingRequestId(requestId);
      setError("");
      setSuccess("");

      await rejectInventoryRequest(requestId, reason.trim());
      setSuccess("Request rejected");
      await fetchAssets();
    } catch (rejectError) {
      console.error(`Reject request failed: ${toErrorMessage(rejectError, "Unknown error")}`);
      setError(toErrorMessage(rejectError, "Failed to reject request"));
    } finally {
      setReviewingRequestId("");
    }
  };

  const hasActiveInventoryFilters = Boolean(
    furnishingFilter || bhkFilter || cabinsFilter || seatsFilter || budgetRangeFilter
    || floorFilter || parkingFilter || pantryFilter || amenitiesFilter,
  );
  const clearInventoryFilters = () => {
    setFurnishingFilter("");
    setBhkFilter("");
    setCabinsFilter("");
    setSeatsFilter("");
    setBudgetRangeFilter("");
    setFloorFilter("");
    setParkingFilter("");
    setPantryFilter("");
    setAmenitiesFilter("");
  };

  const inventoryRequirementSection = (
    <div className={`${INVENTORY_MODAL_SECTION_CLASS} space-y-2 sm:col-span-2`}>
      <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>
        Property Details
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        <div>
          <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
            {formData.inventoryType === "COMMERCIAL" ? "Commercial Property Type" : "Residential Property Type"}
          </label>
          <InventoryModalSelect
            value={inventorySubtype}
            onChange={(event) => {
              const nextSubtype = event.target.value;
              setInventoryCustomNumberFields({});
              setFormData((prev) => ({
                ...prev,
                officeType: prev.inventoryType === "COMMERCIAL" ? nextSubtype : "",
                residentialPropertyType:
                  prev.inventoryType === "RESIDENTIAL"
                    ? normalizeInventoryResidentialPropertyType(nextSubtype)
                    : "",
                inventorySubtypeData: {},
                category:
                  prev.inventoryType === "RESIDENTIAL"
                    ? normalizeInventoryCategory(nextSubtype, "RESIDENTIAL")
                    : nextSubtype
                      ? titleCaseFromToken(nextSubtype)
                      : prev.category,
                furnishingStatus:
                  getInventorySubtypeConfig(prev.inventoryType, nextSubtype)?.showFurnishing === false
                    ? ""
                    : prev.furnishingStatus,
              }));
            }}
            className="mt-1 font-bold"
          >
            <option value="">Property Type</option>
            {inventorySubtypeOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </InventoryModalSelect>
        </div>

        {inventoryFurnishingOptions.length ? (
          <div>
            <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
              Furnishing
            </label>
            <InventoryModalSelect
              value={formData.furnishingStatus}
              onChange={(event) => setFormData((prev) => ({ ...prev, furnishingStatus: event.target.value }))}
              className="mt-1 font-bold"
            >
              <option value="">Select furnishing</option>
              {inventoryFurnishingOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </InventoryModalSelect>
          </div>
        ) : null}

        {inventorySubtype === "OFFICE" ? (
          <div>
            <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
              Office Number
            </label>
            <input
              type="text"
              value={formData.officeNumber}
              onChange={(e) => setFormData((prev) => ({ ...prev, officeNumber: e.target.value }))}
              placeholder="e.g. 302-A"
              className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
            />
          </div>
        ) : null}

        {hidesBuildingFields ? null : (
          <>
            <div>
              <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
                Building Name
              </label>
              <input
                type="text"
                placeholder="DLF One Horizon"
                value={formData.buildingName}
                onChange={(e) => setFormData((prev) => ({ ...prev, buildingName: e.target.value }))}
                className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
              />
            </div>
            <div>
              <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
                Total Floors
              </label>
              <input
                type="number"
                min="0"
                placeholder="20"
                value={formData.totalFloors}
                onChange={(e) => setFormData((prev) => ({ ...prev, totalFloors: e.target.value }))}
                className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
              />
            </div>
            <div>
              <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
                Floor Number
              </label>
              <input
                type="number"
                min="0"
                placeholder="7"
                value={formData.floorNumber}
                onChange={(e) => setFormData((prev) => ({ ...prev, floorNumber: e.target.value }))}
                className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
              />
            </div>
          </>
        )}

        <div>
          <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
            Length
          </label>
          <input
            type="number"
            min="0"
            placeholder="40"
            value={formData.length}
            onChange={(e) => updateInventoryDimensionField("length", e.target.value)}
            className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
          />
        </div>
        <div>
          <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
            Width
          </label>
          <input
            type="number"
            min="0"
            placeholder="70"
            value={formData.width}
            onChange={(e) => updateInventoryDimensionField("width", e.target.value)}
            className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
          />
        </div>
        {inventorySubtype === "PLOT" ? null : (
          <div>
            <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
              Height
            </label>
            <input
              type="number"
              min="0"
              placeholder="10"
              value={formData.height}
              onChange={(e) => updateInventoryDimensionField("height", e.target.value)}
              className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
            />
          </div>
        )}
        <div>
          <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
            {isPlotBasedPropertyType ? "Plot Area" : isLandOnlyPropertyType ? "Total Area" : "Carpet Area"}
          </label>
          <input
            type="number"
            min="0"
            placeholder={isPlotBasedPropertyType ? "10000" : "2800"}
            value={formData.totalArea}
            readOnly={plotAreaIsCalculated}
            onChange={(e) => setFormData((prev) => ({ ...prev, totalArea: e.target.value }))}
            className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1 ${plotAreaIsCalculated ? "cursor-not-allowed opacity-70" : ""}`}
          />
          {isPlotBasedPropertyType ? (
            <p className="mt-1 text-[11.5px] text-slate-500">
              {plotAreaIsCalculated ? "Length × Width" : "Fill Length and Width to calculate it"}
            </p>
          ) : null}
        </div>
        {isPlotBasedPropertyType ? (
          <div>
            <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
              Total Construction Area
            </label>
            <input
              type="number"
              min="0"
              placeholder="9000"
              value={formData.inventorySubtypeData?.constructionArea ?? ""}
              onChange={(e) => updateInventorySubtypeData("constructionArea", e.target.value)}
              className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
            />
            <p className="mt-1 text-[11.5px] text-slate-500">All floors together, e.g. 3,000 sq ft on G+2 = 9,000</p>
          </div>
        ) : null}
        {isLandOnlyPropertyType || isPlotBasedPropertyType ? null : (
          <>
            <div>
              <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
                Built-up Area
              </label>
              <input
                type="number"
                min="0"
                placeholder="2500"
                value={formData.builtUpArea}
                onChange={(e) => setFormData((prev) => ({ ...prev, builtUpArea: e.target.value }))}
                className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
              />
            </div>
            <div>
              <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
                Super Built-up Area
              </label>
              <input
                type="number"
                min="0"
                placeholder="2900"
                value={formData.superBuiltUpArea}
                onChange={(e) => setFormData((prev) => ({ ...prev, superBuiltUpArea: e.target.value }))}
                className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
              />
            </div>
          </>
        )}
        {/* Type-specific fields sit in Property Details; the form's own Carpet Area replaces theirs. */}
        {(inventorySubtypeConfig?.fields || [])
          .filter((field) => field.type !== "checkbox" && !["carpetArea", "warehouseArea", "plotLength", "plotWidth", "plotArea"].includes(field.key))
          .filter((field) => !isUnfurnishedLikeOffice || OFFICE_UNFURNISHED_VISIBLE_FIELD_KEYS.has(field.key))
          .map(renderInventorySubtypeField)}
      </div>

      {inventorySubtypeConfig ? (
        <>
          {inventorySubtypeConfig.editableAmenities ? (
            <InventoryAmenityEditor
              fields={(inventorySubtypeConfig.fields || []).filter((field) => field.type === "checkbox")}
              subtypeData={formData.inventorySubtypeData || {}}
              onChange={updateInventorySubtypeData}
              checkboxClass={INVENTORY_MODAL_CHECKBOX_CLASS}
              inputClass={INVENTORY_MODAL_INPUT_CLASS}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              {(inventorySubtypeConfig.fields || [])
                .filter((field) => field.type === "checkbox")
                .filter((field) => !isUnfurnishedLikeOffice || OFFICE_UNFURNISHED_VISIBLE_FIELD_KEYS.has(field.key))
                .map(renderInventorySubtypeField)}
            </div>
          )}
        </>
      ) : null}
    </div>
  );

  return (
    <div className="ui-page-shell inventory-route-page asset-vault-page custom-scrollbar relative flex flex-col bg-slate-50/50">
      <header className="inventory-page-header flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-tight text-slate-950">Inventory</h1>
          <p className="mt-0.5 text-[13.5px] text-slate-500">
            {totalInventoryCount} {totalInventoryCount === 1 ? "property" : "properties"} in your inventory
            {assetPagination?.hasNextPage ? ` · loading ${assets.length} of ${totalInventoryCount}...` : ""}
          </p>
        </div>
        {role !== "CHANNEL_PARTNER" ? (
          <nav aria-label="Contact databases" className="flex flex-wrap gap-2">
            <Link to="/inventory/owners" className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-[13.5px] font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700">Owner Database</Link>
            <Link to="/inventory/brokers" className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-[13.5px] font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700">Broker Database</Link>
          </nav>
        ) : null}
      </header>

      {canChooseInventoryRoleType ? (
        <InventoryCategoryTabs value={inventoryTypeFilter} onChange={handleCategoryChange} counts={categoryCounts} />
      ) : null}

      <InventoryToolbar
        modeType={modeType}
        onModeChange={setModeType}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        statusCounts={statusCounts}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        canManage={canOpenCreateModal}
        onOpenAddModal={openAddModal}
      />

      {projectOptions.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="inventory-project-filter" className="text-[12px] font-semibold text-slate-500">Project</label>
          <select
            id="inventory-project-filter"
            value={projectFilter}
            onChange={(e) => {
              const value = e.target.value;
              setProjectFilter(value);
              setSearchParams((prev) => { const next = new URLSearchParams(prev); if (value) next.set("projectId", value); else next.delete("projectId"); return next; }, { replace: true });
            }}
            className="h-9 min-w-[200px] rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700"
          >
            <option value="">All projects</option>
            {projectOptions.map((p) => <option key={p._id} value={p._id}>{p.projectName}</option>)}
          </select>
          {projectFilter ? (
            <Link to={`/projects/${projectFilter}`} className="text-[12.5px] font-semibold text-blue-700 hover:underline">Open project</Link>
          ) : null}
        </div>
      ) : null}

      <AssetVaultFilters
        inventoryTypeFilter={inventoryTypeFilter}
        furnishingFilter={furnishingFilter}
        onFurnishingFilterChange={setFurnishingFilter}
        bhkFilter={bhkFilter}
        onBhkFilterChange={setBhkFilter}
        cabinsFilter={cabinsFilter}
        onCabinsFilterChange={setCabinsFilter}
        seatsFilter={seatsFilter}
        onSeatsFilterChange={setSeatsFilter}
        budgetRangeFilter={budgetRangeFilter}
        onBudgetRangeFilterChange={setBudgetRangeFilter}
        floorFilter={floorFilter}
        onFloorFilterChange={setFloorFilter}
        parkingFilter={parkingFilter}
        onParkingFilterChange={setParkingFilter}
        pantryFilter={pantryFilter}
        onPantryFilterChange={setPantryFilter}
        amenitiesFilter={amenitiesFilter}
        onAmenitiesFilterChange={setAmenitiesFilter}
        hasActiveFilters={hasActiveInventoryFilters}
        onClearFilters={clearInventoryFilters}
      />

      <ToastNotice message={error} type="error" onDismiss={() => setError("")} />
      <ToastNotice message={success} type="success" onDismiss={() => setSuccess("")} />

      <PendingInventoryRequestsPanel
        canManage={canReviewInventoryRequests}
        canApproveDelete={role === "ADMIN"}
        pendingRequests={pendingRequests}
        reviewingRequestId={reviewingRequestId}
        requestFieldLabels={REQUEST_FIELD_LABELS}
        getInventoryUnitLabel={getInventoryUnitLabel}
        formatRequestValue={formatRequestValue}
        formatCurrency={formatCurrency}
        onApprove={handleApproveRequest}
        onReject={handleRejectRequest}
        onViewInventory={(inventoryId) => navigate(`/inventory/${inventoryId}`)}
      />

      <div className="inventory-results-bar flex items-center justify-between gap-3">
        <p className="text-[16px] font-semibold text-slate-900">
          {sortedAssets.length === assets.length && !assetPagination?.hasNextPage
            ? `${sortedAssets.length} ${sortedAssets.length === 1 ? "property" : "properties"}`
            : `${sortedAssets.length} matching ${sortedAssets.length === 1 ? "property" : "properties"}`}
        </p>
        <label className="flex items-center gap-2 text-[13px] text-slate-500">
          <span className="hidden sm:inline">Sort by</span>
          <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 font-semibold text-slate-700 outline-none focus:border-blue-500">
            <option value="latest">Latest Added</option>
            <option value="price-high">Price: High to Low</option>
            <option value="price-low">Price: Low to High</option>
          </select>
        </label>
      </div>

      <PropertyWorkspace
        loading={loading}
        assets={sortedAssets}
        viewMode={viewMode}
        emptyAction={
          canOpenCreateModal
            ? {
              label: "Add Asset",
              onClick: openAddModal,
            }
            : undefined
        }
        actionProps={{
          canManage,
          canDeleteDirect,
          canRequestDelete,
          pendingDeleteAssetIds,
          canOpenEditModal,
          canRequestStatusChange,
          deletingId,
          updatingStatusId,
          requestingStatusId,
          statusOptions: STATUS_UPDATE_OPTIONS,
          getAssetTitle,
          formatPrice,
          formatCurrency,
          formatSoldLeadLabel,
          formatSoldPaymentModeLabel,
          formatSoldPaymentTypeLabel,
          onView: handleOpenDetails,
          onEdit: handleOpenEditModal,
          onDelete: handleDeleteAsset,
          onShare: handleShareAsset,
          onStatusChange: handleStatusChange,
          onStatusChangeRequest: handleStatusChangeRequest,
        }}
      />

      {assetPagination?.hasNextPage && (Number(assetPagination.page || 1) >= 60 || autoLoadStoppedRef.current) ? (
        <div className="flex justify-center px-4 pb-6">
          <button
            type="button"
            onClick={() =>
              fetchAssets({
                page: Number(assetPagination.page || 1) + 1,
                append: true,
              })
            }
            disabled={loadingMoreAssets}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold uppercase tracking-widest text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loadingMoreAssets ? "Loading..." : "Load more properties"}
          </button>
        </div>
      ) : null}

      <AnimatePresence>
        {((isAddModalOpen && canOpenCreateModal) || (isEditModalOpen && canOpenEditModal)) && (
          <FormWizard
            icon={Building2}
            title={isEditModalOpen ? (canManage ? "Edit Property" : "Request Property Edit") : "Add Property"}
            steps={INVENTORY_FORM_STEPS.map((step) => ({ key: step.id, label: step.label, hint: step.hint }))}
            step={formStepIndex}
            dir={formStepDir}
            persistent
            stepState={(index) => (formErrorStep === INVENTORY_FORM_STEPS[index].id ? "bad" : index < formStepIndex ? "done" : "todo")}
            canOpenStep={() => true}
            onStep={(index) => goToFormStep(INVENTORY_FORM_STEPS[index].id)}
            onClose={closeFormModal}
            onBack={() => goToFormStep(INVENTORY_FORM_STEPS[Math.max(0, formStepIndex - 1)].id)}
            onNext={formStepIndex < INVENTORY_FORM_STEPS.length - 1
              ? () => goToFormStep(INVENTORY_FORM_STEPS[formStepIndex + 1].id)
              : (isEditModalOpen ? handleUpdateAsset : handleSaveAsset)}
            onSkip={isEditModalOpen && !formBusy && formStepIndex < INVENTORY_FORM_STEPS.length - 1 ? handleUpdateAsset : undefined}
            skipLabel={canManage ? "Save now" : "Send request now"}
            primaryLabel={formStepIndex < INVENTORY_FORM_STEPS.length - 1
              ? `Next: ${INVENTORY_FORM_STEPS[formStepIndex + 1].label}`
              : formBusy
                ? (resolvingLocation ? "Resolving..." : isEditModalOpen ? "Updating..." : "Saving...")
                : isEditModalOpen
                  ? (canManage ? "Update Property" : "Submit Edit Request")
                  : "Save Property"}
            primaryIcon={formStepIndex < INVENTORY_FORM_STEPS.length - 1 ? "next" : "save"}
            busy={formStepIndex === INVENTORY_FORM_STEPS.length - 1 && formBusy}
            width={900}
          >
              <ToastNotice message={formError} type="error" persistent={formErrorPersistent} onDismiss={() => setFormError("")} />
              {databaseLink && isAddModalOpen ? (
                <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[12.5px] text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                  {databaseLink.buildingName ? <>Building: <b>{databaseLink.buildingName}</b>. </> : null}
                  {databaseLink.sourceName ? <>Source: <b>{databaseLink.sourceName}</b> (saved on the unit as who told us about it).</> : null}
                </div>
              ) : null}

              <div className="inventory-form-uppercase flex flex-col gap-[18px]">
                <div className={inventoryFormStepClass("basics")}>
                <div className={INVENTORY_MODAL_SECTION_CLASS}>
                  <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Inventory Details</div>
                  <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Inventory Type
                      </label>
                      <select
                        value={formData.inventoryType}
                        onChange={(e) => {
                          const nextInventoryType = e.target.value;
                          setFormData((prev) => ({
                            ...prev,
                            inventoryType: nextInventoryType,
                            category: nextInventoryType === "COMMERCIAL" ? "Office" : "Flat",
                            inventorySubtypeData: {},
                            officeType: nextInventoryType === "COMMERCIAL" ? prev.officeType : "",
                            residentialPropertyType:
                              nextInventoryType === "RESIDENTIAL"
                                ? normalizeInventoryResidentialPropertyType(prev.residentialPropertyType)
                                : "",
                          }));
                        }}
                        disabled={!canChooseInventoryRoleType}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      >
                        {canChooseInventoryRoleType || userRoleType === "COMMERCIAL" ? (
                          <option value="COMMERCIAL">Commercial</option>
                        ) : null}
                        {canChooseInventoryRoleType || userRoleType === "RESIDENTIAL" ? (
                          <option value="RESIDENTIAL">Residential</option>
                        ) : null}
                      </select>
                    </div>
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Rent or Sale
                      </label>
                      <select
                        value={formData.type}
                        onChange={(e) => {
                          const nextType = e.target.value;
                          setFormData((prev) => ({
                            ...prev,
                            type: nextType,
                            price: nextType === "Rent" ? "" : prev.price,
                            rent: nextType === "Sale" ? "" : prev.rent,
                            deposit: isInventoryRentRequired(nextType) ? prev.deposit : "",
                          }));
                        }}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      >
                        <option value="Sale">For Sale</option>
                        {getInventorySubtypeValue(formData) !== "PLOT" || formData.type === "Rent" ? <option value="Rent">For Rent</option> : null}
                        {getInventorySubtypeValue(formData) !== "PLOT" || formData.type === "Both" ? <option value="Both">For Sale &amp; Rent</option> : null}
                      </select>
                    </div>
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Property ID
                      </label>
                      <input
                        type="text"
                        readOnly
                        disabled
                        placeholder="Auto-generated on save"
                        value={formData.propertyId}
                        title="Property ID is auto-generated and cannot be edited"
                        className="w-full p-3 bg-slate-100 border border-slate-200 rounded-xl text-sm font-bold text-slate-500 cursor-not-allowed mt-1"
                      />
                    </div>
                  </div>

                  <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
                    Project
                  </label>
                  <input
                    type="search"
                    value={projectQuery}
                    onChange={(e) => setProjectQuery(e.target.value)}
                    placeholder="Search projects by name or ID"
                    aria-label="Search projects"
                    className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                  />
                  <select
                    value={formData.projectLinkId || ""}
                    onChange={(e) => {
                      const next = projectOptions.find((p) => String(p._id) === e.target.value) || null;
                      const sameProject = next && String(next._id) === String(formData.projectLinkId);
                      applyProjectToForm(next, { adding: !editingAssetId });
                      // PLCs belong to a project; a different project starts with none ticked.
                      if (!sameProject) setFormData((prev) => ({ ...prev, appliedPlcs: [] }));
                    }}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 mt-1 mb-3"
                  >
                    <option value="">Not part of a project</option>
                    {projectOptions
                      .filter((p) => String(p._id) === String(formData.projectLinkId)
                        || (String(p.projectCategory || "").toUpperCase() === String(formData.inventoryType || "").toUpperCase()
                          && (!projectQuery.trim() || `${p.projectName} ${p.projectId} ${p.location || ""}`.toLowerCase().includes(projectQuery.trim().toLowerCase()))))
                      .map((p) => <option key={p._id} value={p._id}>{p.projectName} ({p.projectId})</option>)}
                  </select>
                  {(() => {
                    const project = projectOptions.find((p) => String(p._id) === String(formData.projectLinkId));
                    const plcs = project?.plcOptions || [];
                    if (!plcs.length) return null;
                    const picked = new Set((formData.appliedPlcs || []).map((n) => n.toLowerCase()));
                    const toggle = (name) => setFormData((prev) => {
                      const list = prev.appliedPlcs || [];
                      return { ...prev, appliedPlcs: list.some((n) => n.toLowerCase() === name.toLowerCase()) ? list.filter((n) => n.toLowerCase() !== name.toLowerCase()) : [...list, name] };
                    });
                    return (
                      <div className="mb-3 rounded-xl border border-slate-200 bg-white p-3">
                        <div className="mb-1.5 text-[12px] font-semibold text-slate-600">PLCs that apply to this unit (tick all that apply)</div>
                        <div className="flex flex-wrap gap-x-4 gap-y-2">
                          {plcs.map((plc) => (
                            <label key={plc.name} className="flex items-center gap-1.5 text-[13px] text-slate-800">
                              <input type="checkbox" checked={picked.has(plc.name.toLowerCase())} onChange={() => toggle(plc.name)} />
                              {plc.name}
                              <span className="text-slate-500">({plc.value === null || plc.value === undefined || plc.value === "" ? "—" : plc.basis === "PERCENT" ? `${plc.value}%` : plc.basis === "PER_SQFT" ? `₹${plc.value}/sq ft` : `₹${Number(plc.value).toLocaleString("en-IN")}`})</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <label className={INVENTORY_MODAL_FIELD_TITLE_CLASS}>
                    Property / Project Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Sunset Villa 402"
                    value={formData.title}
                    onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                  />
                </div>
                <div className={`${INVENTORY_MODAL_SECTION_CLASS} grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4`}>
                  <div className="sm:col-span-2">
                    <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Availability</div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Status
                    </label>
                    <select
                      value={formData.status}
                      onChange={(e) => setFormData((prev) => ({ ...prev, status: e.target.value }))}
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                    >
                      {STATUS_OPTIONS.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isReservedStatusValue(formData.status) ? (
                    <div className="sm:col-span-2">
                      <label className="text-[10px] font-bold text-amber-700 uppercase tracking-widest">
                        Blocked For Lead *
                      </label>
                      <select
                        value={formData.reservationLeadId}
                        onChange={(e) => setFormData((prev) => ({ ...prev, reservationLeadId: e.target.value }))}
                        className="mt-1 mb-3 w-full p-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-amber-500"
                      >
                        <option value="">
                          {loadingLeadOptions ? "Loading leads..." : "Select lead"}
                        </option>
                        {leadOptions.map((lead) => (
                          <option key={lead._id} value={lead._id}>
                            {getLeadOptionLabel(lead)}
                          </option>
                        ))}
                      </select>
                      <label className="text-[10px] font-bold text-amber-700 uppercase tracking-widest">
                        Block Reason *
                      </label>
                      <textarea
                        value={formData.reservationReason}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            reservationReason: e.target.value,
                          }))
                        }
                        placeholder="Mention why this property is being blocked"
                        rows={3}
                        className="mt-1 w-full p-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-amber-500 resize-none"
                      />
                    </div>
                  ) : null}

                  {isSoldStatusValue(formData.status) ? (
                    <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 sm:col-span-2">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">
                        Sold Details (Mandatory)
                      </p>

                      <div>
                        <label className="text-[13px] font-medium text-[var(--g-mut)]">
                          Sold To Lead *
                        </label>
                        <select
                          value={formData.saleLeadId}
                          onChange={(e) => setFormData((prev) => ({ ...prev, saleLeadId: e.target.value }))}
                          className="mt-1 w-full p-3 bg-white border border-emerald-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500"
                        >
                          <option value="">
                            {loadingLeadOptions ? "Loading leads..." : "Select lead"}
                          </option>
                          {leadOptions.map((lead) => (
                            <option key={lead._id} value={lead._id}>
                              {getLeadOptionLabel(lead)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Payment Mode *
                          </label>
                          <select
                            value={formData.salePaymentMode}
                            onChange={(e) => setFormData((prev) => ({ ...prev, salePaymentMode: e.target.value }))}
                            className="mt-1 w-full p-3 bg-white border border-emerald-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500"
                          >
                            <option value="">Select mode</option>
                            {SOLD_PAYMENT_MODE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Payment Type *
                          </label>
                          <select
                            value={formData.salePaymentType}
                            onChange={(e) => setFormData((prev) => ({ ...prev, salePaymentType: e.target.value }))}
                            className="mt-1 w-full p-3 bg-white border border-emerald-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500"
                          >
                            <option value="">Select type</option>
                            {SOLD_PAYMENT_TYPE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Total Amount *
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.saleTotalAmount}
                            onChange={(e) => setFormData((prev) => ({ ...prev, saleTotalAmount: e.target.value }))}
                            placeholder="Enter sold amount"
                            className="mt-1 w-full p-3 bg-white border border-emerald-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        {formData.salePaymentType === "PARTIAL" ? (
                          <div>
                            <label className="text-[13px] font-medium text-[var(--g-mut)]">
                              Remaining Amount *
                            </label>
                            <input
                              type="number"
                              min="0"
                              value={formData.saleRemainingAmount}
                              onChange={(e) => setFormData((prev) => ({ ...prev, saleRemainingAmount: e.target.value }))}
                              placeholder="Enter remaining"
                              className="mt-1 w-full p-3 bg-white border border-emerald-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="text-[13px] font-medium text-[var(--g-mut)]">
                              Remaining Amount
                            </label>
                            <input
                              type="text"
                              readOnly
                              value="0"
                              className="mt-1 w-full p-3 bg-slate-100 border border-slate-200 rounded-xl text-sm text-slate-500"
                            />
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="text-[13px] font-medium text-[var(--g-mut)]">
                          Payment Reference {isNonCashPaymentMode(formData.salePaymentMode) ? "*" : ""}
                        </label>
                        <input
                          type="text"
                          value={formData.salePaymentReference}
                          onChange={(e) =>
                            setFormData((prev) => ({ ...prev, salePaymentReference: e.target.value }))
                          }
                          placeholder={
                            isNonCashPaymentMode(formData.salePaymentMode)
                              ? "Enter UTR / transaction / cheque number"
                              : "Not required for cash payment"
                          }
                          className="mt-1 w-full p-3 bg-white border border-emerald-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="text-[13px] font-medium text-[var(--g-mut)]">
                          Sale Note
                        </label>
                        <textarea
                          rows={3}
                          value={formData.saleNote}
                          onChange={(e) => setFormData((prev) => ({ ...prev, saleNote: e.target.value }))}
                          placeholder="Add important context (payment proof, remarks, commitments, etc.)"
                          className="mt-1 w-full p-3 bg-white border border-emerald-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 resize-none"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
                </div>
                <div className={inventoryFormStepClass("details")}>
                {inventoryRequirementSection}
                </div>
                <div className={inventoryFormStepClass("location")}>
                <div className={`${INVENTORY_MODAL_SECTION_CLASS} grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4`}>
                  <div className="sm:col-span-2">
                    <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Location</div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Location
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Sector 42"
                        value={formData.location}
                        onChange={(e) => {
                          const nextLocation = e.target.value;
                          setFormData((prev) => ({ ...prev, location: nextLocation }));
                          setShowLocationSuggestions(Boolean(nextLocation.trim()));
                        }}
                        onFocus={() => {
                          setShowLocationSuggestions(Boolean(String(formData.location || "").trim()));
                        }}
                        onBlur={() => {
                          setTimeout(() => setShowLocationSuggestions(false), 120);
                        }}
                        onKeyDown={handleLocationInputKeyDown}
                        className="mt-1 w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500"
                      />

                      {showLocationSuggestions && (
                        <div className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 bg-white shadow-lg max-h-52 overflow-y-auto custom-scrollbar">
                          {loadingLocationSuggestions ? (
                            <div className="px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                              <Loader size={12} className="animate-spin" />
                              Searching Google locations...
                            </div>
                          ) : locationSuggestions.length > 0 ? (
                            locationSuggestions.map((suggestion) => (
                              <button
                                key={suggestion.id}
                                type="button"
                                onMouseDown={(event) => {
                                  event.preventDefault();
                                  void applyLocationSuggestion(suggestion);
                                }}
                                className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-emerald-50 border-b last:border-b-0 border-slate-100"
                              >
                                {suggestion.label}
                              </button>
                            ))
                          ) : !useGooglePlaces ? (
                            <p className="px-3 py-2 text-xs text-slate-500">Configure Google Maps to search addresses.</p>
                          ) : String(formData.location || "").trim().length >= 3 ? (
                            <p className="px-3 py-2 text-xs text-slate-500">No Google locations found</p>
                          ) : (
                            <p className="px-3 py-2 text-xs text-slate-500">
                              Type at least 3 characters
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => resolveCoordinatesFromLocation(formData.location)}
                      disabled={!useGooglePlaces || resolvingLocation || !formData.location.trim()}
                      className="mt-2 h-[42px] min-w-[124px] rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-bold uppercase tracking-widest text-slate-600 disabled:cursor-not-allowed disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      {resolvingLocation ? (
                        <span className="inline-flex items-center gap-1">
                          <Loader size={12} className="animate-spin" />
                          ...
                        </span>
                      ) : (
                        <>
                          <MapPin size={12} />
                          Get Lat/Lng
                        </>
                      )}
                    </button>
                    <p className="mt-1 text-[10px] text-slate-400">
                      {useGooglePlaces
                        ? "Search a Google location or click the map to set its coordinates."
                        : "Configure Google Maps to search addresses, or enter coordinates manually."}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2 sm:gap-4">
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Latitude (Optional)
                      </label>
                      <input
                        type="number"
                        step="any"
                        placeholder="28.4595"
                        value={formData.locationLat}
                        onChange={(e) => setFormData((prev) => ({ ...prev, locationLat: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Longitude (Optional)
                      </label>
                      <input
                        type="number"
                        step="any"
                        placeholder="77.0266"
                        value={formData.locationLng}
                        onChange={(e) => setFormData((prev) => ({ ...prev, locationLng: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <GoogleMapPicker
                      latitude={formData.locationLat}
                      longitude={formData.locationLng}
                      onChange={({ lat, lng }) => {
                        setFormData((prev) => ({
                          ...prev,
                          locationLat: String(lat),
                          locationLng: String(lng),
                        }));
                      }}
                      heightClass="h-52 sm:h-60"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3 sm:gap-4">
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        City
                      </label>
                      <input
                        type="text"
                        placeholder="Gurugram"
                        value={formData.city}
                        onChange={(e) => setFormData((prev) => ({ ...prev, city: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Locality
                      </label>
                      <input
                        type="text"
                        placeholder="Golf Course Road"
                        value={formData.area}
                        onChange={(e) => setFormData((prev) => ({ ...prev, area: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Pincode
                      </label>
                      <input
                        type="text"
                        placeholder="122002"
                        value={formData.pincode}
                        onChange={(e) => setFormData((prev) => ({ ...prev, pincode: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                    </div>
                  </div>

                  <div className="hidden">
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Category
                    </label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                    >
                      {formData.inventoryType === "COMMERCIAL" ? (
                        <>
                          <option value="Office">Office</option>
                          <option value="Coworking">Coworking</option>
                          <option value="Managed Office">Managed Office</option>
                          <option value="Shop">Shop</option>
                          <option value="Showroom">Showroom</option>
                          <option value="Cafe">Cafe</option>
                          <option value="Rooftop">Rooftop</option>
                          <option value="Warehouse">Warehouse</option>
                          <option value="Industrial">Industrial</option>
                          <option value="Other">Other</option>
                        </>
                      ) : (
                        <>
                          <option value="Flat">Flat</option>
                          <option value="House">House</option>
                          <option value="Plot">Plot</option>
                          <option value="PG / Hostel">PG / Hostel</option>
                          <option value="Other">Other</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div className="hidden">
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Furnishing Status
                    </label>
                    <select
                      value={formData.furnishingStatus}
                      onChange={(e) => setFormData((prev) => ({ ...prev, furnishingStatus: e.target.value }))}
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                    >
                      <option value="">Select furnishing</option>
                      <option value="UNFURNISHED">Unfurnished</option>
                      <option value="SEMI_FURNISHED">Semi Furnished</option>
                      <option value="FULLY_FURNISHED">Fully Furnished</option>
                      <option value="BARE_SHELL">Bare Shell</option>
                      <option value="WARM_SHELL">Warm Shell</option>
                      <option value="MANAGED_OFFICE">Managed Office</option>
                      <option value="COWORKING">Coworking</option>
                    </select>
                  </div>


                  {SHOW_LEGACY_INVENTORY_DETAIL_FIELDS && formData.inventoryType === "COMMERCIAL" ? (
                    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3 sm:col-span-2 sm:p-4">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                        Commercial Office Details
                      </p>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Commercial Property Type
                          </label>
                          <select
                            value={formData.officeType}
                            onChange={(e) => {
                              const nextOfficeType = e.target.value;
                              setFormData((prev) => ({
                                ...prev,
                                officeType: nextOfficeType,
                                inventorySubtypeData: {},
                                category: nextOfficeType
                                  ? nextOfficeType
                                      .toLowerCase()
                                      .split("_")
                                      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                                      .join(" ")
                                  : prev.category,
                              }));
                            }}
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          >
                            <option value="">Select property type</option>
                            <option value="OFFICE">Office</option>
                            {formData.officeType === "COWORKING" ? <option value="COWORKING">Coworking</option> : null}
                            {formData.officeType === "MANAGED_OFFICE" ? <option value="MANAGED_OFFICE">Managed Office</option> : null}
                            <option value="SHOP">Shop</option>
                            <option value="SHOWROOM">Showroom</option>
                            <option value="CAFE">Cafe</option>
                            {formData.officeType === "ROOFTOP" ? <option value="ROOFTOP">Rooftop</option> : null}
                            <option value="WAREHOUSE">Warehouse</option>
                            <option value="INDUSTRIAL">Industrial</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>

                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Washroom Type
                          </label>
                          <select
                            value={formData.commercialWashroomType}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialWashroomType: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          >
                            <option value="">Select washroom type</option>
                            <option value="ATTACHED">Attached</option>
                            <option value="COMMON">Common</option>
                            <option value="BOTH">Both</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Cabins
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.commercialTotalCabins}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialTotalCabins: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Cabin Seats
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.commercialCabinSeats}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialCabinSeats: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Workstations
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.commercialWorkstations}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialWorkstations: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Seats
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.commercialSeats}
                            onChange={(e) => setFormData((prev) => ({ ...prev, commercialSeats: e.target.value }))}
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Conference Rooms
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.commercialConferenceRooms}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialConferenceRooms: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Conference Seats
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.commercialConferenceSeats}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialConferenceSeats: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Building Total Floors
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.commercialBuildingTotalFloors}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialBuildingTotalFloors: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Reserved Parking Type
                          </label>
                          <select
                            value={formData.commercialParkingType}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialParkingType: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          >
                            <option value="">Select reserved parking</option>
                            <option value="COVERED">Covered</option>
                            <option value="OPEN">Open</option>
                            <option value="BOTH">Both</option>
                            <option value="NONE">None</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Reserved Parking Slots
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.commercialParkingSlots}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialParkingSlots: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Security
                          </label>
                          <select
                            value={formData.commercialSecurityType}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, commercialSecurityType: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          >
                            <option value="">Select security</option>
                            <option value="SECURITY_24X7">24x7 Security</option>
                            <option value="CCTV">CCTV</option>
                            <option value="BOTH">Both</option>
                            <option value="NONE">None</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
                        {[
                          ["commercialReceptionArea", "Reception Area"],
                          ["commercialWaitingArea", "Waiting Area"],
                          ["commercialPantry", "Pantry"],
                          ["commercialCafeteria", "Cafeteria"],
                          ["commercialServerRoom", "Server / IT Room"],
                          ["commercialStorageRoom", "Storage Room"],
                          ["commercialBreakoutArea", "Breakout Area"],
                          ["commercialLiftAvailable", "Lift Available"],
                          ["commercialPowerBackup", "Power Backup"],
                          ["commercialCentralAC", "Central AC"],
                          ["commercialFireSafety", "Fire Safety"],
                          ["commercialReadyToMove", "Ready to Move"],
                          ["commercialUnderConstruction", "Under Construction"],
                        ].map(([field, label]) => (
                          <label
                            key={field}
                            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(formData[field])}
                              onChange={(e) =>
                                setFormData((prev) => ({ ...prev, [field]: e.target.checked }))
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            {label}
                          </label>
                        ))}
                      </div>

                      <div>
                        <label className="text-[13px] font-medium text-[var(--g-mut)]">
                          Available From
                        </label>
                        <input
                          type="date"
                          value={formData.commercialAvailableFrom}
                          onChange={(e) =>
                            setFormData((prev) => ({ ...prev, commercialAvailableFrom: e.target.value }))
                          }
                          className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                        />
                      </div>
                    </div>
                  ) : null}

                  {SHOW_LEGACY_INVENTORY_DETAIL_FIELDS && formData.inventoryType === "RESIDENTIAL" ? (
                    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3 sm:col-span-2 sm:p-4">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                        Residential Details
                      </p>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Property Type
                          </label>
                          <select
                            value={formData.residentialPropertyType}
                            onChange={(e) =>
                              setFormData((prev) => {
                                const nextPropertyType = normalizeInventoryResidentialPropertyType(e.target.value);
                                const nextCategory =
                                  nextPropertyType === "PG_HOSTEL"
                                    ? "PG / Hostel"
                                    : nextPropertyType
                                        .toLowerCase()
                                        .split("_")
                                        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                                        .join(" ");
                                return {
                                  ...prev,
                                  residentialPropertyType: nextPropertyType,
                                  inventorySubtypeData: {},
                                  category: nextPropertyType ? nextCategory : prev.category,
                                };
                              })
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          >
                            <option value="">Select property type</option>
                            <option value="FLAT">Flat</option>
                            <option value="HOUSE">House</option>
                            <option value="PLOT">Plot</option>
                            <option value="PG_HOSTEL">PG / Hostel</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            BHK Type
                          </label>
                          <select
                            value={formData.residentialBhkType}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, residentialBhkType: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          >
                            <option value="">Select BHK</option>
                            <option value="1BHK">1 BHK</option>
                            <option value="2BHK">2 BHK</option>
                            <option value="3BHK">3 BHK</option>
                            <option value="4BHK">4 BHK</option>
                            <option value="5BHK">5 BHK</option>
                            <option value="STUDIO">Studio</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Reserved Parking Slots
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.residentialParking}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, residentialParking: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Bedrooms
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.residentialBedrooms}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, residentialBedrooms: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Bathrooms
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.residentialBathrooms}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, residentialBathrooms: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Balcony
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={formData.residentialBalcony}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, residentialBalcony: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="text-[13px] font-medium text-[var(--g-mut)]">
                            Water Supply
                          </label>
                          <select
                            value={formData.residentialWaterSupply}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, residentialWaterSupply: e.target.value }))
                            }
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                          >
                            <option value="">Select water source</option>
                            <option value="MUNICIPAL">Municipal</option>
                            <option value="BOREWELL">Borewell</option>
                            <option value="TANKER">Tanker</option>
                            <option value="BOTH">Both</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
                        {[
                          ["residentialStudyRoom", "Study Room"],
                          ["residentialServantRoom", "Servant Room"],
                          ["residentialModularKitchen", "Modular Kitchen"],
                          ["residentialLift", "Lift"],
                          ["residentialSecurity", "Security"],
                          ["residentialPowerBackup", "Power Backup"],
                          ["residentialGym", "Gym"],
                          ["residentialSwimmingPool", "Swimming Pool"],
                          ["residentialClubhouse", "Clubhouse"],
                          ["residentialElectricityBackup", "Electricity Backup"],
                          ["residentialGasPipeline", "Gas Pipeline"],
                        ].map(([field, label]) => (
                          <label
                            key={field}
                            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(formData[field])}
                              onChange={(e) =>
                                setFormData((prev) => ({ ...prev, [field]: e.target.checked }))
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            {label}
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : null}


                </div>
                </div>
                <div className={inventoryFormStepClass("pricing")}>
                <div className={`${INVENTORY_MODAL_SECTION_CLASS} grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4`}>
                  <div className="sm:col-span-2">
                    <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Price</div>
                  </div>
                  {canQuotePricePerArea(formData) ? (
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Price Basis
                      </label>
                      <select
                        value={formData.priceBasis === "PER_AREA" ? "PER_AREA" : "TOTAL"}
                        onChange={(e) => setFormData((prev) => ({ ...prev, priceBasis: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      >
                        <option value="TOTAL">Total amount</option>
                        <option value="PER_AREA">Price per {getAreaUnitShortLabel(formData.areaUnit)}</option>
                      </select>
                    </div>
                  ) : null}

                  {isPricedPerArea(formData) ? (
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Rate (Rs per {getAreaUnitShortLabel(formData.areaUnit)})
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="9500"
                        value={formData.pricePerArea}
                        onChange={(e) => setFormData((prev) => ({ ...prev, pricePerArea: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                      {(() => {
                        const pricingArea = getPricingArea(formData);
                        const total = getEffectiveSalePrice(formData);
                        const unit = getAreaUnitShortLabel(formData.areaUnit);
                        if (!pricingArea) {
                          return <p className="mt-1 text-[11.5px] text-amber-600">Enter an area in the Area step to work out the total.</p>;
                        }
                        const areaText = `${pricingArea.area.toLocaleString("en-IN")} ${unit} ${pricingArea.label} area`;
                        return (
                          <p className="mt-1 text-[11.5px] text-slate-500">
                            {total ? `Total: Rs ${Number(total).toLocaleString("en-IN")} for ${areaText}` : `Applies to ${areaText}`}
                          </p>
                        );
                      })()}
                    </div>
                  ) : isInventoryPriceRequired(formData.type) ? (
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Price (Rs)
                      </label>
                      <input
                        type="number"
                        placeholder="12500000"
                        value={formData.price}
                        onChange={(e) => setFormData((prev) => ({ ...prev, price: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                      <AmountHint value={formData.price} />
                    </div>
                  ) : null}

                  {isInventoryRentRequired(formData.type) ? (
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Rent (Rs)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="85000"
                        value={formData.rent}
                        onChange={(e) => setFormData((prev) => ({ ...prev, rent: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                      <AmountHint value={formData.rent} suffix=" / month" />
                    </div>
                  ) : null}

                  {isInventoryRentRequired(formData.type) ? (
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Security Deposit (Rs)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="250000"
                        value={formData.deposit}
                        onChange={(e) => setFormData((prev) => ({ ...prev, deposit: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                      <AmountHint value={formData.deposit} />
                    </div>
                  ) : null}

                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Maintenance (Rs per sq ft / month)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="12"
                      value={formData.maintenanceCharges}
                      onChange={(e) => setFormData((prev) => ({ ...prev, maintenanceCharges: e.target.value }))}
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                    />
                    {(() => {
                      const estimate = getMaintenanceEstimate(formData);
                      return estimate ? (
                        <p className="mt-1 text-[11.5px] text-slate-500">
                          About Rs {estimate.total.toLocaleString("en-IN")} / month for {estimate.areaSqFt.toLocaleString("en-IN")} sq ft {estimate.label} area
                        </p>
                      ) : null;
                    })()}
                  </div>

                  {/* Deposit months, agreement and lock-in only apply to rentals. */}
                  {isInventoryRentRequired(formData.type) ? (
                    <>
                      <div>
                        <label className="text-[13px] font-medium text-[var(--g-mut)]">
                          Security Deposit (Months)
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="2"
                          value={formData.depositMonths}
                          onChange={(e) => setFormData((prev) => ({ ...prev, depositMonths: e.target.value }))}
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                        />
                      </div>

                      <div>
                        <label className="text-[13px] font-medium text-[var(--g-mut)]">
                          Agreement (Years)
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="3"
                          value={formData.agreementYears}
                          onChange={(e) => setFormData((prev) => ({ ...prev, agreementYears: e.target.value }))}
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                        />
                      </div>

                      <div>
                        <label className="text-[13px] font-medium text-[var(--g-mut)]">
                          Lock-in (Years)
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="1"
                          value={formData.lockInYears}
                          onChange={(e) => setFormData((prev) => ({ ...prev, lockInYears: e.target.value }))}
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                        />
                      </div>
                    </>
                  ) : null}

                  {/* A property for sale may already have a tenant paying rent (pre-leased). */}
                  {isInventoryPriceRequired(formData.type) ? (
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Current Rental Income (Rs / month)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="Leave empty if not rented"
                        value={formData.currentRentalIncome}
                        onChange={(e) => setFormData((prev) => ({ ...prev, currentRentalIncome: e.target.value }))}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                      />
                      <AmountHint value={formData.currentRentalIncome} suffix=" / month" />
                      <p className="mt-1 text-[11.5px] text-slate-500">Rent a tenant is already paying for this property.</p>
                    </div>
                  ) : null}
                </div>
                <div className={`${INVENTORY_MODAL_SECTION_CLASS} grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4`}>
                  <div className="sm:col-span-2">
                    <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Deal Details</div>
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Property Date
                    </label>
                    <input
                      type="date"
                      value={formData.propertyDate}
                      onChange={(e) => setFormData((prev) => ({ ...prev, propertyDate: e.target.value }))}
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                </div>
                </div>
                <div className={inventoryFormStepClass("owner")}>
                <InventoryContactLinker formData={formData} setFormData={setFormData} inputClass={INVENTORY_MODAL_INPUT_CLASS} sectionClass={INVENTORY_MODAL_SECTION_CLASS} headingClass={INVENTORY_MODAL_SECTION_HEADING_CLASS} />
                <div className={`${INVENTORY_MODAL_SECTION_CLASS} grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4`}>
                  <div className="sm:col-span-2">
                    <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Owner Details</div>
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Owner Name
                    </label>
                    <input
                      type="text"
                      value={formData.ownerName}
                      onChange={(e) => setFormData((prev) => ({ ...prev, ownerName: e.target.value }))}
                      placeholder="Owner name"
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Owner Number
                    </label>
                    <input
                      type="tel"
                      value={formData.ownerNumber}
                      onChange={(e) => setFormData((prev) => ({ ...prev, ownerNumber: e.target.value }))}
                      placeholder="e.g. 9876543210"
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Ownership
                    </label>
                    <select
                      value={formData.ownerType}
                      onChange={(e) => setFormData((prev) => ({ ...prev, ownerType: e.target.value }))}
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 mt-1"
                    >
                      <option value="">Select ownership</option>
                      <option value="1ST">1st</option>
                      <option value="2ND">2nd</option>
                      <option value="3RD">3rd</option>
                      <option value="POWER_OF_ATTORNEY">Power of Attorney</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[13px] font-medium text-[var(--g-mut)]">
                      Other Contacts
                    </label>
                    {(formData.ownerContacts || []).map((contact, index) => {
                      const updateContact = (patch) => setFormData((prev) => ({
                        ...prev,
                        ownerContacts: (prev.ownerContacts || []).map((item, i) => (i === index ? { ...item, ...patch } : item)),
                      }));
                      return (
                        <div key={index} className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[140px_1fr_1fr_auto] sm:items-center">
                          <select
                            value={contact.role || "OTHER"}
                            onChange={(e) => updateContact({ role: e.target.value })}
                            aria-label="Contact role"
                            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500"
                          >
                            {OWNER_CONTACT_ROLE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={contact.name}
                            onChange={(e) => updateContact({ name: e.target.value })}
                            placeholder="Name"
                            aria-label="Contact name"
                            className={INVENTORY_MODAL_INPUT_CLASS}
                          />
                          <input
                            type="tel"
                            value={contact.number}
                            onChange={(e) => updateContact({ number: e.target.value })}
                            placeholder="e.g. 9876543210"
                            aria-label="Contact number"
                            className={INVENTORY_MODAL_INPUT_CLASS}
                          />
                          <button
                            type="button"
                            onClick={() => setFormData((prev) => ({
                              ...prev,
                              ownerContacts: (prev.ownerContacts || []).filter((_, i) => i !== index),
                            }))}
                            className="justify-self-start rounded-lg px-2 py-2 text-[12.5px] font-semibold text-red-600 hover:bg-red-50"
                          >
                            Remove
                          </button>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setFormData((prev) => ({
                        ...prev,
                        ownerContacts: [...(prev.ownerContacts || []), { role: "MANAGER", name: "", number: "" }],
                      }))}
                      className="mt-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-[12.5px] font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      + Add contact
                    </button>
                  </div>
                </div>
                <div className={`${INVENTORY_MODAL_SECTION_CLASS} grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4`}>
                  <div className="sm:col-span-2">
                    <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Broker Details</div>
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Broker Name
                    </label>
                    <input
                      type="text"
                      value={formData.brokerName}
                      onChange={(e) => setFormData((prev) => ({ ...prev, brokerName: e.target.value }))}
                      placeholder="Broker name"
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Broker Number
                    </label>
                    <input
                      type="tel"
                      value={formData.brokerNumber}
                      onChange={(e) => setFormData((prev) => ({ ...prev, brokerNumber: e.target.value }))}
                      placeholder="e.g. 9876543210"
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                </div>
                <InventoryRevenueFields formData={formData} setFormData={setFormData} inputClass={INVENTORY_MODAL_INPUT_CLASS} sectionClass={INVENTORY_MODAL_SECTION_CLASS} headingClass={INVENTORY_MODAL_SECTION_HEADING_CLASS} />
                {inventorySubtype === "PLOT" ? (
                <div className={`${INVENTORY_MODAL_SECTION_CLASS} grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4`}>
                  <div className="sm:col-span-2">
                    <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Developer Details</div>
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Developer Name
                    </label>
                    <input
                      type="text"
                      value={formData.developerName}
                      onChange={(e) => setFormData((prev) => ({ ...prev, developerName: e.target.value }))}
                      placeholder="Developer name"
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Developer Number
                    </label>
                    <input
                      type="tel"
                      value={formData.developerNumber}
                      onChange={(e) => setFormData((prev) => ({ ...prev, developerNumber: e.target.value }))}
                      placeholder="e.g. 9876543210"
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                </div>
                ) : (
                <div className={`${INVENTORY_MODAL_SECTION_CLASS} grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4`}>
                  <div className="sm:col-span-2">
                    <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Key Manager Details</div>
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Key Manager Name
                    </label>
                    <input
                      type="text"
                      value={formData.keyManagerName}
                      onChange={(e) => setFormData((prev) => ({ ...prev, keyManagerName: e.target.value }))}
                      placeholder="Key manager name"
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[var(--g-mut)]">
                      Key Manager Number
                    </label>
                    <input
                      type="tel"
                      value={formData.keyManagerNumber}
                      onChange={(e) => setFormData((prev) => ({ ...prev, keyManagerNumber: e.target.value }))}
                      placeholder="e.g. 9876543210"
                      className={`${INVENTORY_MODAL_INPUT_CLASS} mt-1`}
                    />
                  </div>
                </div>
                )}
                </div>
                <div className={inventoryFormStepClass("media")}>
                <div className={INVENTORY_MODAL_SECTION_CLASS}>
                  <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Inventory Media</div>
                  <label className={`${INVENTORY_MODAL_FIELD_TITLE_CLASS} mb-2 block`}>
                    Property Images
                  </label>

                  {formData.images.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {formData.images.map((url, index) => (
                        <div
                          key={`${url}-${index}`}
                          className="relative w-16 h-16 rounded-lg overflow-hidden shrink-0 group"
                        >
                          <FittedImage src={url} alt="asset" backdrop={false} />
                          <button
                            onClick={() => removeImage(url)}
                            className="absolute top-0 right-0 bg-red-500 text-white p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-center w-full">
                    <label
                      className={`flex flex-col items-center justify-center w-full h-24 border-2 border-slate-200 border-dashed rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 transition-all ${
                        uploading ? "opacity-50 cursor-not-allowed" : ""
                      }`}
                    >
                      <div className="flex flex-col items-center justify-center pt-5 pb-6">
                        {uploading ? (
                          <Loader className="animate-spin text-slate-400 mb-2" size={24} />
                        ) : (
                          <UploadCloud className="text-slate-400 mb-2" size={24} />
                        )}
                        <p className="text-xs text-slate-500 font-bold">
                          {uploading ? "Uploading..." : "Click to upload photos"}
                        </p>
                        <p className="text-[10px] text-slate-400">SVG, PNG, JPG</p>
                      </div>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        onChange={handleImageUpload}
                        disabled={uploading}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Floor Plans
                      </label>

                      {formData.floorPlans.length > 0 && (
                        <div className="mt-2 mb-3 flex flex-wrap gap-2">
                          {formData.floorPlans.map((url, index) => (
                            <div
                              key={`${url}-${index}`}
                              className="relative w-16 h-16 rounded-lg overflow-hidden shrink-0 group border border-slate-200 bg-slate-50"
                            >
                              <FileThumbnail url={url} fallbackLabel="PDF" />
                              <button
                                onClick={() => removeFloorPlan(url)}
                                className="absolute top-0 right-0 bg-red-500 text-white p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-center w-full">
                        <label
                          className={`flex flex-col items-center justify-center w-full h-24 border-2 border-slate-200 border-dashed rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 transition-all ${
                            uploadingFloorPlans ? "opacity-50 cursor-not-allowed" : ""
                          }`}
                        >
                          <div className="flex flex-col items-center justify-center pt-5 pb-6">
                            {uploadingFloorPlans ? (
                              <Loader className="animate-spin text-slate-400 mb-2" size={24} />
                            ) : (
                              <UploadCloud className="text-slate-400 mb-2" size={24} />
                            )}
                            <p className="text-xs text-slate-500 font-bold">
                              {uploadingFloorPlans ? "Uploading..." : "Click to browse & upload floor plans"}
                            </p>
                            <p className="text-[10px] text-slate-400">PDF, PNG, JPG</p>
                          </div>
                          <input
                            type="file"
                            multiple
                            accept="image/*,application/pdf"
                            onChange={handleFloorPlanUpload}
                            disabled={uploadingFloorPlans}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Documents (if any available)
                      </label>

                      {formData.documents.length > 0 && (
                        <div className="mt-2 mb-3 flex flex-wrap gap-2">
                          {formData.documents.map((url, index) => (
                            <div
                              key={`${url}-${index}`}
                              className="relative w-16 h-16 rounded-lg overflow-hidden shrink-0 group border border-slate-200 bg-slate-50"
                            >
                              <FileThumbnail url={url} fallbackLabel="FILE" />
                              <button
                                onClick={() => removeDocument(url)}
                                className="absolute top-0 right-0 bg-red-500 text-white p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-center w-full">
                        <label
                          className={`flex flex-col items-center justify-center w-full h-24 border-2 border-slate-200 border-dashed rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 transition-all ${
                            uploadingDocuments ? "opacity-50 cursor-not-allowed" : ""
                          }`}
                        >
                          <div className="flex flex-col items-center justify-center pt-5 pb-6">
                            {uploadingDocuments ? (
                              <Loader className="animate-spin text-slate-400 mb-2" size={24} />
                            ) : (
                              <UploadCloud className="text-slate-400 mb-2" size={24} />
                            )}
                            <p className="text-xs text-slate-500 font-bold">
                              {uploadingDocuments ? "Uploading..." : "Click to browse & upload documents"}
                            </p>
                            <p className="text-[10px] text-slate-400">PDF, PNG, JPG</p>
                          </div>
                          <input
                            type="file"
                            multiple
                            accept="image/*,application/pdf"
                            onChange={handleDocumentUpload}
                            disabled={uploadingDocuments}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="text-[13px] font-medium text-[var(--g-mut)]">
                        Video Tours (one URL per line)
                      </label>
                      <textarea
                        rows={3}
                        placeholder="https://.../property-video"
                        value={listToTextareaValue(formData.videoTours)}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, videoTours: parseTextareaList(e.target.value) }))
                        }
                        className="mt-1 w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-emerald-500 resize-none"
                      />
                    </div>
                  </div>
                </div>
                <div className={INVENTORY_MODAL_SECTION_CLASS}>
                  <div className={INVENTORY_MODAL_SECTION_HEADING_CLASS}>Documents Available</div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      ["registry", "Registry"],
                      ["searchReport", "Search Report"],
                      ["electricityNoc", "Electricity NOC"],
                      ["maintenanceNoc", "Maintenance NOC"],
                      ["taxReceipt", "Tax Receipt"],
                      ["loanNoc", "Loan NOC"],
                    ].map(([key, label]) => (
                      <label key={key} className={INVENTORY_MODAL_CHECKBOX_CLASS}>
                        <input
                          type="checkbox"
                          checked={Boolean(formData.documentsAvailable?.[key])}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              documentsAvailable: {
                                ...prev.documentsAvailable,
                                [key]: e.target.checked,
                              },
                            }))
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        {label}
                      </label>
                    ))}
                    <label className={INVENTORY_MODAL_CHECKBOX_CLASS}>
                      <input
                        type="checkbox"
                        checked={Boolean(formData.gstApplicable)}
                        onChange={(e) => setFormData((prev) => ({ ...prev, gstApplicable: e.target.checked }))}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      GST Applicable
                    </label>
                  </div>
                </div>
                </div>
              </div>
          </FormWizard>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isReserveModalOpen && (
          <Motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="mobile-bottom-sheet fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-0 backdrop-blur-sm sm:p-4"
          >
            <Motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="mobile-fullscreen-panel flex w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl sm:max-h-[90vh]"
            >
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 p-5">
                <div>
                  <h3 className="font-display text-lg text-slate-900">
                    Confirm Property Block
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Link this property with a lead before changing it to Blocked.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeReserveModal}
                  disabled={reserveSubmitting}
                  className="rounded-full p-2 text-slate-400 hover:bg-slate-200 disabled:opacity-60"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="mobile-modal-scroll flex-1 space-y-4 p-4 sm:p-5">
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Property
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-800">
                    {getAssetTitle(reserveTargetAsset)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {String(reserveTargetAsset?.location || "-").trim() || "-"}
                  </p>
                  <p className="mt-2 text-xs font-semibold text-amber-800">
                    This will mark the property as Blocked and keep the lead reference for follow-up.
                  </p>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Lead *
                  </label>
                  <select
                    value={reserveLeadId}
                    onChange={(event) => setReserveLeadId(event.target.value)}
                    disabled={reserveSubmitting || loadingLeadOptions}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                  >
                    <option value="">
                      {loadingLeadOptions ? "Loading leads..." : "Select lead"}
                    </option>
                    {sortedLeadOptions.map((lead) => (
                      <option key={lead._id} value={lead._id}>
                        {getLeadOptionLabel(lead)}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Required for both direct blocks and approval requests.
                  </p>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Block Reason *
                  </label>
                  <textarea
                    rows={3}
                    value={reserveReason}
                    onChange={(event) => setReserveReason(event.target.value)}
                    placeholder="Mention why this property is being blocked"
                    disabled={reserveSubmitting}
                    className="mt-1 w-full resize-none rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    This reason appears in inventory history and pending approval review.
                  </p>
                </div>
              </div>

              <div className="mobile-safe-footer flex gap-3 border-t border-slate-100 bg-slate-50/50 px-4 pt-3 sm:p-5">
                <button
                  type="button"
                  onClick={closeReserveModal}
                  disabled={reserveSubmitting}
                  className="flex-1 rounded-xl py-2.5 text-xs font-bold uppercase tracking-widest text-slate-500 hover:bg-slate-100 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleReserveSubmit}
                  disabled={reserveSubmitting || loadingLeadOptions}
                  className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold uppercase tracking-widest text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-400"
                >
                  {reserveSubmitting
                    ? (reserveMode === "request" ? "Submitting..." : "Blocking...")
                    : (reserveMode === "request" ? "Submit Block Request" : "Block Property")}
                </button>
              </div>
            </Motion.div>
          </Motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AssetVault;
