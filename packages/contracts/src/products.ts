/** The five products. Each fills one "slot"; a competitor's tool can fill it instead via a connector. */
export const PRODUCTS = ["guava", "submittals", "bidally", "erp", "field"] as const;
export type Product = (typeof PRODUCTS)[number];

export const SLOTS: Record<Product, { slot: string; competitorFillIns: string[] }> = {
  guava: { slot: "documents_markup", competitorFillIns: ["bluebeam", "procore_drawings", "autodesk_docs"] },
  submittals: { slot: "submittals", competitorFillIns: ["procore_submittals", "autodesk_build", "constructable"] },
  bidally: { slot: "estimating", competitorFillIns: ["excel_template", "innergy_estimate"] },
  erp: { slot: "shop_erp", competitorFillIns: ["innergy", "spreadsheet"] },
  field: { slot: "field_execution", competitorFillIns: ["fieldwire", "procore_field", "autodesk_build"] },
};
