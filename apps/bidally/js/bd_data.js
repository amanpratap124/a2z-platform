/* Bidally - reference data: CSI divisions, trades, statuses, folders, compliance rules, takeoff
 * templates, the starting cost library and proposal wording.
 *
 * The starting cost library holds INDICATIVE unit rates (US national averages, 2026, open shop) so a
 * new company can price a first estimate on day one. They are not quotes and not RSMeans data:
 * every company replaces them with its own costs (Library > Import CSV) and with real quotes. */
(function () {
  'use strict';
  const BD = window.BD;
  const D = BD.ref = {};

  D.DIVISIONS = [
    ['01', 'General Requirements'], ['02', 'Existing Conditions'], ['03', 'Concrete'], ['04', 'Masonry'], ['05', 'Metals'],
    ['06', 'Wood, Plastics & Composites'], ['07', 'Thermal & Moisture Protection'], ['08', 'Openings'], ['09', 'Finishes'],
    ['10', 'Specialties'], ['11', 'Equipment'], ['12', 'Furnishings'], ['13', 'Special Construction'], ['14', 'Conveying Equipment'],
    ['21', 'Fire Suppression'], ['22', 'Plumbing'], ['23', 'HVAC'], ['25', 'Integrated Automation'], ['26', 'Electrical'],
    ['27', 'Communications'], ['28', 'Electronic Safety & Security'], ['31', 'Earthwork'], ['32', 'Exterior Improvements'], ['33', 'Utilities'],
  ];
  D.divName = code => { const d = D.DIVISIONS.find(x => x[0] === String(code).slice(0, 2)); return d ? d[1] : 'Other'; };
  D.TRADES = ['General', 'Demolition', 'Concrete', 'Masonry', 'Structural Steel', 'Misc. Metals', 'Rough Carpentry', 'Millwork & Casework', 'Roofing', 'Waterproofing',
    'Insulation', 'Doors, Frames & Hardware', 'Glazing & Storefront', 'Drywall & Framing', 'Acoustical Ceilings', 'Flooring', 'Tile & Stone', 'Painting',
    'Specialties', 'Equipment', 'Window Treatments', 'Fire Protection', 'Plumbing', 'HVAC', 'Electrical', 'Low Voltage', 'Fire Alarm', 'Earthwork', 'Site Paving', 'Landscaping', 'Site Utilities'];
  D.TRADE_DIV = { 'General': '01', 'Demolition': '02', 'Concrete': '03', 'Masonry': '04', 'Structural Steel': '05', 'Misc. Metals': '05', 'Rough Carpentry': '06', 'Millwork & Casework': '06',
    'Roofing': '07', 'Waterproofing': '07', 'Insulation': '07', 'Doors, Frames & Hardware': '08', 'Glazing & Storefront': '08', 'Drywall & Framing': '09', 'Acoustical Ceilings': '09',
    'Flooring': '09', 'Tile & Stone': '09', 'Painting': '09', 'Specialties': '10', 'Equipment': '11', 'Window Treatments': '12', 'Fire Protection': '21', 'Plumbing': '22', 'HVAC': '23',
    'Electrical': '26', 'Low Voltage': '27', 'Fire Alarm': '28', 'Earthwork': '31', 'Site Paving': '32', 'Landscaping': '32', 'Site Utilities': '33' };

  D.ROLES = [['gc', 'General contractor'], ['sub', 'Subcontractor'], ['specialty', 'Specialty contractor'], ['supplier', 'Supplier / manufacturer']];
  D.STATUSES = [
    { id: 'invited', label: 'Invited', tone: 'grey' }, { id: 'reviewing', label: 'Reviewing', tone: 'blue' }, { id: 'bidding', label: 'Estimating', tone: 'amber' },
    { id: 'submitted', label: 'Submitted', tone: 'violet' }, { id: 'won', label: 'Won', tone: 'green' }, { id: 'lost', label: 'Lost', tone: 'red' }, { id: 'nobid', label: 'No bid', tone: 'muted' },
  ];
  D.status = id => D.STATUSES.find(s => s.id === id) || D.STATUSES[0];
  D.OPEN = ['invited', 'reviewing', 'bidding'];
  D.SECTORS = ['Commercial office', 'Retail', 'Healthcare', 'Education', 'Hospitality', 'Multifamily', 'Single family', 'Industrial', 'Civic / government', 'Religious', 'Mixed use', 'Other'];
  D.SOURCES = ['Direct invitation', 'BuildingConnected', 'Procore', 'PlanHub', 'ConstructConnect', 'Dodge', 'Email', 'Public bid', 'Referral', 'Other'];

  D.FOLDERS = ['Drawings', 'Specifications', 'Addenda', 'Bid forms', 'Contract', 'Quotes', 'Photos & site', 'Correspondence', 'Proposals', 'Other'];

  // ---- go / no-go: weights add up to 100; each criterion scored 1 (poor) to 5 (excellent)
  D.GONOGO = [
    { id: 'client', label: 'Client relationship & payment history', w: 20 },
    { id: 'fit', label: 'Fits our trades, size and capacity', w: 20 },
    { id: 'margin', label: 'Margin potential', w: 20 },
    { id: 'competition', label: 'Competition (fewer bidders = higher)', w: 10 },
    { id: 'schedule', label: 'Schedule & bid time are workable', w: 10 },
    { id: 'risk', label: 'Contract & site risk (low risk = higher)', w: 10 },
    { id: 'strategic', label: 'Strategic value (new client, market, repeat work)', w: 10 },
  ];

  // ---- the standard bid checklist
  D.CHECKLIST = ['Review invitation and bid form', 'Download all documents and addenda', 'Attend job walk / pre-bid meeting', 'Read specifications for our scope',
    'Send RFIs before the RFI deadline', 'Complete takeoff', 'Invite subs / suppliers and collect quotes', 'Level quotes', 'Finish estimate and markups',
    'Management review', 'Prepare proposal / bid form', 'Acknowledge all addenda', 'Submit bid'];

  // ---- vendor compliance
  D.COMPLIANCE_TYPES = [
    { id: 'coi_gl', label: 'COI - General liability', insurance: true },
    { id: 'coi_auto', label: 'COI - Auto liability', insurance: true },
    { id: 'coi_wc', label: "COI - Workers' compensation", insurance: true },
    { id: 'coi_umb', label: 'COI - Umbrella / excess', insurance: true },
    { id: 'w9', label: 'W-9' },
    { id: 'license', label: 'Contractor license' },
    { id: 'bond', label: 'Bonding capacity letter' },
    { id: 'safety', label: 'Safety record (EMR / OSHA 300)' },
    { id: 'prequal', label: 'Prequalification form' },
    { id: 'diversity', label: 'Diversity certificate (MBE/WBE/DBE...)' },
    { id: 'other', label: 'Other' },
  ];
  D.compType = id => D.COMPLIANCE_TYPES.find(t => t.id === id) || { id, label: id };
  D.DEFAULT_REQUIREMENTS = [
    { type: 'coi_gl', min: 1000000, label: 'General liability $1M each occurrence' },
    { type: 'coi_auto', min: 1000000, label: 'Auto liability $1M combined single limit' },
    { type: 'coi_wc', min: 0, label: "Workers' compensation (statutory)" },
    { type: 'w9', min: 0, label: 'W-9 on file' },
    { type: 'safety', min: 0, label: 'Safety record (EMR 1.0 or lower)', emrMax: 1.0 },
  ];
  D.DIVERSITY = ['MBE', 'WBE', 'DBE', 'SBE', 'VOSB', 'SDVOSB', 'HUBZone', '8(a)'];

  // ---- takeoff
  D.COND_TYPES = [
    { id: 'linear', label: 'Linear', unit: 'LF', tool: 'm_poly', icon: 'linear' },
    { id: 'area', label: 'Area', unit: 'SF', tool: 'm_area', icon: 'area' },
    { id: 'count', label: 'Count', unit: 'EA', tool: 'm_count', icon: 'count' },
    { id: 'volume', label: 'Volume', unit: 'CY', tool: 'm_volume', icon: 'volume' },
    { id: 'each', label: 'Typed quantity (no drawing)', unit: 'EA', tool: null, icon: 'each' },
  ];
  D.condType = id => D.COND_TYPES.find(t => t.id === id) || D.COND_TYPES[0];
  D.COLORS = ['#e03131', '#1971c2', '#2f9e44', '#f08c00', '#9c36b5', '#0c8599', '#c2255c', '#5c940d', '#e8590c', '#3b5bdb', '#862e9c', '#495057'];
  /** Ready-made conditions by trade: [name, type, extra] (extra: height ft, assembly code, shape). */
  D.COND_TEMPLATES = {
    'Drywall & Framing': [['Partition A - 3-5/8" MS + GWB both sides', 'linear', { height: 10, assembly: 'ASM-PART-A' }], ['Partition B - furring + GWB one side', 'linear', { height: 10, assembly: 'ASM-FURR' }], ['GWB ceiling', 'area', { assembly: 'ASM-GWBCLG' }], ['Soffit / bulkhead', 'linear', { height: 2, item: '09-2216-01' }]],
    'Acoustical Ceilings': [['ACT ceiling 2x2', 'area', { assembly: 'ASM-ACT' }], ['ACT ceiling 2x4', 'area', { item: '09-5113-02' }]],
    'Flooring': [['Carpet tile', 'area', { item: '09-6813-01' }], ['LVT', 'area', { item: '09-6519-01' }], ['Rubber base 4"', 'linear', { item: '09-6513-01' }], ['Sealed concrete', 'area', { item: '09-9600-02' }]],
    'Tile & Stone': [['Floor tile', 'area', { item: '09-3013-01' }], ['Wall tile', 'area', { item: '09-3013-02' }]],
    'Painting': [['Paint walls (2 coats)', 'area', { item: '09-9123-01' }], ['Paint door & frame', 'count', { item: '09-9123-03', shape: 'square' }]],
    'Millwork & Casework': [['Base cabinets (PLAM)', 'linear', { assembly: 'ASM-BASECAB' }], ['Upper cabinets (PLAM)', 'linear', { item: '06-4100-02' }], ['Tall cabinets', 'linear', { item: '06-4100-03' }], ['Quartz countertop', 'area', { item: '06-6100-03', depth: 2.0833 }], ['Wood base 6"', 'linear', { item: '06-2200-01' }], ['Reception desk', 'count', { item: '06-4100-06', shape: 'diamond' }]],
    'Doors, Frames & Hardware': [['Door opening - single', 'count', { assembly: 'ASM-DOOR', shape: 'circle' }], ['Door opening - pair', 'count', { assembly: 'ASM-DOOR2', shape: 'circle' }]],
    'Glazing & Storefront': [['Storefront', 'area', { item: '08-4113-01' }], ['Interior glazing', 'area', { item: '08-8000-01' }]],
    'Concrete': [['Slab on grade 4"', 'area', { assembly: 'ASM-SOG' }], ['Continuous footing', 'volume', { item: '03-3000-02' }], ['Sidewalk 4"', 'area', { item: '32-1313-01' }]],
    'Electrical': [['Duplex receptacle', 'count', { item: '26-2726-01', shape: 'circle' }], ['2x4 LED troffer', 'count', { item: '26-5100-01', shape: 'square' }], ['Downlight', 'count', { item: '26-5100-02', shape: 'dot' }], ['Switch', 'count', { item: '26-2726-02', shape: 'triangle' }]],
    'Plumbing': [['Water closet', 'count', { item: '22-4000-01', shape: 'circle' }], ['Lavatory', 'count', { item: '22-4000-02', shape: 'square' }], ['Domestic water piping', 'linear', { item: '22-1100-01' }]],
    'HVAC': [['Supply diffuser', 'count', { item: '23-3713-01', shape: 'square' }], ['Ductwork run', 'linear', { item: '23-3113-02' }]],
    'Specialties': [['Toilet partition', 'count', { item: '10-2113-01', shape: 'square' }], ['Grab bar', 'count', { item: '10-2800-01', shape: 'cross' }], ['Fire extinguisher cabinet', 'count', { item: '10-4400-01', shape: 'triangle' }]],
    'Roofing': [['TPO roof', 'area', { item: '07-5400-01' }], ['Roof flashing', 'linear', { item: '07-6200-01' }]],
    'Masonry': [['CMU wall 8"', 'linear', { height: 12, item: '04-2200-01' }], ['Brick veneer', 'area', { item: '04-2100-01' }]],
    'Earthwork': [['Excavation', 'volume', { item: '31-2316-01' }], ['Fine grading', 'area', { item: '31-2213-01' }]],
    'Site Paving': [['Asphalt paving', 'area', { item: '32-1216-01' }], ['Concrete curb', 'linear', { item: '32-1613-01' }]],
  };

  // ---- the starting cost library: [code, name, unit, material, labour hours, equipment, subcontract, waste %]
  const I = [
    ['01-3100-01', 'Project supervision (superintendent)', 'WK', 0, 50, 0, 0, 0], ['01-5000-01', 'Temporary toilet', 'MO', 185, 0, 0, 0, 0], ['01-5000-02', 'Dumpster (30 yd) - per pull', 'EA', 650, 0, 0, 0, 0],
    ['01-7400-01', 'Final cleaning', 'SF', 0.08, 0.004, 0, 0, 0], ['01-5000-03', 'Temporary protection', 'SF', 0.25, 0.003, 0, 0, 0],
    ['02-4119-01', 'Selective interior demolition', 'SF', 0, 0.035, 0.25, 0, 0], ['02-4119-02', 'Remove flooring', 'SF', 0, 0.012, 0.05, 0, 0],
    ['03-3000-01', 'Slab on grade 4" concrete (placed & finished)', 'SF', 2.35, 0.028, 0.12, 0, 5], ['03-3000-02', 'Continuous footing concrete', 'CY', 185, 2.2, 14, 0, 5], ['03-2000-01', 'Reinforcing steel', 'LB', 0.95, 0.012, 0, 0, 3],
    ['03-1100-01', 'Formwork - footings', 'SFCA', 2.1, 0.09, 0, 0, 0], ['03-1500-01', 'Vapor retarder 15 mil', 'SF', 0.32, 0.002, 0, 0, 10], ['03-2200-01', 'Welded wire mesh', 'SF', 0.38, 0.004, 0, 0, 10],
    ['04-2200-01', 'CMU wall 8" (grouted @ 32")', 'SF', 4.6, 0.11, 0.3, 0, 5], ['04-2100-01', 'Brick veneer', 'SF', 7.8, 0.17, 0.25, 0, 5],
    ['05-5000-01', 'Misc. steel (fabricated & installed)', 'LB', 2.4, 0.03, 0.1, 0, 0], ['05-5213-01', 'Steel pipe handrail', 'LF', 48, 0.45, 0, 0, 0], ['05-4000-01', 'Cold-formed metal framing (exterior)', 'SF', 3.1, 0.05, 0, 0, 5],
    ['06-1000-01', 'Wood blocking', 'LF', 1.15, 0.035, 0, 0, 10], ['06-1600-01', 'Plywood sheathing 3/4"', 'SF', 1.85, 0.016, 0, 0, 10], ['06-2200-01', 'Wood base 6" (painted)', 'LF', 3.25, 0.05, 0, 0, 10],
    ['06-2200-02', 'Wood crown / trim', 'LF', 4.4, 0.06, 0, 0, 10], ['06-4100-01', 'Base cabinets, plastic laminate', 'LF', 285, 0.75, 0, 0, 0], ['06-4100-02', 'Upper cabinets, plastic laminate', 'LF', 210, 0.6, 0, 0, 0],
    ['06-4100-03', 'Tall cabinets, plastic laminate', 'LF', 520, 1.2, 0, 0, 0], ['06-4100-04', 'Base cabinets, wood veneer', 'LF', 465, 0.8, 0, 0, 0], ['06-4100-05', 'Adjustable shelving', 'LF', 38, 0.25, 0, 0, 0],
    ['06-4100-06', 'Reception desk (custom)', 'EA', 14500, 24, 0, 0, 0], ['06-6100-01', 'Plastic laminate countertop', 'LF', 65, 0.35, 0, 0, 0], ['06-6100-02', 'Solid surface countertop', 'SF', 0, 0, 0, 72, 0],
    ['06-6100-03', 'Quartz countertop (fabricated & installed)', 'SF', 0, 0, 0, 92, 0], ['06-6100-04', 'Backsplash, plastic laminate', 'LF', 18, 0.15, 0, 0, 0], ['06-6100-05', 'Quartz edge profile (eased / polished)', 'LF', 0, 0, 0, 24, 0], ['06-6100-06', 'Quartz backsplash 4"', 'SF', 0, 0, 0, 88, 0], ['06-4200-01', 'Wood wall paneling', 'SF', 32, 0.16, 0, 0, 5],
    ['07-2100-01', 'Batt insulation R-13 (wall)', 'SF', 0.62, 0.006, 0, 0, 5], ['07-2100-02', 'Sound attenuation blanket', 'SF', 0.7, 0.006, 0, 0, 5], ['07-2100-03', 'Rigid insulation 2"', 'SF', 1.6, 0.01, 0, 0, 5],
    ['07-5400-01', 'TPO roofing system', 'SF', 0, 0, 0, 9.5, 0], ['07-6200-01', 'Sheet metal flashing', 'LF', 9, 0.12, 0, 0, 5], ['07-9200-01', 'Joint sealant', 'LF', 0.55, 0.03, 0, 0, 5], ['07-8400-01', 'Firestopping penetration', 'EA', 22, 0.35, 0, 0, 0],
    ['08-1113-01', 'Hollow metal frame 3x7', 'EA', 260, 2.5, 0, 0, 0], ['08-1416-01', 'Solid core wood door 3x7', 'EA', 450, 1.5, 0, 0, 0], ['08-7100-01', 'Door hardware set (commercial)', 'EA', 650, 2, 0, 0, 0],
    ['08-4113-01', 'Aluminum storefront', 'SF', 0, 0, 0, 95, 0], ['08-8000-01', 'Interior glazing / sidelite', 'SF', 0, 0, 0, 65, 0],
    ['09-2216-01', 'Metal stud framing 3-5/8" 20ga @ 16" o.c.', 'SF', 1.1, 0.025, 0, 0, 5], ['09-2216-02', 'Metal furring channel', 'SF', 0.55, 0.018, 0, 0, 5], ['09-2900-01', 'Gypsum board 5/8" Type X (per side)', 'SF', 0.68, 0.017, 0, 0, 10],
    ['09-2900-02', 'Tape & finish Level 4', 'SF', 0.12, 0.015, 0, 0, 0], ['09-2900-03', 'Gypsum board ceiling (incl. framing)', 'SF', 2.3, 0.05, 0, 0, 10], ['09-5113-01', 'Acoustical ceiling 2x2 (grid & tile)', 'SF', 2.2, 0.025, 0, 0, 5],
    ['09-5113-02', 'Acoustical ceiling 2x4 (grid & tile)', 'SF', 1.95, 0.022, 0, 0, 5], ['09-3013-01', 'Ceramic / porcelain floor tile', 'SF', 4.5, 0.09, 0, 0, 10], ['09-3013-02', 'Ceramic wall tile', 'SF', 4.2, 0.1, 0, 0, 10],
    ['09-6813-01', 'Carpet tile', 'SF', 3.5, 0.015, 0, 0, 7], ['09-6519-01', 'Luxury vinyl tile (LVT)', 'SF', 3.75, 0.02, 0, 0, 7], ['09-6513-01', 'Rubber base 4"', 'LF', 1.75, 0.03, 0, 0, 5],
    ['09-9123-01', 'Paint walls - primer + 2 coats', 'SF', 0.25, 0.012, 0, 0, 0], ['09-9123-02', 'Paint ceilings', 'SF', 0.22, 0.014, 0, 0, 0], ['09-9123-03', 'Paint door & frame', 'EA', 28, 1.6, 0, 0, 0],
    ['09-9600-01', 'Epoxy floor coating', 'SF', 2.6, 0.03, 0, 0, 5], ['09-9600-02', 'Sealed concrete', 'SF', 0.35, 0.006, 0.02, 0, 0],
    ['10-2113-01', 'Toilet partition, solid plastic', 'EA', 1250, 3, 0, 0, 0], ['10-2800-01', 'Grab bar 36"', 'EA', 85, 0.75, 0, 0, 0], ['10-2800-02', 'Toilet accessories set (per room)', 'EA', 650, 3, 0, 0, 0],
    ['10-4400-01', 'Fire extinguisher & cabinet', 'EA', 320, 1.5, 0, 0, 0], ['10-1400-01', 'Room signage', 'EA', 65, 0.3, 0, 0, 0], ['10-5113-01', 'Metal lockers (single tier)', 'EA', 340, 0.75, 0, 0, 0],
    ['11-3100-01', 'Residential appliances (allowance)', 'EA', 1800, 2, 0, 0, 0], ['12-2413-01', 'Roller shades', 'SF', 9.5, 0.03, 0, 0, 0], ['12-4813-01', 'Entrance floor mat', 'SF', 38, 0.1, 0, 0, 0],
    ['21-1300-01', 'Wet-pipe sprinkler system', 'SF', 0, 0, 0, 4.25, 0], ['21-1300-02', 'Sprinkler head relocation', 'EA', 0, 0, 0, 185, 0],
    ['22-4000-01', 'Water closet (rough & set)', 'EA', 0, 0, 0, 1850, 0], ['22-4000-02', 'Lavatory (rough & set)', 'EA', 0, 0, 0, 1450, 0], ['22-4000-03', 'Sink (rough & set)', 'EA', 0, 0, 0, 1650, 0],
    ['22-1100-01', 'Domestic water piping (copper 3/4")', 'LF', 9.5, 0.12, 0, 0, 5], ['22-3300-01', 'Electric water heater 50 gal', 'EA', 1350, 4, 0, 0, 0],
    ['23-3713-01', 'Supply diffuser', 'EA', 95, 0.75, 0, 0, 0], ['23-3113-01', 'Galvanized ductwork', 'LB', 4.8, 0.07, 0, 0, 5], ['23-3113-02', 'Ductwork run (12" round)', 'LF', 14, 0.18, 0, 0, 5],
    ['23-0000-01', 'HVAC system (tenant improvement)', 'SF', 0, 0, 0, 22, 0], ['23-7413-01', 'Rooftop unit (per ton)', 'TON', 0, 0, 0, 2400, 0],
    ['26-2726-01', 'Duplex receptacle (box, wire, device)', 'EA', 18, 0.6, 0, 0, 0], ['26-2726-02', 'Light switch (box, wire, device)', 'EA', 16, 0.55, 0, 0, 0], ['26-5100-01', '2x4 LED troffer', 'EA', 145, 1, 0, 0, 0],
    ['26-5100-02', 'LED downlight', 'EA', 95, 0.8, 0, 0, 0], ['26-2416-01', 'Panelboard 225A', 'EA', 3200, 16, 0, 0, 0], ['26-0519-01', 'Conduit & wire (branch, 3/4" EMT)', 'LF', 4.2, 0.08, 0, 0, 5], ['26-0000-01', 'Electrical (tenant improvement)', 'SF', 0, 0, 0, 18, 0],
    ['27-1500-01', 'Data drop (Cat6, terminated)', 'EA', 0, 0, 0, 225, 0], ['28-1300-01', 'Card reader (access control)', 'EA', 0, 0, 0, 1900, 0], ['28-3100-01', 'Fire alarm device', 'EA', 0, 0, 0, 340, 0],
    ['31-2316-01', 'Excavation (machine)', 'CY', 0, 0.02, 6.5, 0, 0], ['31-2323-01', 'Backfill & compaction', 'CY', 14, 0.05, 5, 0, 15], ['31-2213-01', 'Fine grading', 'SF', 0, 0.002, 0.15, 0, 0],
    ['32-1216-01', 'Asphalt paving 3" on base', 'SF', 0, 0, 0, 4.25, 0], ['32-1313-01', 'Concrete sidewalk 4"', 'SF', 0, 0, 0, 8.5, 0], ['32-1613-01', 'Concrete curb', 'LF', 0, 0, 0, 32, 0], ['32-9300-01', 'Landscaping (planting & mulch)', 'SF', 0, 0, 0, 6, 0],
    ['33-1100-01', 'Water line 4" DI', 'LF', 0, 0, 0, 68, 0], ['33-3100-01', 'Sanitary sewer 6" PVC', 'LF', 0, 0, 0, 72, 0], ['33-4100-01', 'Storm drain 12" RCP', 'LF', 0, 0, 0, 95, 0],
  ];
  D.SEED_ITEMS = I.map(r => ({ id: 'it-' + r[0], kind: 'item', code: r[0], name: r[1], unit: r[2], mat: r[3], labHrs: r[4], equip: r[5], sub: r[6], waste: r[7], division: r[0].slice(0, 2), source: 'Indicative starter rate (US avg, 2026)' }));
  /** Assemblies: per unit of the condition, how much of each item (a number, or a formula using H = height in ft, D = depth in ft). */
  D.SEED_ASSEMBLIES = [
    { id: 'as-ASM-PART-A', kind: 'assembly', code: 'ASM-PART-A', name: 'Partition A: 3-5/8" metal studs, 5/8" GWB both sides, L4 finish, insulation, paint', unit: 'LF', division: '09', parts: [['09-2216-01', 'H'], ['09-2900-01', 'H*2'], ['09-2900-02', 'H*2'], ['07-2100-02', 'H'], ['09-9123-01', 'H*2']] },
    { id: 'as-ASM-FURR', kind: 'assembly', code: 'ASM-FURR', name: 'Furring wall: channel, 5/8" GWB one side, L4, paint', unit: 'LF', division: '09', parts: [['09-2216-02', 'H'], ['09-2900-01', 'H'], ['09-2900-02', 'H'], ['09-9123-01', 'H']] },
    { id: 'as-ASM-GWBCLG', kind: 'assembly', code: 'ASM-GWBCLG', name: 'Gypsum board ceiling, finished and painted', unit: 'SF', division: '09', parts: [['09-2900-03', '1'], ['09-2900-02', '1'], ['09-9123-02', '1']] },
    { id: 'as-ASM-ACT', kind: 'assembly', code: 'ASM-ACT', name: 'Acoustical ceiling 2x2 with perimeter allowance', unit: 'SF', division: '09', parts: [['09-5113-01', '1']] },
    { id: 'as-ASM-BASECAB', kind: 'assembly', code: 'ASM-BASECAB', name: 'Base cabinet run: PLAM base cabinets, PLAM countertop and backsplash', unit: 'LF', division: '06', parts: [['06-4100-01', '1'], ['06-6100-01', '1'], ['06-6100-04', '1']] },
    { id: 'as-ASM-DOOR', kind: 'assembly', code: 'ASM-DOOR', name: 'Single door opening: HM frame, SC wood door, hardware, paint', unit: 'EA', division: '08', parts: [['08-1113-01', '1'], ['08-1416-01', '1'], ['08-7100-01', '1'], ['09-9123-03', '1']] },
    { id: 'as-ASM-DOOR2', kind: 'assembly', code: 'ASM-DOOR2', name: 'Pair of doors: HM frame, two SC wood doors, two hardware sets, paint', unit: 'EA', division: '08', parts: [['08-1113-01', '1.6'], ['08-1416-01', '2'], ['08-7100-01', '2'], ['09-9123-03', '1.5']] },
    { id: 'as-ASM-SOG', kind: 'assembly', code: 'ASM-SOG', name: 'Slab on grade 4": vapor retarder, mesh, concrete, finish', unit: 'SF', division: '03', parts: [['03-1500-01', '1'], ['03-2200-01', '1'], ['03-3000-01', '1']] },
  ];

  // ---- labour rates by trade ($/hr, burdened) - the company changes these in Settings
  D.LABOR_RATE = 68;

  // ---- proposal wording
  D.EXCLUSIONS = ['Permits, plan check and impact fees', 'Payment and performance bonds (available at additional cost)', 'Overtime, night or weekend work unless stated', 'Hazardous material testing, abatement or removal',
    'Engineering, design or stamped drawings unless stated', 'Temporary utilities, hoisting and site security by others', 'Repair of concealed or unforeseen conditions', 'Sales tax on labor (where applicable)', 'Work not specifically included above'];
  D.CLARIFICATIONS = ['Price is based on the documents listed under "Based on"; changes to the documents may change the price.', 'Work performed during normal business hours (7:00 AM - 3:30 PM, Monday to Friday).',
    'Adequate, clean and dry access and laydown area provided by others.', 'One mobilization included; additional mobilizations billed separately.', 'Payment terms: net 30 days from invoice; retainage not to exceed 5%.'];
  D.THEMES = [
    { id: 'classic', label: 'Classic', desc: 'Serif headings, ruled lines - traditional and formal', accent: '#1f2a44' },
    { id: 'modern', label: 'Modern', desc: 'Clean sans-serif with a colour band - the default', accent: '#5f6d22' },
    { id: 'bold', label: 'Bold', desc: 'Dark cover block, large totals - stands out in a stack', accent: '#c2410c' },
  ];

  // ---- risky contract language (used by the contract review when no AI service is set up)
  D.RISK_RULES = [
    { id: 'paywhenpaid', re: /pay[- ]when[- ]paid|pay[- ]if[- ]paid|condition precedent to payment/i, level: 'high', label: 'Pay-if-paid / pay-when-paid', tip: 'Payment depends on the owner paying the contractor. Ask for a reasonable time limit (e.g. 45 days) after which payment is due regardless.' },
    { id: 'ld', re: /liquidated damages/i, level: 'high', label: 'Liquidated damages', tip: 'Check the daily amount, whether it is capped, and that delays caused by others are excluded.' },
    { id: 'nodamage', re: /no damages? for delay/i, level: 'high', label: 'No damages for delay', tip: 'You would get time but no money for delays caused by others. Ask to strike or limit.' },
    { id: 'indemn', re: /indemnif(y|ication)[^.]{0,200}(sole|any|all) (negligence|claims)|to the fullest extent permitted by law,? .{0,80}indemnif/i, level: 'high', label: 'Broad-form indemnity', tip: 'Limit indemnity to the extent caused by your own negligence.' },
    { id: 'retain', re: /retain(age|ed)[^.]{0,60}(\d{1,2})\s?%/i, level: 'medium', label: 'Retainage', tip: 'Note the retainage percentage and when it is released; ask for reduction at 50% complete.' },
    { id: 'waiver', re: /waive[sd]? (any|all)? ?(right|claim)s?/i, level: 'medium', label: 'Waiver of rights / claims', tip: 'Read what is being waived; avoid waiving claims not yet known.' },
    { id: 'notice', re: /within (\w+|\d+) \(?\d*\)? ?(calendar |business )?days? (of|after|from)[^.]{0,80}(claim|notice|written)/i, level: 'medium', label: 'Short notice period for claims', tip: 'Diary the notice deadline; claims missed by the deadline may be lost.' },
    { id: 'terminate', re: /terminat(e|ion) for (the )?convenience/i, level: 'medium', label: 'Termination for convenience', tip: 'Make sure you are paid for work done, materials ordered and demobilization.' },
    { id: 'warranty', re: /warrant(y|ies)[^.]{0,80}(two|three|five|\d+) \(?\d*\)? ?years?/i, level: 'low', label: 'Extended warranty', tip: 'A warranty longer than one year has a cost; price it or limit it.' },
    { id: 'consequential', re: /consequential damages/i, level: 'low', label: 'Consequential damages', tip: 'Make sure the waiver of consequential damages is mutual.' },
    { id: 'flowdown', re: /flow[- ]?down|bound to the contractor .{0,40}as the contractor is bound/i, level: 'low', label: 'Flow-down clause', tip: 'You take on the prime contract terms too; ask for a copy of the prime contract.' },
  ];
})();
