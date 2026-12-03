import { api } from "./client";

/*
 * Enterprise Offices (Developmental Updates Oct 2026 - Update 02, Enhancement
 * Nov 2026): the same endpoints as the web's enterpriseService.js. Responses
 * are passed through as the server sends them; the screens read the same
 * fields the web screens read.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = Record<string, any>;

const get = async (path: string, params?: Json) => (await api.get<Json>(path, { params })).data;
const post = async (path: string, body: Json = {}) => (await api.post<Json>(path, body)).data;
const patch = async (path: string, body: Json = {}) => (await api.patch<Json>(path, body)).data;
const put = async (path: string, body: Json = {}) => (await api.put<Json>(path, body)).data;

export const getEnterpriseMeta = () => get("/enterprise/meta");
export const getEnterpriseDashboard = (params?: Json) => get("/enterprise/dashboard", params);
export const getEnterpriseReport = (params?: Json) => get("/enterprise/report", params);
export const listOffices = () => get("/enterprise/offices");
export const listEnterpriseAgreements = () => get("/enterprise/agreements");
export const createOffice = (body: Json) => post("/enterprise/offices", body);
export const getOffice = (id: string) => get(`/enterprise/offices/${id}`);
export const updateOffice = (id: string, body: Json) => patch(`/enterprise/offices/${id}`, body);
export const createAgreement = (officeId: string, body: Json) => post(`/enterprise/offices/${officeId}/agreements`, body);
export const updateAgreement = (id: string, body: Json) => patch(`/enterprise/agreements/${id}`, body);
export const listTenants = () => get("/enterprise/tenants");
export const listEnterpriseOwners = () => get("/enterprise/owners");
export const createEnterpriseOwner = (body: Json) => post("/enterprise/owners", body);
export const updateEnterpriseOwner = (id: string, body: Json) => patch(`/enterprise/owners/${id}`, body);
export const createTenant = (body: Json) => post("/enterprise/tenants", body);
export const updateTenant = (id: string, body: Json) => patch(`/enterprise/tenants/${id}`, body);
export const listChecklists = () => get("/enterprise/checklists");
export const saveChecklist = (entityType: string, body: Json) => put(`/enterprise/checklists/${entityType}`, body);
export const uploadEnterpriseDocument = (body: Json) => post("/enterprise/documents", body);
export const reviewEnterpriseDocument = (id: string | undefined | null, body: Json) => patch(`/enterprise/documents/${id || "new"}/status`, body);
export const createObligation = (officeId: string, body: Json) => post(`/enterprise/offices/${officeId}/obligations`, body);
export const recoverFromTenant = (id: string) => post(`/enterprise/obligations/${id}/recover`, {});
export const addPromise = (id: string, body: Json) => post(`/enterprise/obligations/${id}/promise`, body);
export const addFollowUp = (id: string, body: Json) => post(`/enterprise/obligations/${id}/follow-up`, body);
export const setDispute = (id: string, body: Json) => post(`/enterprise/obligations/${id}/dispute`, body);
export const addAdjustment = (id: string, body: Json) => post(`/enterprise/obligations/${id}/adjust`, body);
export const recordPayment = (officeId: string, body: Json) => post(`/enterprise/offices/${officeId}/transactions`, body);
export const allocatePayment = (id: string, body: Json) => post(`/enterprise/transactions/${id}/allocate`, body);
export const addLedgerEntry = (officeId: string, body: Json) => post(`/enterprise/offices/${officeId}/ledger`, body);
export const updateLedgerEntry = (id: string, body: Json) => patch(`/enterprise/ledger/${id}`, body);
export const addEnterpriseAttachment = (body: Json) => post("/enterprise/attachments", body);
export const listEnterpriseReminders = (params?: Json) => get("/enterprise/reminders", params);
export const markEnterpriseReminderDone = (id: string) => post(`/enterprise/reminders/${id}/done`, {});
export const runEnterpriseReminders = () => post("/enterprise/reminders/run", {});
export const listEnterpriseBuildings = () => get("/enterprise/buildings");
export const getOwnerKyc = (id: string) => get(`/enterprise/owners/${id}/kyc`);
export const recordNotice = (agreementId: string, body: Json) => post(`/enterprise/agreements/${agreementId}/notice`, body);
export const endOccupancy = (officeId: string, body: Json) => post(`/enterprise/offices/${officeId}/end-occupancy`, body);
export const getOccupancyHistory = (params?: Json) => get("/enterprise/occupancy", params);
export const getOwnerDetail = (id: string) => get(`/enterprise/owners/${id}/detail`);
export const getTenantDetail = (id: string) => get(`/enterprise/tenants/${id}/detail`);
