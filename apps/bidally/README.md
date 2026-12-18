# Bidally

**Bid management, takeoff, estimating, documents, proposals and vendor compliance for general contractors,
subcontractors and specialty contractors, on the Guava PDF engine. By A2Z Millwork.**

One bid moves through seven steps, shown across the top of every bid:

| Step | What happens |
| --- | --- |
| 1. Overview | Key dates (bid due, job walk, RFIs), client, go/no-go score, bid checklist, a live health check, notes and activity. |
| 2. Documents | Drop the whole package in. Each file is read in the background: sorted into Drawings / Specifications / Addenda / Bid forms / Contract / Quotes, sheet numbers and titles read from the title blocks, scales read, dates found in the invitation, CSI spec sections listed, risky contract clauses flagged, quote totals and exclusions read. Versions, sheet register, full-text search inside every page. |
| 3. Takeoff | The drawings open in the Guava PDF engine. Pick a condition (a wall type, a floor finish, a fixture) and measure: polylength, length, area, one-click room, fill, count, auto-count (VisualSearch), volume, or a typed quantity. Scales are already set from the title blocks. Every measurement is tagged and coloured with its condition and saved inside the drawing as standard PDF markups. |
| 4. Estimate | Worksheet by CSI division. Lines come from the cost library (items and assemblies) and are linked live to the takeoff: re-measure and the estimate re-prices. Waste, labor hours x rate, equipment, subcontract; tax, escalation, contingency, overhead, profit, insurance, bond; alternates and allowances; versions locked as submitted and compared line by line; Excel export. The **Formulation** tab turns a takeoff quantity into what is priced: e.g. a countertop measured as its top (SF) also prices its edge `L + 2*D*N` (LF) and backsplash `L*4"` (SF), all following the takeoff. |
| 5. Subs & quotes | Bid packages by trade. Invite subcontractors and suppliers (their insurance and compliance shown first), track coverage, read quote PDFs, level quotes against a scope checklist with plugs, and carry the chosen number into the estimate. |
| 6. Proposal | Written from the estimate: inclusions, exclusions (including what the chosen subs exclude), clarifications, the documents it is based on, alternates; lump sum, by division or by line; three themes with your logo; versions; PDF and Word. Marking it sent locks it and its estimate version. |
| 7. Revisions | A later issue of the drawings (addendum, IFC) is matched sheet by sheet and compared pixel by pixel; changes are boxed in red; the takeoff is carried onto the new sheets, with measurements on changed areas flagged "Check"; a new estimate version is started from it. |

Around the bids: **Home** (due soon, bid calendar, win rate and why bids are lost, AI suggestions,
expiring vendor certificates), **Bids** (pipeline board with drag-and-drop, list), **Vendors** (directory,
prequalification, compliance documents with expiry tracking, requirements scoring, CSV import),
**Cost library** (items and assemblies, CSV price files, escalation), **Apps** (Outlook, Teams, SharePoint,
QuickBooks, A2Z ERP), **Settings**, and **search** (Ctrl+K)
across bids, sheets, vendors, estimate lines and every page of every document.

## Run it

| How | Steps |
| --- | --- |
| **Windows** | Unzip `Bidally-win32-x64.zip` and run `Bidally.exe`. |
| **Mac** | Unzip `Bidally-mac-AppleSilicon.zip` (M1-M4) or `Bidally-mac-Intel.zip`, drag **Bidally** into Applications. The build is not signed with an Apple Developer ID: the first time, in Terminal, run `xattr -cr /Applications/Bidally.app`, then open it. |
| **From source** | Node.js 18+: `npm install`, then `npm start`. Installers: `npm run dist` (Windows), `npm run dist:mac` (on a Mac). |
| **In a browser** | Serve this folder (`python3 -m http.server 8790`) and open `http://localhost:8790`. |

**Sign in** with the same email and Guava licence key used for Guava PDF (issued with the License Admin tool).
A key bound to one computer works in both apps on that computer.

