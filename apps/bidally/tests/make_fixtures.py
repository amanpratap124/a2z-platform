# Builds a realistic bid package for the Bidally end-to-end tests (tests/fixtures/):
#   ITB - Riverside Medical.pdf          invitation to bid with due date, pre-bid meeting, RFI deadline
#   Riverside CD Set.pdf                 3 sheets, 36x24, title blocks, 1/4" = 1'-0" plans
#   Riverside Addendum 1 Drawings.pdf    A-101 revised (new wall + renamed room), A-201 unchanged
#   Project Manual - Specs.pdf           CSI sections 06 41 00, 09 21 16, 09 51 13, 09 65 13
#   Subcontract Agreement.pdf            risky clauses (pay-if-paid, LDs, no damages for delay...)
#   Quote - Summit Drywall.pdf           a sub's quote with total and exclusions
#   COI - Summit Drywall.pdf             ACORD-25-like certificate with limits and dates
import os
from reportlab.pdfgen import canvas
from reportlab.lib.units import inch
from reportlab.lib.pagesizes import letter
OUT = os.path.join(os.path.dirname(__file__), 'fixtures')
os.makedirs(OUT, exist_ok=True)

def text_pages(name, pages, size=letter):
    c = canvas.Canvas(os.path.join(OUT, name), pagesize=size)
    for lines in pages:
        y = size[1] - 72
        for ln in lines:
            bold = ln.startswith('**')
            t = ln.strip('*')
            c.setFont('Helvetica-Bold' if bold else 'Helvetica', 12 if bold else 10)
            c.drawString(72, y, t)
            y -= 16 if bold else 13.5
        c.showPage()
    c.save()

