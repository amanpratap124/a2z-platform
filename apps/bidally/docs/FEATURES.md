# Bidally v1 - features against the reference products

The brief: "all the best-in-class features of Procore, STACK and zzTakeoff" for GCs, subs and specialty
contractors. Procore is mostly a project-execution platform, so the comparison here is with its
**preconstruction** products (Bid Management, Estimating, Prequalification). "STACK" is read as STACK
Construction Technologies (takeoff and estimating), not stack.ai (an AI agent builder).

Status: **Built** = in v1 and covered by the end-to-end tests · **Partial** = there, with a stated limit ·
**Next** = not in v1.

## Bid management (Procore Bid Management, STACK bid calendar)

| Feature | Status | In Bidally |
| --- | --- | --- |
| Bid pipeline / bid board | Built | Board with drag-and-drop between statuses, list view, filters, archive |
| Bid calendar | Built | Home calendar of bid due dates, job walks and RFI deadlines; .ics export per bid |
| Bid dates from the invitation | Built | Read from the ITB / instructions to bidders and offered as one-click suggestion |
| Go / no-go | Built | Seven weighted criteria, score and decision |
| Bid checklist, notes, activity log | Built | Per bid, with who and when |
| Win/loss tracking and analytics | Built | Result, amount, reason; win rate by sector, reasons lost |
| Bid packages by trade | Built | From the bid's trades in one click, or by hand |
| Bid invitations | Partial | Invitation email written and opened in the email app (BCC), with scope, dates and documents; no sending server |
| Bidder coverage tracking | Built | Invited / viewed / will bid / declined / quote in / no response, follow-up notes |
| Bid leveling | Built | Scope checklist, included / excluded per bidder, plugs, adjustments, leveled totals, low highlighted |
| Bid scope from the estimate | Partial | Selected quote carried into the estimate; package scope written by hand |
| Bidder portal (subs download docs, upload quotes) | Next | Needs a server |
| Bid board imports (BuildingConnected, PlanHub, ConstructConnect) | Next | Source recorded per bid; no connector |

## Prequalification and vendor compliance (Procore Prequalification)

| Feature | Status | In Bidally |
| --- | --- | --- |
| Vendor directory with trades, regions, contacts, diversity certificates | Built | CSV import / export |
| Prequalification questionnaire and approval limit | Built | Years, revenue, bonding, EMR, largest project, approval |
| Insurance certificates read automatically | Built | ACORD 25: expiry, GL / auto / umbrella limits, WC; files the other policies too |
| Requirements and compliance score | Built | Company requirements (limits, EMR), score per vendor, warnings before inviting or selecting |
| Expiry alerts | Built | Expired and expiring in 30 days on Home; "Request documents" email |
| Block a vendor, ratings, bid history and hit rate | Built | |
| Vendor self-service onboarding form | Next | Needs a server |

## Takeoff (STACK, zzTakeoff, Procore Takeoff)