## Estimate formulation

Click **fx** on any estimate line (or its quantity) to open the **Formulation** tab beside the worksheet.
A formula uses the takeoff's values - **Q** (the condition's quantity), **A** area, **L** length (for an
area with a depth: area / depth, i.e. a countertop's run), **P** perimeter, **H/D/W** the condition's
height, depth and width, **N** the number of pieces measured - with + - * / ( ), inches and feet (`4"`, `2'`)
and round(), ceil(), floor(), min(), max(). The result (then waste) is the quantity multiplied by the unit
prices. Common formulas are one click (10% overage, both faces, front edge + exposed ends, backsplash 4" or
18", 4x8 sheets...), and *Price another part of the same takeoff* adds edge, backsplash or any other line
from one measurement, priced from the cost library. Formulas are in the Excel export.

## Apps & integrations

**Apps** in the left menu (also the user menu and each bid's **Apps** button):

| App | What it does | Connection |
| --- | --- | --- |
| Outlook | Sub invitations (Bcc), proposals (PDF in the desktop app, Word in the browser) and document requests sent from your mailbox; **Bids > Import from Outlook** turns a bid-invitation email into a bid with its attachments read and dates found; bid dates on your calendar (updated, not duplicated) | Microsoft 365 sign-in (one Entra app registration by IT; steps on the page) |
| Teams | New bids, status changes, wins/losses, proposals and addenda posted to a channel as cards; any bid shared by hand | A channel Workflows webhook address (no admin) |
| SharePoint | Each bid's documents, estimate (Excel) and proposal (Word) kept in a library folder - only new or changed files copied; files brought in from SharePoint | Same Microsoft 365 sign-in; pick the site and library |
| QuickBooks | A bid's estimate becomes a QuickBooks Online estimate (customer and service item made if missing, one line per division, total equal to the bid); optional on Won; vendors both ways; IIF file for QuickBooks Desktop and a vendor CSV without connecting | Your Intuit developer app keys; sign-in from the desktop app (Intuit refuses browser sign-in) |
| A2Z ERP | A won bid goes to the A2Z suite: the client becomes a customer (matched by name), the project and estimate are made, and the ERP opens the job with one budget line per CSI division, markups spread in, so the job budget equals the bid. Automatic on Won (optional) or from the bid's Apps button; sending again never makes a second job; the job number shows on the bid | The suite's address and an API key (`a2z_...`, scope `bidally:write`) made by the suite's administrator |

Sign-in is OAuth 2.0 (PKCE for Microsoft). Tokens stay on the computer; Bidally never sees passwords.

## GStudio - working on a drawing together

The **GStudio** button (in every bid's header, and at the top of the window) puts several people on the
same drawing at the same time - the Austin office, the India and Canada teams, a sub or the GC:

- **Start:** pick the drawing, name the session and where it runs - one of the firm's Studio servers, a
  server address, or *This computer* in the desktop app (people on the same office network or VPN join with
  nothing set up). You get an invitation to copy or email.
- **Join:** GStudio > Join, paste the invitation. The drawing, its scale and the bid's takeoff conditions
  (with the same ids, heights and looks) arrive, so everyone's measurements count toward the same
  conditions. Guava PDF users can join the same session too (Studio > Join session).
- **While in it:** every measurement, markup and Properties change appears for everyone as it is made;
  quantities and each person's estimate update live; a condition someone adds mid-session reaches the
  others with their first measurement. Attendees, cursors, chat, "point here" and the session record are
  in the Room panel beside the drawing. The host can end the session for everyone; each person keeps their
  copy of the drawing with every measurement.

A firm-wide Studio server (for people outside the office network) is the Guava PDF Studio Server kit;
`electron/studio_server.cjs` is the same server: `node electron/studio_server.cjs --port 37218 --data ./studio-data`.

## The AI in the background

Every file is processed as it arrives, without anyone asking, and what is found is offered as a suggestion
to accept with one click (nothing changes a bid's dates or prices on its own).

- **Rules (always on, offline):** document type, sheet register, scales, bid dates, spec sections and their
  trades, contract risk clauses (pay-if-paid, liquidated damages, no damages for delay, broad indemnity,
  retainage, short claim notice, termination for convenience, extended warranty...), quote totals and
  exclusions, insurance certificate expiry and limits, addendum items, changed sheets, the bid health check
  and proposal scope from estimate lines.
- **An AI service (optional):** Settings > AI. Claude, ChatGPT, Gemini or any OpenAI-compatible service,
  including a local one. Adds document summaries and scope notes, proposal scope written in professional
  language, and **Ask** on every bid (answers from the bid's data and the pages of its documents, with the
  document and page named). The setting is shared with Guava PDF's assistant; the key stays on the computer.

## Data

Everything is kept on the computer (IndexedDB, in the browser and the desktop app alike), so bids, files,
takeoff and estimates are there after the app is closed. **Settings > Data & backup** writes one `.bidally`
file with every record and file, and restores it on any computer. The stores are one table per kind of
record with string ids, so a shared team database later is a sync job, not a rewrite.

## How it is built

No build step: plain JavaScript modules loaded by `index.html`, the same way as Guava PDF.

| File | Role |
| --- | --- |
| `js/bd_core.js` | Namespace, helpers, money/date formatting, settings, events, CSV, router |
| `js/bd_db.js` | IndexedDB storage (records in memory, files and page text on disk), backup and restore |
| `js/bd_ui.js` | Dialogs, forms, menus, sortable tables, drop zones, toasts, icons |
| `js/bd_data.js` | CSI divisions, trades, statuses, compliance types, takeoff templates, starter cost library, proposal wording, contract risk rules |
| `js/bd_calc.js` | All arithmetic: takeoff quantities and units, estimate lines and markups, version diff, quote leveling, go/no-go, compliance scoring |
| `js/bd_engine.js` | The Guava PDF engine bridge: reading PDFs, thumbnails, pixel compare, the takeoff session, carrying takeoff across revisions, Excel |
| `js/bd_ai.js` | Background job queue, the rules, the AI service calls, health check, proposal scope, Ask |
| `js/bd_app.js` | Sign-in, layout, bid header and steps, AI drawer, search |
| `js/views/*.js` | One file per screen |
| `css/` | Interface (same design language as Guava PDF) and proposal paper |
| `engine/` | Guava PDF, unchanged except `js/embed_host.js` and the one line in `index.html` that loads it first |
| `electron/` | Desktop shell: app:// scheme, Save dialogs, print-to-PDF, AI requests, Device ID |
| `tests/` | `make_fixtures.py` (a realistic bid package) and `e2e.cjs` (Playwright, end to end) |

The engine runs in a frame. Out of sight it reads PDFs; in the Takeoff step it is shown with its own
"Bidally takeoff" workspace (Measure, Takeoff, Markup and View tabs only). Guava's `markup-adding` and
`doc-changed` events tie each measurement to the condition in hand and feed the quantities back.

## Tests

`python3 tests/make_fixtures.py`, serve the folder on port 8790, then `node tests/e2e.cjs`; GStudio with two people: start a Studio server on port 37219 and run
`node tests/studio.cjs`. The suite drives
the app in Chromium with real clicks on the drawings and writes `tests/output/TEST-REPORT.md`. It uses its own
test key pair in place of the real licence key (the private key is never in the repository).

## Not in this version

See `docs/FEATURES.md` for the full list. In short: one computer per install for bids and estimates (drawings
are shared live through GStudio, but there is no shared team database yet), invitations go out by email -
from Outlook when connected - (no bidder portal yet), prices come from your own library and CSV price files
(no live market feed), and no BuildingConnected connection yet.

Copyright (c) 2020-2026 A2Z Millwork Design LLC. Third-party notices: `engine/THIRD-PARTY-NOTICES.txt`.