text_pages('ITB - Riverside Medical.pdf', [[
    '**INVITATION TO BID', '', 'Project: Riverside Medical Office Building - Tenant Improvement', 'Owner: Riverside Health Partners', 'General Contractor: Keystone Builders Inc.',
    'Location: 4100 Riverside Drive, Austin, TX 78746', '',
    'Keystone Builders invites your firm to submit a proposal for the trades listed below.', '',
    '**Schedule', 'Pre-bid meeting and job walk: December 2, 2026 at 10:00 AM at the project site.', 'Questions and RFIs are due no later than December 4, 2026 at 5:00 PM.',
    'Bids are due December 10, 2026 at 2:00 PM. Late bids will not be accepted.', 'Anticipated construction start: January 18, 2027.', '',
    '**Trades', '- Architectural woodwork and casework (Section 06 41 00)', '- Gypsum board assemblies (Section 09 21 16)', '- Acoustical ceilings (Section 09 51 13)', '- Resilient base (Section 09 65 13)', '',
    '**Bid documents', 'Drawings: Riverside CD Set (A-101, A-201, A-501). Project manual dated November 20, 2026.',
    'Bonds: bidders must be able to provide payment and performance bonds.', 'Insurance: GL $1,000,000 per occurrence / $2,000,000 aggregate.',
]])
text_pages('Project Manual - Specs.pdf', [
    ['**SECTION 06 41 00 - ARCHITECTURAL WOOD CASEWORK', '', 'PART 1 GENERAL', '1.1 SUMMARY', 'A. Section includes plastic-laminate-faced casework, countertops and shelving.',
     '1.2 QUALITY ASSURANCE', 'A. Fabricator: AWI Quality Certification Program accredited. Custom grade per AWS.', 'PART 2 PRODUCTS', 'A. Countertops: high pressure decorative laminate, 3/4" substrate.',
     'B. Cabinet hardware: BHMA A156.9, 110 degree hinges, wire pulls 4" o.c.', 'PART 3 EXECUTION', 'A. Install level and plumb to a tolerance of 1/8" in 96".'],
    ['**SECTION 09 21 16 - GYPSUM BOARD ASSEMBLIES', '', 'PART 1 GENERAL', 'A. Section includes interior partitions, furring and gypsum board ceilings.', 'PART 2 PRODUCTS',
     'A. Steel studs: 3-5/8" 20 gauge at 16" o.c.', 'B. Gypsum board: 5/8" Type X.', 'C. Finish: Level 4 typical, Level 5 at lobby.', 'PART 3 EXECUTION', 'A. Extend partitions to deck where indicated.'],
    ['**SECTION 09 51 13 - ACOUSTICAL PANEL CEILINGS', '', 'PART 1 GENERAL', 'A. 2x2 lay-in panels, 15/16" exposed grid.', '',
     '**SECTION 09 65 13 - RESILIENT BASE AND ACCESSORIES', '', 'PART 1 GENERAL', 'A. 4" rubber base, coved at resilient flooring, straight at carpet.'],
])
text_pages('Subcontract Agreement.pdf', [[
    '**SUBCONTRACT AGREEMENT', 'This Agreement between Keystone Builders Inc. (Contractor) and Subcontractor.', '',
    '4.2 Payment. Receipt of payment by Contractor from Owner is a condition precedent to payment to Subcontractor; pay-if-paid applies.',
    '4.3 Retainage. Contractor shall retain ten percent retainage of 10% from each progress payment until final completion.',
    '6.1 Schedule. Subcontractor shall pay liquidated damages of $1,500 per calendar day for late completion.',
    '6.4 Delays. Subcontractor agrees to no damages for delay; an extension of time shall be its sole remedy.',
    '9.1 Indemnity. To the fullest extent permitted by law, Subcontractor shall indemnify and hold harmless Contractor from any and all claims.',
    '10.2 Claims. Subcontractor must give written notice of any claim within 7 (seven) calendar days after the event giving rise to the claim.',
    '12.1 Termination for convenience. Contractor may terminate this Agreement for convenience at any time.',
    '14.1 Warranty. Subcontractor warrants its work for two (2) years from substantial completion.',
]])
text_pages('Quote - Summit Drywall.pdf', [[
    'Summit Drywall & Acoustics LLC', '1200 Industrial Blvd, Round Rock, TX', '', '**QUOTATION', 'Project: Riverside Medical Office TI', 'Date: 11/28/2026', '',
    'Scope of work', '- Metal stud framing and 5/8" gypsum board per plans', '- Level 4 finish, Level 5 at lobby', '- Acoustical ceilings 2x2 grid', '',
    'Exclusions', '- Permits and fees', '- Fire-rated sealants and firestopping', '- Painting', '- After-hours work', '',
    'Total price: $48,750.00', 'This quote is valid for 30 days.',
]])
text_pages('COI - Summit Drywall.pdf', [[
    '**CERTIFICATE OF LIABILITY INSURANCE', 'ACORD 25 (2016/03)   DATE (MM/DD/YYYY) 01/10/2026', 'INSURED: Summit Drywall & Acoustics LLC', '',
    'COMMERCIAL GENERAL LIABILITY   POLICY EFF 01/15/2026   POLICY EXP 01/15/2027', 'EACH OCCURRENCE $ 1,000,000', 'GENERAL AGGREGATE $ 2,000,000',
    'AUTOMOBILE LIABILITY   01/15/2026   01/15/2027', 'COMBINED SINGLE LIMIT (Ea accident) $ 1,000,000',
    'UMBRELLA LIAB OCCUR   01/15/2026   01/15/2027', 'EACH OCCURRENCE $ 5,000,000',
    'WORKERS COMPENSATION AND EMPLOYERS LIABILITY   PER STATUTE   01/15/2026   01/15/2027',
    'CERTIFICATE HOLDER: A2Z Millwork Design LLC',
]])

# ---- drawings: 36 x 24 sheets with title blocks
W, H = 36 * inch, 24 * inch
S = 18.0      # 1/4" = 1'-0"
def title_block(c, num, title, rev=''):
    c.setLineWidth(2); c.rect(36, 36, W - 72, H - 72)
    x0 = W - 36 - 3.2 * inch
    c.rect(x0, 36, 3.2 * inch, H - 72)
    c.setFont('Helvetica-Bold', 14); c.drawString(x0 + 12, H - 80, 'KEYSTONE ARCHITECTS')
    c.setFont('Helvetica', 10); c.drawString(x0 + 12, H - 100, 'RIVERSIDE MEDICAL OFFICE TI'); c.drawString(x0 + 12, H - 114, '4100 Riverside Drive, Austin TX')
    if rev: c.drawString(x0 + 12, 230, 'REVISION: ' + rev)
    c.setFont('Helvetica', 9); c.drawString(x0 + 12, 200, 'SCALE: 1/4" = 1\'-0"')
    c.setFont('Helvetica-Bold', 12); c.drawString(x0 + 12, 160, title)
    c.setFont('Helvetica', 8); c.drawString(x0 + 12, 120, 'SHEET NO.')
    c.setFont('Helvetica-Bold', 30); c.drawString(x0 + 12, 70, num)

