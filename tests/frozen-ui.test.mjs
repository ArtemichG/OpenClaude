import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, globSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

test("frozen app has no import escaping the repository (harness vendored)", () => {
  // Freeze invariant (flat single repo): src/ imports must stay inside the
  // repo; electron/ may reach ../harness (runtime core, bundled by
  // scripts/bundle-harness.mjs) but nothing may escape via ../../.. .
  // The one former src escape (../../harness/.../shell-description.js) now
  // lives at src/vendor/shell-description.js.
  const offenders = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== "node_modules") walk(full); }
      else if (/\.(?:mjs|cjs|js|jsx)$/.test(entry.name) && !full.includes("/tests/") && !full.includes("/scripts/")) {
        const code = readFileSync(full, "utf8");
        for (const [, spec] of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"])(\.{1,2}\/[^'"]+)\1/g)) {
          const inElectron = full.startsWith("electron/");
          const escapesRepo = spec.startsWith("../../../");
          const srcEscapes = !inElectron && (spec.startsWith("../") && resolve(dirname(full), spec).startsWith(resolve("..")));
          const electronBeyondHarness = inElectron && spec.startsWith("../../") && !spec.startsWith("../../harness/") && resolve(dirname(full), spec).startsWith(resolve(".."));
          if (escapesRepo || srcEscapes || electronBeyondHarness)
            offenders.push(`${full} -> ${spec}`);
        }
      }
    }
  };
  walk("src"); walk("electron");
  assert.deepEqual(offenders, []);
  assert.ok(existsSync("src/vendor/shell-description.js"), "vendored shell-description.js");
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  for (const name of ["dev", "build", "start"]) assert.doesNotMatch(pkg.scripts[name], /prepare-ui|extract:ui/, `${name} must not run extract`);
});

test("frozen UI has all declared files and local stylesheet dependencies", () => {
  const manifest = JSON.parse(readFileSync("public/ui-provenance.json", "utf8"));
  for (const {output} of manifest.files) assert.ok(existsSync(output), output);
  for (const [,url] of readFileSync("index.html", "utf8").matchAll(/href="(\/assets\/[^"]+)"/g))
    assert.ok(existsSync("public" + url), url);
  for (const sheet of globSync("public/assets/**/*.css")) {
    for (const [,url] of readFileSync(sheet, "utf8").matchAll(/url\(["']?([^"')\s]+)/g)) {
      if (/^(data:|#|https?:)/.test(url)) continue;
      const path = url.split(/[?#]/)[0];
      const file = path.startsWith("/") ? "public" + path : resolve(dirname(sheet), path);
      assert.ok(existsSync(file), sheet + " -> " + url);
    }
  }
});
