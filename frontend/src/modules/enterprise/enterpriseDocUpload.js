import { useEffect, useState } from "react";
import { listChecklists, uploadEnterpriseDocument } from "../../services/enterpriseService";

/*
 * Documents picked inside a form (Enhancement Nov 2026): each file is already
 * in the protected folder when picked; these link it to the record once the
 * form is saved. `picked` is { slots: { key: { url, name, label } }, extra: [{ url, name, label, category }] }.
 * Returns the names of files that could not be linked, so the form can say so.
 */
const each = async (items, send) => {
  const failed = [];
  for (const item of items) {
    try { await send(item); } catch { failed.push(item.name || item.label); }
  }
  return failed;
};
const all = (picked = {}) => [
  ...Object.entries(picked.slots || {}).filter(([, f]) => f?.url).map(([key, f]) => ({ ...f, key })),
  ...(picked.extra || []).filter((f) => f?.url),
];
export const hasPicked = (picked) => all(picked).length > 0;

export const attachOwnerDocs = (ownerId, picked) => each(all(picked), (f) => uploadEnterpriseDocument({
  scope: "OWNER", ownerId, checklistKey: f.key || "", label: f.label || f.name, category: "KYC", url: f.url, name: f.name,
}));
export const attachTenantDocs = (tenantId, picked) => each(all(picked), (f) => uploadEnterpriseDocument({
  scope: "ENTITY", tenantId, checklistKey: f.key || "", label: f.label || f.name, url: f.url, name: f.name,
}));
export const attachAgreementDocs = (officeId, agreementId, picked) => each(all(picked), (f) => uploadEnterpriseDocument({
  scope: "AGREEMENT", officeId, agreementId, label: f.label || f.name, category: f.category || "LEASE_DEED", url: f.url, name: f.name,
}));

/* The company's checklist items for one entity type (entity-level documents only). */
let cache = null;
export const useEntityItems = (entityType) => {
  const [lists, setLists] = useState(cache);
  useEffect(() => {
    if (cache) return;
    listChecklists().then((d) => { cache = d.checklists || []; setLists(cache); }).catch(() => {});
  }, []);
  return ((lists || []).find((c) => c.entityType === entityType)?.items || []).filter((i) => i.scope === "ENTITY");
};

export const OWNER_SLOTS = [{ key: "ownerPan", label: "PAN card" }, { key: "ownerAadhaar", label: "Aadhaar card" }];
export const AGREEMENT_DOC_TYPES = [
  { value: "LEASE_DEED", label: "Agreement / lease deed" }, { value: "RENEWAL", label: "Renewal" },
  { value: "ADDENDUM", label: "Addendum" }, { value: "SUPPLEMENTARY", label: "Supplementary agreement" }, { value: "OTHER", label: "Other" },
];
