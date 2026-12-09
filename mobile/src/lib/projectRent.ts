/*
 * Indicative monthly rent for commercial projects (change request 3, 9 Dec 2026).
 * Same rule as web frontend/src/modules/inventory/projectRent.js:
 *
 *   monthly rent = area (sq ft) x rate (Rs / sq ft / month)
 *
 * e.g. 1,000 sq ft at Rs 50 furnished = Rs 50,000; at Rs 30 bare shell = Rs 30,000.
 * Indicative only: no maintenance, GST, deposit or escalation.
 */

export type RentKey = "rentRateFurnished" | "rentRateBareShell";
export const RENT_KINDS: { key: RentKey; label: string }[] = [
  { key: "rentRateFurnished", label: "Furnished" },
  { key: "rentRateBareShell", label: "Bare shell" },
];

const positive = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

export const monthlyRent = (area: unknown, rate: unknown): number | null => {
  const a = positive(area);
  const r = positive(rate);
  return a !== null && r !== null ? Math.round(a * r) : null;
};

export const projectRentRates = (project: Partial<Record<RentKey, unknown>> = {}) =>
  RENT_KINDS.map((kind) => ({ ...kind, rate: positive(project[kind.key]) })).filter(
    (kind): kind is { key: RentKey; label: string; rate: number } => kind.rate !== null,
  );

/* Super built-up (the chargeable area) first, then built-up, then carpet. */
const RENT_AREA_FIELDS = [
  ["superBuiltUpArea", "super built-up"],
  ["builtUpArea", "built-up"],
  ["carpetArea", "carpet"],
] as const;
export const rentAreaOf = (unit: Partial<Record<(typeof RENT_AREA_FIELDS)[number][0], unknown>> = {}) => {
  for (const [field, basis] of RENT_AREA_FIELDS) {
    const area = positive(unit[field]);
    if (area !== null) return { area, basis };
  }
  return null;
};