| Feature | Status | In Bidally |
| --- | --- | --- |
| Linear, area, count, volume, typed quantities | Built | Guava engine tools, tagged by condition |
| One-click room area, dynamic fill, cutouts | Built | Guava room detection and fill |
| Auto-count of a symbol | Built | VisualSearch: box one symbol, every match counted |
| Conditions with colour, height (wall area), depth | Built | |
| Takeoff templates by trade | Built | 17 trades of ready-made conditions, each priced from the library |
| Conditions suggested from the specs | Built | Spec sections mapped to trades |
| Automatic sheet numbers and titles | Built | Read from the title blocks (zzTakeoff's AI page naming) |
| Automatic scale | Built | Read from the title blocks and set before the first measurement |
| Snapping, calibration, precision | Built | Guava's snaps, calibrate, 1/128" precision |
| Quantities by sheet, export | Built | CSV and Excel |
| Takeoff saved inside the PDF | Built | Opens with every measurement in Guava PDF, Bluebeam or Acrobat |
| Revision overlay / carry takeoff to a new issue | Built | Pixel compare, changes boxed, measurements carried and flagged "Check" |
| Real-time multi-user takeoff | Built | GStudio: start or join from the bid header; conditions, measurements, looks, cursors and chat shared live; hosted on a Studio server or this computer |
| Full-sheet AI auto-takeoff (all walls / rooms at once) | Next | One-click room and auto-count today |

## Estimating (STACK, Procore Estimating)

| Feature | Status | In Bidally |
| --- | --- | --- |
| Worksheet estimate by CSI division | Built | Inline editing |
| Items and assemblies with formulas | Built | Assembly parts per unit, formulas with H (height) and D (depth) |
| Live link to takeoff | Built | Re-measure and the estimate re-prices |
| Quantity formulas (Formulation tab) | Built | Per line: Q, A, L, P, H, D, W, N with + - * / ( ), inches/feet, round/ceil/min/max; presets for edges, backsplash, overage, sheets; extra lines (edge, backsplash) from one measurement |
| Labor hours and rate, material, equipment, subcontract, waste | Built | |
| Markups: tax, escalation, contingency, overhead, profit, insurance, bond | Built | Defaults in Settings, per estimate |
| Alternates and allowances | Built | Priced with the same markups |
| Versions, lock as submitted, compare | Built | Line-by-line differences with totals |
| Cost library for all trades | Partial | 105 items and 8 assemblies across 21 CSI divisions as indicative starter rates; replace with your own (CSV price files, escalation by division) |
| Live market price feeds | Next | Price files instead |
| Excel export | Built | Estimate, summary, by division |
| Push to accounting | Built | QuickBooks Online estimate from the bid (one line per division, total = bid), on Won if chosen; QuickBooks Desktop IIF |
| ERP / project budget | Next | Excel and CSV |

## Documents and revisions (Procore Documents, STACK plan management)

| Feature | Status | In Bidally |
| --- | --- | --- |
| Folders, automatic filing by document type | Built | |
| Versions per file | Built | Same name = new version |
| Sheet register (current / superseded) | Built | |
| Full-text search across every page | Built | Ctrl+K, and search inside a file |
| Spec sections listed | Built | CSI codes and titles, linked to pages |
| Contract risk review | Built | Rules for 11 clause types with tips; not legal advice |
| Addendum items listed | Built | |
| Spec book split into sections as files | Next | |

## Proposals

| Feature | Status | In Bidally |
| --- | --- | --- |
| Proposal from the estimate | Built | Scope by rules, or by the AI service |
| Themes and logo | Built | Classic, Modern, Bold |
| Lump sum / by division / by line | Built | |
| Alternates, clarifications, exclusions incl. subs' exclusions, basis documents | Built | |
| Versions, sent / accepted | Built | Sending locks the estimate version |
| PDF and Word | Built | PDF from the desktop app directly; print to PDF in a browser |
| E-signature | Next | Signature block printed |

## AI

| Feature | Status | In Bidally |
| --- | --- | --- |
| Background processing of every file | Built | Job queue, survives restarts |
| Summaries and scope notes | Built with a service | Claude / ChatGPT / Gemini / local |
| Ask questions about a bid | Built with a service | Answers name the document and page |
| Bid health check | Built | 17 checks across dates, takeoff, estimate, quotes, compliance, revisions, contract |
| Proposal writing | Built | Rules always; AI wording when connected |

## Platform

| Feature | Status | In Bidally |
| --- | --- | --- |
| Windows and Mac desktop apps, browser | Built | Electron 33, same as Guava PDF |
| Licensing | Built | The Guava licence (signed keys, computer binding, revocation) |
| Backup and restore | Built | One file |
| Live collaboration on drawings | Built | GStudio sessions (see Takeoff) |
| Outlook (Microsoft 365) | Built | Send invitations, proposals, document requests from the mailbox; bid invitation email > new bid; calendar |
| Microsoft Teams | Built | Bid events posted to a channel (Workflows webhook); share a bid |
| SharePoint | Built | Bid folder per bid synced (changes only); import files |
| QuickBooks Online / Desktop | Built | Estimates, vendors both ways, IIF and CSV files |
| Team database, users and roles | Next | Bids and estimates are stored per computer; the record layout is ready for a shared database |
| Mobile | Next | |
