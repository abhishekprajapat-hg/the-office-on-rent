/*
 * Indicative monthly rent for commercial projects (change request 3, 9 Dec 2026).
 *
 *   monthly rent = area (sq ft) x rate (Rs / sq ft / month)
 *
 * A project keeps two rental rates, apart from its sale rate: furnished
 * (rentRateFurnished) and bare shell (rentRateBareShell). E.g. 1,000 sq ft at
 * Rs 50 furnished = Rs 50,000 a month; at Rs 30 bare shell = Rs 30,000.
 *
 * The figure is indicative: no maintenance, GST, deposit or escalation.
 */

export const RENT_KINDS = [
  { key: "rentRateFurnished", label: "Furnished" },
  { key: "rentRateBareShell", label: "Bare shell" },
];

const positive = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

/* Area x rate, rounded to the rupee; null when either is missing. */
export const monthlyRent = (area, rate) => {
  const a = positive(area);
  const r = positive(rate);
  return a !== null && r !== null ? Math.round(a * r) : null;
};

/* The project's rental rates that are filled in, furnished first. */
export const projectRentRates = (project = {}) => RENT_KINDS
  .map((kind) => ({ ...kind, rate: positive(project?.[kind.key]) }))
  .filter((kind) => kind.rate !== null);

/*
 * Which area a unit is rented on: super built-up (the chargeable area), else
 * built-up, else carpet - the order unit areas are read in elsewhere.
 */
const RENT_AREA_FIELDS = [
  ["superBuiltUpArea", "super built-up"],
  ["totalArea", "total"],
  ["builtUpArea", "built-up"],
  ["carpetArea", "carpet"],
];
export const rentAreaOf = (unit = {}) => {
  for (const [field, label] of RENT_AREA_FIELDS) {
    const value = positive(unit?.[field]);
    if (value !== null) return { area: value, basis: label };
  }
  return null;
};

/* Rent rows for one unit: [{ key, label, rate, rent }], empty when no area or no rate. */
export const unitRents = (project, unit) => {
  const area = rentAreaOf(unit);
  if (!area) return [];
  return projectRentRates(project).map((kind) => ({ ...kind, area: area.area, basis: area.basis, rent: monthlyRent(area.area, kind.rate) }));
};
