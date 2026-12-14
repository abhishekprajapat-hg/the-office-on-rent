const mongoose = require("mongoose");
const { parseZonedDateInput } = require("../utils/zonedDateInput");

const leadSchema = new mongoose.Schema(
  {
    billstack: { type: require('./billstackState'), default: () => ({}) },
    name: { type: String, required: true },
    phone: { type: String, required: true, index: true },
    email: String,
    city: String,
    preferredLocations: {
      type: [String],
      default: [],
    },
    projectInterested: String,
    clientProfession: String,
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      default: null,
      index: true,
    },
    metaLeadId: {
      type: String,
      default: "",
      trim: true,
    },
    metaPageId: {
      type: String,
      default: "",
      trim: true,
    },
    metaFormId: {
      type: String,
      default: "",
      trim: true,
    },
    inventoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Inventory",
      default: null,
      index: true,
    },
    relatedInventoryIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Inventory",
      },
    ],
    siteLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      radiusMeters: { type: Number, default: 200 },
    },
    requirements: {
      inventoryType: {
        type: String,
        enum: ["COMMERCIAL", "RESIDENTIAL", "COWORKING", ""],
        default: "",
        trim: true,
      },
      transactionType: {
        type: String,
        enum: ["SALE", "LEASE", "RENT", ""],
        default: "",
        trim: true,
      },
      furnishingStatus: {
        type: String,
        default: "",
        trim: true,
      },
      propertySubtype: {
        type: String,
        default: "",
        trim: true,
      },
      subtypeData: {
        type: mongoose.Schema.Types.Mixed,
        default: () => ({}),
      },
      budgetMin: {
        type: Number,
        min: 0,
        default: null,
      },
      budgetMax: {
        type: Number,
        min: 0,
        default: null,
      },
      areaMin: {
        type: Number,
        min: 0,
        default: null,
      },
      areaMax: {
        type: Number,
        min: 0,
        default: null,
      },
      areaUnit: {
        type: String,
        enum: ["SQ_FT", "SQ_M", ""],
        default: "SQ_FT",
        trim: true,
      },
      commercial: {
        seats: {
          type: Number,
          min: 0,
          default: null,
        },
        cabins: {
          type: Number,
          min: 0,
          default: null,
        },
        conferenceRooms: {
          type: Number,
          min: 0,
          default: null,
        },
        conferenceSeats: {
          type: Number,
          min: 0,
          default: null,
        },
        parkingAvailable: {
          type: Boolean,
          default: false,
        },
        pantry: {
          type: Boolean,
          default: false,
        },
        receptionArea: { type: Boolean, default: false },
        waitingArea: { type: Boolean, default: false },
        cafeteria: { type: Boolean, default: false },
        serverRoom: { type: Boolean, default: false },
        storageRoom: { type: Boolean, default: false },
        breakoutArea: { type: Boolean, default: false },
        liftAvailable: { type: Boolean, default: false },
        powerBackup: { type: Boolean, default: false },
        centralAC: { type: Boolean, default: false },
        fireSafety: { type: Boolean, default: false },
        readyToMove: { type: Boolean, default: false },
        underConstruction: { type: Boolean, default: false },
      },
      /*
       * What a coworking enquiry actually asks for.
       *
       * Cabins are a list rather than a count plus one seat size, because a
       * client commonly takes several of different capacities - one four-seater
       * and one six-seater is a single enquiry, not two. The list length is the
       * number of cabins, so the two can never disagree.
       *
       * Workstations is stored rather than derived: it usually equals the seats
       * across the cabins, but a client can ask for open desks beyond them, and
       * a computed field could not represent that.
       */
      coworking: {
        cabins: [
          {
            seats: { type: Number, min: 1, max: 100, required: true },
            _id: false,
          },
        ],
        workstations: { type: Number, min: 0, default: null },
        depositMonths: { type: Number, min: 0, max: 60, default: null },
        agreedRent: { type: Number, min: 0, default: null },
        noticePeriodMonths: { type: Number, min: 0, max: 60, default: null },
        lockInMonths: { type: Number, min: 0, max: 120, default: null },
      },

      residential: {
        bhkType: {
          type: String,
          default: "",
          trim: true,
        },
        floor: {
          type: Number,
          min: 0,
          default: null,
        },
        amenities: {
          lift: { type: Boolean, default: false },
          security: { type: Boolean, default: false },
          gym: { type: Boolean, default: false },
          swimmingPool: { type: Boolean, default: false },
          clubhouse: { type: Boolean, default: false },
          powerBackup: { type: Boolean, default: false },
          parking: { type: Boolean, default: false },
          studyRoom: { type: Boolean, default: false },
          servantRoom: { type: Boolean, default: false },
          modularKitchen: { type: Boolean, default: false },
          electricityBackup: { type: Boolean, default: false },
          gasPipeline: { type: Boolean, default: false },
        },
      },
    },

    hotClient: { type: Boolean, default: false },

    /*
     * How warm the lead is.
     *
     * `hotClient` came first and is a boolean, which the web flame toggle and
     * the Hot filters still read; the mobile comps ask for three steps. The two
     * are kept in step by the controller - HOT sets the flag, anything else
     * clears it - so neither client has to know about the other. "" means the
     * lead predates this field; read it as HOT when `hotClient` is set and WARM
     * otherwise rather than writing a value nobody chose.
     */
    temperature: {
      type: String,
      enum: ["COLD", "WARM", "HOT", ""],
      default: "",
      trim: true,
    },
    brokerContactId: { type: mongoose.Schema.Types.ObjectId, ref: "CrmContact", default: null },
    // The broker who referred this lead (requirements 16 Oct 2026, 6.4). Not
    // the same as brokerContactId, which marks a lead whose own number is a broker.
    referredByBrokerId: { type: mongoose.Schema.Types.ObjectId, ref: "CrmContact", default: null, index: true },

    /*
     * Lead touch time (requirements 16 Oct 2026, section 08). createdAt is when
     * the lead reached the CRM (Meta included); the first qualifying touch - a
     * logged call or a message sent, never just opening the lead - is kept
     * here with who made it. Reassignment never resets either.
     */
    firstTouchAt: { type: Date, default: null, index: true },
    /*
     * When the enquiry actually came in, as the person adding it says (Dec
     * 2026). A lead is often typed in hours or days after the call or walk-in;
     * createdAt stays the moment it reached the CRM (touch time and Meta
     * reconciliation count from that). Empty means "when it was added".
     */
    leadAt: { type: Date, default: null, set: (value) => (value ? parseZonedDateInput(value) : null) },
    firstTouchBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    firstTouchChannel: { type: String, enum: ["CALL", "WHATSAPP", "SMS", "EMAIL", "OTHER", ""], default: "" },
    // MANUAL = logged by hand; CRM_ACTION = the call/WhatsApp button in the
    // CRM; SYSTEM = a verified telephony/messaging integration.
    firstTouchSource: { type: String, enum: ["MANUAL", "CRM_ACTION", "SYSTEM", ""], default: "" },
    touchMinutes: { type: Number, default: null, min: 0 },
    lastTouchAt: { type: Date, default: null },
    touchCount: { type: Number, default: 0, min: 0 },
    // Optional: a coworking enquiry is often a single person, not a firm.
    company: { type: String, default: "", trim: true, maxlength: 200 },

    source: {
      type: String,
      enum: ["META", "MANUAL", "WHATSAPP", "WEBSITE"],
      required: true
    },

    /*
     * Where the enquiry actually came from.
     *
     * Separate from `source`, which records how it entered the CRM - the Meta
     * webhook or somebody typing it in - and which the intake code, the filters
     * and the dedupe all branch on. Widening that enum to hold JustDial would
     * have made every one of those reads ambiguous.
     */
    sourceChannel: {
      type: String,
      enum: [
        "META", "JUSTDIAL", "OLX", "MYBRICKS", "99ACRES", "WEBSITE",
        "REFERENCE", "BROKER", "DIRECT_CALL", "DIRECT_VISIT", "OTHER", "",
      ],
      default: "",
      trim: true,
    },

    // Set when the company's WhatsApp dashboard sends or links this lead: its chat follows the lead's
    // owner (see services/whatsappDashboard.service.js).
    whatsapp: {
      chatId: { type: String, default: "", trim: true },
      linkedAt: { type: Date, default: null },
      adId: { type: String, default: "", trim: true },
      adHeadline: { type: String, default: "", trim: true },
      adUrl: { type: String, default: "", trim: true },
      firstMessage: { type: String, default: "", trim: true },
      // A chat started from the website's WhatsApp button: the page, and the property on it.
      websitePage: { type: String, default: "", trim: true },
      websiteProperty: { type: String, default: "", trim: true },
    },

    // The customer's agreement to WhatsApp messages from the company (the website form's tick, or an
    // executive recording that the customer agreed). Automatic WhatsApp messages need it.
    whatsappConsent: {
      given: { type: Boolean, default: false },
      at: { type: Date, default: null },
      source: { type: String, default: "", trim: true },
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    },

    // Set when the company's website sends an enquiry for this number: the latest enquiry's details,
    // and the ids already received so a retried send is not counted twice.
    website: {
      name: { type: String, default: "", trim: true },
      email: { type: String, default: "", trim: true },
      workspaceType: { type: String, default: "", trim: true },
      teamSize: { type: String, default: "", trim: true },
      timeline: { type: String, default: "", trim: true },
      message: { type: String, default: "", trim: true },
      page: { type: String, default: "", trim: true },
      property: { type: String, default: "", trim: true },
      enquiryIds: { type: [String], default: undefined },
      enquiries: { type: Number, default: 0 },
      firstEnquiryAt: { type: Date, default: null },
      lastEnquiryAt: { type: Date, default: null },
    },

    status: {
      type: String,
      enum: [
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
        "REQUIREMENT_FULFILLED"
      ],
      default: "NEW"
    },

    dealPayment: {
      mode: {
        type: String,
        enum: ["UPI", "CASH", "CHECK", "NET_BANKING_NEFTRTGSIMPS"],
        default: null,
      },
      paymentType: {
        type: String,
        enum: ["FULL", "PARTIAL"],
        default: null,
      },
      remainingAmount: {
        type: Number,
        min: 0,
        default: null,
      },
      paymentReference: {
        type: String,
        default: "",
        trim: true,
      },
      note: {
        type: String,
        default: "",
        trim: true,
      },
      approvalStatus: {
        type: String,
        enum: ["PENDING", "APPROVED", "REJECTED"],
        default: null,
      },
      approvalNote: {
        type: String,
        default: "",
        trim: true,
      },
      approvalRequestedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      approvalRequestedAt: {
        type: Date,
        default: null,
      },
      approvalReviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      approvalReviewedAt: {
        type: Date,
        default: null,
      },
      requestedFromStatus: {
        type: String,
        default: "",
        trim: true,
      },
      requestedTargetStatus: {
        type: String,
        default: "",
        trim: true,
      },
    },
    brokerageReceived: {
      type: Number,
      min: 0,
      default: null,
    },
    brokerageDistributed: {
      type: Number,
      min: 0,
      default: 0,
    },
    brokerageDistributionBreakdown: [
      {
        recipientName: {
          type: String,
          trim: true,
          default: "",
        },
        recipientType: {
          type: String,
          trim: true,
          default: "",
        },
        amount: {
          type: Number,
          min: 0,
          default: 0,
        },
        note: {
          type: String,
          trim: true,
          default: "",
        },
        paidDate: {
          type: Date,
          default: null,
        },
      },
    ],
    // Revenue Module: who pays the brokerage, what was agreed in total, and
    // when the last brokerage payment came in. Pending = agreed - received.
    brokerageSource: {
      type: String,
      enum: ["TENANT", "OWNER", "BOTH", ""],
      default: "",
    },
    brokerageAgreed: {
      type: Number,
      min: 0,
      default: null,
    },
    brokeragePaymentDate: {
      type: Date,
      default: null,
    },
    brokerageClosedAt: {
      type: Date,
      default: null,
    },
    brokerageClosedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    closureDocuments: [
      {
        url: {
          type: String,
          required: true,
          trim: true,
        },
        kind: {
          type: String,
          enum: ["image", "pdf", "file"],
          default: "file",
        },
        mimeType: {
          type: String,
          default: "",
          trim: true,
        },
        name: {
          type: String,
          default: "",
          trim: true,
        },
        size: {
          type: Number,
          min: 0,
          default: 0,
        },
        uploadedAt: {
          type: Date,
          default: Date.now,
        },
        uploadedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
      },
    ],

    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },

    assignedManager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true
    },

    assignedExecutive: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true
    },

    assignedFieldExecutive: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true
    },

    assignmentHistory: [
      {
        action: {
          type: String,
          required: true,
          trim: true,
        },
        fromUser: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
        toUser: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
        reason: {
          type: String,
          trim: true,
          default: "",
        },
        statusAtTransfer: {
          type: String,
          trim: true,
          default: "",
        },
        createdAt: {
          type: Date,
          default: Date.now,
        },
        createdBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
      },
    ],

    qualifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    qualifiedAt: {
      type: Date,
      default: null,
      index: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },

    // 🔥 NEW FIELDS
    /*
     * Why the next follow-up exists - "Discuss shortlisted properties". The
     * mobile comps show it under the date on Lead Details and set it on Update
     * Lead; without a column it could only ever live in a reminder that one
     * phone had scheduled.
     */
    followUpPurpose: {
      type: String,
      default: "",
      trim: true,
      maxlength: 200,
    },

    nextFollowUp: {
      type: Date,
      default: null,
      // Any path that hands the raw "2026-10-12T12:00" from a datetime-local
      // input to Mongoose would otherwise be cast in the server's zone (UTC).
      set: (value) => parseZonedDateInput(value),
    },

    lastContactedAt: {
      type: Date,
      default: null
    }

  },
  { timestamps: true }
);