def plan(c, v2=False):
    OX, OY = 4 * inch, 5 * inch
    X = lambda f: OX + f * S; Y = lambda f: OY + f * S
    c.setLineWidth(1.4)
    # rooms 12x10 office, 16x10 conference, 10x10 storage; walls as rectangles
    for (x0, y0, x1, y1, name, num) in [(0, 0, 12, 10, 'OFFICE', '101'), (12.5, 0, 28.5, 10, 'CONFERENCE', '102'), (29, 0, 39, 10, 'STORAGE' if not v2 else 'IT CLOSET', '103')]:
        c.rect(X(x0), Y(y0), (x1 - x0) * S, (y1 - y0) * S)
        c.setFont('Helvetica-Bold', 9); c.drawCentredString((X(x0) + X(x1)) / 2, (Y(y0) + Y(y1)) / 2, name)
        c.setFont('Helvetica', 8); c.drawCentredString((X(x0) + X(x1)) / 2, (Y(y0) + Y(y1)) / 2 - 11, num)
    c.rect(X(-0.67), Y(-6.17), 40.34 * S, 16.84 * S)
    # casework runs (dashed uppers)
    c.setDash(4, 3); c.rect(X(0.5), Y(8), 8 * S, 2 * S); c.setDash()
    if v2:
        c.line(X(20), Y(0), X(20), Y(10))     # a new partition in the conference room
    c.setFont('Helvetica-Bold', 11); c.drawString(X(0), Y(-9), '1  FLOOR PLAN'); c.setFont('Helvetica', 8); c.drawString(X(0), Y(-10), 'SCALE: 1/4" = 1\'-0"')

def elev(c):
    OX, OY = 4 * inch, 8 * inch
    c.setLineWidth(1.2)
    c.rect(OX, OY, 12 * S, 9 * S); c.rect(OX, OY, 12 * S, 3 * S); c.rect(OX, OY + 6 * S, 12 * S, 2.5 * S)
    for i in range(1, 6): c.line(OX + i * 2 * S, OY, OX + i * 2 * S, OY + 3 * S)
    c.setFont('Helvetica-Bold', 11); c.drawString(OX, OY - 30, '2  OFFICE 101 - NORTH ELEVATION'); c.setFont('Helvetica', 8); c.drawString(OX, OY - 42, 'SCALE: 1/2" = 1\'-0"')

def detail(c):
    OX, OY = 4 * inch, 8 * inch
    c.rect(OX, OY, 200, 300); c.line(OX, OY + 280, OX + 200, OY + 280); c.circle(OX + 100, OY + 150, 30)
    c.setFont('Helvetica-Bold', 11); c.drawString(OX, OY - 30, '5  BASE CABINET SECTION'); c.setFont('Helvetica', 8); c.drawString(OX, OY - 42, 'SCALE: 3" = 1\'-0"')

def drawing_set(name, v2=False, sheets=('A-101', 'A-201', 'A-501')):
    c = canvas.Canvas(os.path.join(OUT, name), pagesize=(W, H))
    for num in sheets:
        if num == 'A-101': plan(c, v2); title_block(c, num, 'FLOOR PLAN', 'ADDENDUM 1' if v2 else '')
        if num == 'A-201': elev(c); title_block(c, num, 'INTERIOR ELEVATIONS')
        if num == 'A-501': detail(c); title_block(c, num, 'MILLWORK DETAILS')
        c.showPage()
    c.save()
drawing_set('Riverside CD Set.pdf')
drawing_set('Riverside Addendum 1 Drawings.pdf', v2=True, sheets=('A-101', 'A-201'))
print('fixtures written to', OUT)

# ---- spreadsheets: a vendor list and a price file (as exported from Excel)
with open(os.path.join(OUT, 'vendors.csv'), 'w') as f:
    f.write('Company,Trade,Contact,Email,Phone,Region\nLone Star Millwork,Millwork & Casework,Ana Diaz,ana@lonestar.example,512-555-0101,Austin\nHill Country Ceilings,Acoustical Ceilings;Drywall & Framing,Ray Cole,ray@hcc.example,512-555-0102,San Marcos\n')
with open(os.path.join(OUT, 'prices.csv'), 'w') as f:
    f.write('code,name,unit,division,material,labor_hours,equipment,subcontract,waste_pct\n09-2900-01,Gypsum board 5/8" Type X (per side),SF,09,0.74,0.016,0,0,10\n06-4100-09,Laminate wardrobe unit,EA,06,1450,6,0,0,0\n')
print('csv fixtures written')
