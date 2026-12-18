# Bidally - test report

2026-11-25 23:43 UTC  ·  Chromium (Playwright)  ·  **53 of 53 passed**

## Licence

| | Test | Result |
|---|---|---|
| PASS | Without a licence the sign-in screen is shown | device 605E-F4F5-0E3C-4F0B |
| PASS | A wrong key is refused; the Guava licence signs in | engine started |
| PASS | The licence is remembered across a restart; the engine signs in with it too | estimator@a2zmillwork.com |

## Home

| | Test | Result |
|---|---|---|
| PASS | Home shows KPIs, calendar, suggestions, compliance and activity | 113 cost library items seeded |

## Bids

| | Test | Result |
|---|---|---|
| PASS | New bid form creates a numbered bid with a checklist | B-2026-001, 3 trades, 13 checklist items |
| PASS | Overview: health check, go/no-go scoring, checklist, notes | go/no-go 48 (Review) |
| PASS | Board drag-and-drop changes status; Won records the result and the win rate | won at $187,500; win rate 100% |

## Documents

| | Test | Result |
|---|---|---|
| PASS | Upload through the Documents step (file picker) and the background AI reads it | ITB - Riverside Medical.pdf: itb -> Bid forms |
| PASS | Dates found in the invitation are offered and applied in one click | Bid due Dec 10, 2026, 2:00 PM · Job walk Dec 2, 2026, 10:00 AM · RFIs due Dec 4, 2026, 5:00 PM |
| PASS | Drawings, specs and the contract are read, sorted and filed | sheets A-101 FLOOR PLAN, A-201 INTERIOR ELEVATIONS, A-501 MILLWORK DETAILS; scale 1/4" = 1'-0"; 06 41 00, 09 21 16, 09 51 13, 09 65 13; 6 contract risks |
| PASS | Folders, sheet register and the document view with facts and page preview | 6 clauses flagged with tips |
| PASS | Spec sections become trade suggestions; applying them adds trades | Millwork & Casework, Drywall & Framing, Acoustical Ceilings, Flooring |

## Takeoff

| | Test | Result |
|---|---|---|
| PASS | The drawing opens in the engine with the scale already set from the title block | scales 1/4" = 1'-0" \| 1/4" = 1'-0" \| 1/4" = 1'-0" |
| PASS | Conditions from templates and the spec suggestions, priced from the library | Partition A - 3-5/8" MS + GWB both sides; ACT ceiling 2x2; Base cabinets (PLAM); Door opening - single |
| PASS | Linear: a partition measured with polylength clicks (22 LF, 220 SF of wall at 10 ft) | 22.00 LF, 220 SF wall |
| PASS | Area: four corners of the conference room (160 SF) and one-click room on the office (120 SF) | 280.0 SF from 2 measurements |
| PASS | Count: three door openings; linear casework run | doors 3 EA, casework 8.00 LF |
| PASS | Properties panel: a condition's colour, line thickness, style and opacity restyle all its measurements | 1 measurement(s) now 6 pt dashed blue; the tool draws the same |
| PASS | Properties panel: selected markups on the drawing (thickness slider, preset, opacity, condition) | 2 areas: 4.5 pt by slider, 3 pt preset, 70% opacity; undo works |
| PASS | Properties panel: changing the sheet scale re-measures the takeoff | 1/4" -> 1/8": 22.0 LF -> 44.0 LF, and back |
| PASS | Every measurement is tagged with its condition and coloured; the takeoff is saved inside the PDF | 7 measurements written into the PDF, groups: Partition A - 3-5/8" MS + GWB both sides, ACT ceiling 2x2, Door opening - single, Base cabinets (PLAM) |
| PASS | Quantities by sheet (CSV and Excel) | takeoff.xlsx 3816 bytes |

## Estimate

| | Test | Result |
|---|---|---|
| PASS | Start the estimate: conditions become linked lines priced from items and assemblies | 13 linked lines, studs 220.0 SF = $646.80, total $16028.88 |
| PASS | Editing costs and markups re-prices live; alternates priced with the same markups | total 16029 -> 16757; alternate 2328 |
| PASS | Lines from the cost library picker; Excel export | estimate.xlsx 18117 bytes (Estimate, Summary, By division) |
| PASS | Formulation: a countertop taken off as its top surface also prices its edges and backsplash | top 16.67 SF x 1.10 = 18.33 SF; edge 12.17 LF = $292.01; backsplash 2.67 SF = $234.68 |

## Vendors

| | Test | Result |
|---|---|---|
| PASS | New vendors; an insurance certificate is read (expiry, limits) and scored | expires 2027-01-15, GL 1000000; compliance 60% (W-9 and safety missing) |
| PASS | Prequalification form adds the EMR record; compliance score goes up | EMR 0.86 recorded; compliance 80% (W-9 still missing) |
| PASS | A second vendor with full documents; certificate expiring soon shows on Home; CSV import | Capital Interiors 100% (GL expiring in 12 days, on Home); 2 vendors imported from CSV |

