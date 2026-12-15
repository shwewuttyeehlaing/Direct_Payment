# Direct Payment – demo

One website for the 5 Direct Payment Power Apps (HO, Marketing, Supplier, BR, Marketing BR).
Front end only: fake users and fake requests, nothing is sent anywhere. Same look as Promotion Approval
(`src/styles.css` is copied from PromotionApprovalForm/frontend).

## Run

```
cd C:\MyFolder\DirectPayment\demo
npm install
npm run dev
```
Open http://localhost:5190 and pick a demo user.

On a server (AWS test server): `npm ci`, `npm run build`, then `node server.js`.
`.env` in this folder: `PORT=8130` (the port the admin gives) and `ANTHROPIC_API_KEY=` (empty = no AI check).

Database: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` in `.env` → the New request page takes the
approval route from `dp.route_preview` (tag "Database"). Empty `DB_HOST` = the demo's own rules.
Save draft writes `dp.requests` (DRAFT) + lines, files, invoice payments, AI check; Submit calls `dp.submit_request`
(form number + `dp.steps`). If the database refuses, the request is not submitted and the reason is shown.
Edit request / Cancel request (requester, before anyone acts): `dp.reopen_request` + `dp.submit_request` (same form
number) / `dp.cancel_request`. Approve / reject are still in the browser only.

## The idea
Two questions replace 5 apps:
1. **What are you paying?** Expense / Marketing / Supplier payment
2. **Head office or a branch?** (from the user's profile, can be changed)

The answers decide which boxes appear and the approval route (`buildRoute` in `src/data.js`).

## AI check (approvers only: amount vs invoices)
Requesters see no AI. At Submit the attachments are saved in `uploads/<form id>/`.
On the request page an **approver** clicks **Check with AI**: Claude (`claude-opus-5-5`) reads every
invoice / receipt (one or many, also several in one PDF), the server adds the totals and compares the sum
with the form's Amount. Supporting papers (waybills...) and duplicates are not counted.
**"Need human validation"** for handwritten or corrected invoices, unreadable totals, duplicates or
other currencies. Information only - the approver decides. The inbox shows a tag with the result.
Description checks (topic, date, payee) come later.

To turn it on:
1. Copy `.env.example` to `.env` in this folder.
2. Put your key after `ANTHROPIC_API_KEY=`.
3. Restart the demo (`npm run dev`).

The key stays on this PC (the check runs in the dev server, `server/checkInvoice.mjs`).
The files themselves are sent to Anthropic's API. Excel files are not read. Limit ~30 MB of files per check.

## Files
- `src/data.js` – rules (kinds, route, form number, amount in words) + sample data
- `src/pages/NewRequest.jsx` – the one form
- `src/pages/Approvals.jsx`, `RequestDetail.jsx` – approve / reject / mark as paid
- `src/pages/HowItWorks.jsx` – old app → new form table (good for presenting)
