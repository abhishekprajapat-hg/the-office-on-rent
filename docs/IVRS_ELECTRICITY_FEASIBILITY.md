# IVRS / Electricity Portal Integration – Feasibility (Requirement 5.3)

Prepared 30 Nov 2026 for The Office On Rent CRM.

## The question
Can the CRM pull an office's electricity bill (outstanding amount, billing period, last bill, due date, consumer details) from the electricity board using the office's IVRS / consumer number, so it can be compared with what building management bills?

## Findings
- Indore offices are served by **MP Paschim Kshetra Vidyut Vitaran Co. Ltd. (MP West Discom, MPWZ)**. Consumers view bills on the discom website by entering the IVRS number **and a captcha**. The captcha means the website is meant for people, not software; reading it automatically (scraping) is not permitted and would break without notice.
- We found **no public API** from MP West Discom for third parties to fetch bills.
- MP West Discom **is a live biller on BBPS (Bharat Bill Payment System)**. Payment apps and BBPS agent institutions (for example BillAvenue, Bajaj Pay, Paytm) fetch the bill from the IVRS number through BBPS.
- BBPS bill-fetch is open only to **RBI-authorised BBPS Operating Units / agent institutions**. A small CRM cannot connect directly; it would need a commercial contract with a BBPS API provider (a per-fetch fee, KYC of the company, and in most cases a minimum volume).

## Options
| Option | What it gives | Cost / effort | Recommendation |
|---|---|---|---|
| A. BBPS API through a licensed aggregator | Automatic fetch of amount due, bill date, due date, consumer name | Contract + per-fetch fee + 2–3 weeks integration | Worth it only if electricity is tracked for many offices |
| B. Scrape the discom website | – | Not permitted (captcha); fragile | **Do not do** |
| C. Manual verification workflow (built) | Portal amount recorded against each bill, difference flagged | No cost; ~2 minutes per office per month | **Use now** |

## Manual verification workflow (built into the CRM)
1. On the office (Edit office → Electricity and running costs) save the **provider**, the **IVRS / consumer number** and the **board's bill page** address (for Indore: MP West Discom, https://www.mpwz.co.in/).
2. Each month, record the building's bill: Office → *Electricity, registration & tax* → **+ Bill** (billing month, amount, due date, bill copy).
3. Press **Check** on that bill. The CRM shows the IVRS number and a link to the board's page. Enter the number and captcha there, then type what the portal shows:
   - **last bill amount**, **outstanding amount**, **billing period**, **due date**, **consumer name**,
   - and attach a screenshot of the portal page.
4. The bill row then shows the portal figures next to the building's amount. A difference is flagged in amber ("diff ₹…"); the Excel report's Electricity sheet lists it too. Who checked and when is recorded.
5. Unpaid bills past or near their due date raise an **Electricity bill due / overdue** reminder for the Admin, Managers and the office's assigned employee.
6. Vacancy electricity stops counting on the tenant's electricity hand-over date (set on the tenant agreement; otherwise possession, else commencement).

## If option A is chosen later
The bill record already has the fields an API would fill (`portalAmount`, `portalOutstanding`, `portalBillingPeriod`, `portalDueDate`, `portalConsumerName`, office `electricity.consumerNumber`), so the integration would only add a "Fetch from BBPS" button that fills `portalAmount` and the dates.

Sources checked: MP West Discom bill view/pay page (mpwz.co.in, IVRS + captcha); BillAvenue live biller list for MP Paschim Kshetra Vidyut Vitaran (BBPS); bill-payment guides from Bajaj Finserv and BankBazaar describing IVRS-based bill fetch through BBPS apps.
