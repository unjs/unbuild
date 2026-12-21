import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { build } from "../src";

describe("rollup dynamic imports with emitCJS", () => {
  it("resolves default export of internal chunks in CJS and keeps dynamic external imports", async () => {
    const dir = await mkdtemp(join(tmpdir(), "unbuild-dynamic-import-"));
    try {
      await mkdir(join(dir, "src"), { recursive: true });
      await writeFile(
        join(dir, "package.json"),
        JSON.stringify({ name: "demo", version: "1.0.0", type: "module" }),
      );
      await writeFile(
        join(dir, "build.config.mjs"),
        'export default { entries: ["src/index"], rollup: { emitCJS: true }, declaration: false };\n',
      );
      await writeFile(
        join(dir, "src/plugin.ts"),
        'export default function plugin() {\n  return "plugin ran";\n}\nexport const version = 1;\n',
      );
      await writeFile(
        join(dir, "src/index.ts"),
        'export async function getPlugin() {\n  const mod = await import("./plugin");\n  return mod.default;\n}\nexport async function getExternal(name: string) {\n  return await import(name);\n}\n',
      );

      await build(dir, false);

      const req = createRequire(join(dir, "package.json"));
      const cjsMod = req("./dist/index.cjs");
      const cjsPlugin = await cjsMod.getPlugin();
      expect(typeof cjsPlugin).toBe("function");
      expect(cjsPlugin()).toBe("plugin ran");

      const esmMod = await import(
        pathToFileURL(join(dir, "dist/index.mjs")).href
      );
      const esmPlugin = await esmMod.getPlugin();
      expect(typeof esmPlugin).toBe("function");
      expect(esmPlugin()).toBe("plugin ran");

      const { readFile } = await import("node:fs/promises");
      const cjsSource = await readFile(join(dir, "dist/index.cjs"), "utf8");
      expect(cjsSource).toContain("import(name)");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
