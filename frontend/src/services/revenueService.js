import api from "./api";

/** Revenue Module report: rental income, brokerage, payouts, summary. */
export const getRevenueReport = async (params = {}) => {
  const res = await api.get("/finance/revenue", { params });
  return res.data;
};

/** The same period in the books (BillStack), read only. */
export const getFinanceBooks = async (params = {}) => {
  const res = await api.get("/finance/books", { params });
  return res.data;
};