## Subs & quotes

| | Test | Result |
|---|---|---|
| PASS | Packages from the bid trades; invite with compliance shown | 4 packages; 3 invited (non-compliant warned) |
| PASS | A quote PDF is read (total, exclusions) into the package; a second quote by hand | $48750 with 4 exclusions read |
| PASS | Leveling adds plugs for excluded scope; the selected quote is carried into the estimate | Summit $48,750 + $3,900 plug = $52,650; Capital $51,200 is low and carried: "Drywall & Framing - Capital Interiors (leveled)" |

## Proposal

| | Test | Result |
|---|---|---|
| PASS | Built from the estimate: scope written by rules, sub exclusions carried, three themes | 18 inclusions, 9 exclusions, $85,394 |
| PASS | PDF (rendered from the same page) and Word export | proposal.pdf 85969 bytes, proposal.docx 12674 bytes |
| PASS | Mark as sent locks the proposal and its estimate version and submits the bid | {"p":"sent","e":"submitted","b":"submitted"} |

## Revisions

| | Test | Result |
|---|---|---|
| PASS | Addendum drawings: replaced sheets matched by number, changes found by pixel compare | A-101: 3 changed areas; A-201 unchanged; A-501 still current; 5 conditions affected |
| PASS | Takeoff carried to the new sheets; measurements on changed areas flagged "Check" | 8 measurements now on the addendum sheets, 2 flagged to check, 8 old ones retired |
| PASS | A new estimate version from the revision; versions compared line by line | v1 $85,394 -> v2 $85,483 (1 lines differ) |

## Search

| | Test | Result |
|---|---|---|
| PASS | Ctrl+K finds bids, sheets and words inside documents | full-text and sheet hits |

## AI

| | Test | Result |
|---|---|---|
| PASS | With an AI service set up (answers simulated): summaries, scope writing and questions | 3 requests; summary, scope (3 items) and answer: "Bids are due December 10, 2026 at 2:00 PM (ITB - Riverside Medical.pdf, page 1)." |
| PASS | Bid health check finds real issues; the AI drawer lists the background work | 7 checks: 2 measurements on revised sheets need checking. \| No quotes yet for "Millwork & Casework". \| Only 2 quotes for "Drywall & Framing" (aim for 3).; 6 jobs listed |

## Data

| | Test | Result |
|---|---|---|
| PASS | Everything survives closing and reopening the app (files, takeoff, estimate) | records 1,25,6,1,5,16,2,4,4,10,1,113,10,0; 8 measurements reopened in the engine |
| PASS | Backup to one file and restore it | 39878 bytes; records 1,25,6,1,5,16,2,4,4,10,1,113,10,0 |

## Library

| | Test | Result |
|---|---|---|
| PASS | Cost library: search, edit an item, and a price file (CSV) updates and adds items | GWB updated to $0.74/SF, a new item added; library 114 items |

## Settings

| | Test | Result |
|---|---|---|
| PASS | Company, estimating defaults, compliance requirements and AI screens | 6 settings pages |

## Apps

| | Test | Result |
|---|---|---|
| PASS | Apps in the menu: Outlook, Teams, SharePoint and QuickBooks | Outlook, Teams, SharePoint, QuickBooks - none connected |
| PASS | Outlook: sign in with Microsoft 365 (pop-up) and send a test email | signed in as estimator@keystone.test; test email sent |
| PASS | Outlook: a bid-invitation email becomes a bid (files added and read, dates found) | bid made with 1 file (inline logo skipped); job walk 2026-12-09T10:00 |
| PASS | Outlook: bid dates on the calendar (sent again = updated, not duplicated) | 2 events (Bid due, Job walk); updated in place the second time |
| PASS | Outlook: sub invitations and the proposal (file attached) sent from the mailbox | invitation to 2 subs (Bcc); proposal "Proposal B-2026-001-P1 - Riverside Medical Office TI" with Riverside Medical Office TI - Proposal B-2026-001-P1 v1.docx |
| PASS | SharePoint: pick a site and library; bid files synced (only changes) and imported | 8 files to Bidally/B-2026-001 Riverside Medical Office TI/...; re-sync copied nothing; 1 file imported |
| PASS | Teams: channel webhook, test card, bid events posted automatically, share by hand | 3 cards posted (test, status change, shared by hand) |
| PASS | QuickBooks: connect; a bid's estimate becomes a QuickBooks estimate that adds up; vendors synced; IIF | 5 division lines = 105040.36 (bid total); 4 vendors sent, 1 imported; IIF balances |
