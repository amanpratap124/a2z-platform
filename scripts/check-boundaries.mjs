#!/usr/bin/env node
// Enforces Engineering blueprint rules 2 and 3:
//  - each layer may import only the internal packages listed below;
//  - a product module never imports another module;
//  - a product module never touches another module's database schema in SQL.
// Exit code 1 on any violation, so CI fails.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const MODULE_SCHEMAS = ["guava", "submittals", "bidally", "erp", "field"];

/** Which internal packages each area may import. "*" = composition root, anything goes. */
const RULES = {
  "packages/contracts": [],
  "packages/core-sdk": ["@a2z/contracts"],
  "packages/connectors": ["@a2z/contracts", "@a2z/core-sdk"],
  "packages/ai": ["@a2z/contracts", "@a2z/core-sdk"],
  modules: ["@a2z/contracts", "@a2z/core-sdk", "@a2z/ai"],
  apps: ["@a2z/contracts", "@a2z/core-sdk", "@a2z/ai", "@a2z/ui"],
  services: "*",
};

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts|js|mjs)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(p);
  }
  return out;
}

function areaOf(rel) {
  const [top, pkg] = rel.split(sep);
  if (top === "packages") return { key: `packages/${pkg}`, owner: pkg };
  if (top === "modules" || top === "apps" || top === "services") return { key: top, owner: pkg };
  return null;
}

const violations = [];
for (const top of ["packages", "modules", "apps", "services"]) {
  let dir;
  try { dir = join(ROOT, top); statSync(dir); } catch { continue; }
  for (const file of walk(dir)) {
    const rel = relative(ROOT, file);
    const area = areaOf(rel);
    if (!area) continue;
    const allowed = RULES[area.key];
    const src = readFileSync(file, "utf8");

    // 1. Imports of internal packages.
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*["'](@a2z\/[a-z0-9-]+)/g)) {
      const dep = m[1];
      if (allowed === "*") continue;
      const ownModule = area.key === "apps" && dep === `@a2z/mod-${area.owner}`;
      const self = dep === `@a2z/${area.owner}` || dep === `@a2z/mod-${area.owner}`;
      if (!allowed.includes(dep) && !ownModule && !self) {
        violations.push(`${rel}: imports ${dep}, which ${area.key} may not use`);
      }
    }

    // 2. Relative imports that escape the package folder.
    for (const m of src.matchAll(/from\s+["'](\.\.\/[^"']+)["']/g)) {
      const target = join(file, "..", m[1]);
      const pkgRoot = join(ROOT, rel.split(sep).slice(0, 2).join(sep));
      if (!target.startsWith(pkgRoot)) violations.push(`${rel}: relative import ${m[1]} leaves its package`);
    }

    // 3. SQL touching another module's schema.
    if (area.key === "modules") {
      for (const schema of MODULE_SCHEMAS) {
        if (schema === area.owner) continue;
        const re = new RegExp(`\\b${schema}\\.[a-z_]+`, "g");
        for (const m of src.matchAll(re)) {
          // Event types such as "erp.job.created" are allowed; table references are not.
          const after = src.slice(m.index + m[0].length, m.index + m[0].length + 1);
          const inEventType = after === "." || /["'`]/.test(src[m.index - 1] ?? "");
          if (!inEventType) violations.push(`${rel}: references ${m[0]} (another module's schema)`);
        }
      }
    }
  }
}

if (violations.length) {
  console.error(`Module boundary violations (${violations.length}):\n  ` + violations.join("\n  "));
  process.exit(1);
}
console.log("Module boundaries OK");