leadSchema.index({ createdAt: -1 });
leadSchema.index({ companyId: 1, createdAt: -1 });
// Speeds duplicate checks and Meta webhook upserts scoped to one tenant.
leadSchema.index({ companyId: 1, phone: 1 });
leadSchema.index({ createdBy: 1, createdAt: -1 });
leadSchema.index({ assignedTo: 1, createdAt: -1 });
// Executive synopsis: leads a person held and passed on (change request 2B).
leadSchema.index({ companyId: 1, "assignmentHistory.fromUser": 1 });
leadSchema.index({ companyId: 1, assignedTo: 1, createdAt: -1 });
leadSchema.index({ companyId: 1, status: 1, createdAt: -1 });
// Dashboard and The Office on Rent report cards sort fresh leads by updatedAt within tenant/status scopes.
leadSchema.index({ companyId: 1, status: 1, updatedAt: -1 });
leadSchema.index({ companyId: 1, assignedTo: 1, updatedAt: -1 });
leadSchema.index({ companyId: 1, createdBy: 1, updatedAt: -1 });
leadSchema.index({ companyId: 1, assignedManager: 1, status: 1, createdAt: -1 });
leadSchema.index({ companyId: 1, assignedExecutive: 1, status: 1, createdAt: -1 });
leadSchema.index({ companyId: 1, assignedFieldExecutive: 1, status: 1, createdAt: -1 });
// Follow-up pages filter by tenant and nextFollowUp ranges, then exclude closed/lost statuses.
leadSchema.index({ companyId: 1, nextFollowUp: 1, status: 1 });
leadSchema.index({ assignedManager: 1, createdAt: -1 });
leadSchema.index({ assignedExecutive: 1, createdAt: -1 });
leadSchema.index({ assignedFieldExecutive: 1, createdAt: -1 });
leadSchema.index({ nextFollowUp: 1, assignedTo: 1 });
leadSchema.index({ relatedInventoryIds: 1, createdAt: -1 });
leadSchema.index(
  { companyId: 1, metaLeadId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      companyId: { $type: "objectId" },
      metaLeadId: { $exists: true, $ne: "" },
    },
  },
);

leadSchema.pre("save", async function syncContact() {
 if (!this.companyId || !(this.isNew || this.isModified("phone") || this.isModified("status") || this.isModified("name") || this.isModified("email"))) return;
 const { normalizePhone, upsertContact } = require("../services/crmContact.service");
 if (["OWNER", "BROKER"].includes(this.status)) {
   const contact = await upsertContact({ companyId: this.companyId, kind: this.status, phone: this.phone, name: this.name, email: this.email, leadId: this._id, inventoryId: this.inventoryId, actor: this.createdBy });
   if (this.status === "BROKER") this.brokerContactId = contact?._id || null;
 }
 this.brokerContactId = (await require("./CrmContact").findOne({ companyId: this.companyId, kind: "BROKER", phone: normalizePhone(this.phone) }).select("_id"))?._id || null;
});
module.exports = mongoose.model("Lead", leadSchema);
