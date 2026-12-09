import { promises as fsp } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "pathe";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "../src";

const tempDirs: string[] = [];

async function createTempFixture(
  files: Record<string, string>,
): Promise<string> {
  const dir = await fsp.mkdtemp(join(tmpdir(), "unbuild-rollup-test-"));
  tempDirs.push(dir);
  for (const [filePath, content] of Object.entries(files)) {
    const absPath = join(dir, filePath);
    await fsp.mkdir(join(absPath, ".."), { recursive: true });
    await fsp.writeFile(absPath, content, "utf8");
  }
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fsp.rm(dir, { recursive: true, force: true })),
  );
});

describe("rollup preserveDynamicImports", () => {
  it("resolves default export of internal dynamic imports in CJS and preserves external/dynamic imports", async () => {
    const rootDir = await createTempFixture({
      "package.json": JSON.stringify({
        name: "dynamic-import-fixture",
        version: "1.0.0",
      }),
      "src/plugin.ts": [
        "export const pluginName = 'my-plugin';",
        "export default function plugin() {",
        "  return 'plugin-ok';",
        "}",
      ].join("\n"),
      "src/default-only.ts": [
        "export default function defaultOnly() {",
        "  return 'default-only-ok';",
        "}",
      ].join("\n"),
      "src/index.ts": [
        "export async function loadPlugin() {",
        "  return (await import('./plugin')).default;",
        "}",
        "export async function loadDefaultOnly() {",
        "  return (await import('./default-only')).default;",
        "}",
        "export async function loadExternal() {",
        "  const mod = await import('node:path');",
        "  return mod.join('a', 'b');",
        "}",
        "export async function loadDynamic(specifier: string) {",
        "  return await import(specifier);",
        "}",
      ].join("\n"),
    });

    await build(rootDir, false, {
      entries: ["src/index"],
      declaration: false,
      rollup: {
        emitCJS: true,
      },
    });

    const cjsPath = join(rootDir, "dist/index.cjs");
    const mjsPath = join(rootDir, "dist/index.mjs");
    const cjsCode = await fsp.readFile(cjsPath, "utf8");
    const mjsCode = await fsp.readFile(mjsPath, "utf8");

    const require = createRequire(import.meta.url);
    const cjsMod = require(cjsPath) as {
      loadPlugin: () => Promise<() => string>;
      loadDefaultOnly: () => Promise<() => string>;
      loadExternal: () => Promise<string>;
      loadDynamic: (specifier: string) => Promise<{ join: typeof join }>;
    };

    const cjsPlugin = await cjsMod.loadPlugin();
    expect(typeof cjsPlugin).toBe("function");
    expect(cjsPlugin()).toBe("plugin-ok");

    const cjsDefaultOnly = await cjsMod.loadDefaultOnly();
    expect(typeof cjsDefaultOnly).toBe("function");
    expect(cjsDefaultOnly()).toBe("default-only-ok");

    expect(await cjsMod.loadExternal()).toBe(join("a", "b"));
    expect((await cjsMod.loadDynamic("node:path")).join("a", "b")).toBe(
      join("a", "b"),
    );

    const esmMod = (await import(pathToFileURL(mjsPath).href)) as typeof cjsMod;

    const esmPlugin = await esmMod.loadPlugin();
    expect(typeof esmPlugin).toBe("function");
    expect(esmPlugin()).toBe("plugin-ok");

    const esmDefaultOnly = await esmMod.loadDefaultOnly();
    expect(typeof esmDefaultOnly).toBe("function");
    expect(esmDefaultOnly()).toBe("default-only-ok");

    expect(await esmMod.loadExternal()).toBe(join("a", "b"));
    expect((await esmMod.loadDynamic("node:path")).join("a", "b")).toBe(
      join("a", "b"),
    );

    expect(cjsCode).toContain("require('./chunks/plugin.cjs')");
    expect(cjsCode).toContain("require('./chunks/default-only.cjs')");
    expect(cjsCode).not.toContain("import('./chunks/plugin.cjs')");
    expect(cjsCode).not.toContain("import('./chunks/default-only.cjs')");
    expect(cjsCode).toContain("import('node:path')");
    expect(cjsCode).toContain("import(specifier)");

    expect(mjsCode).toContain("import('./chunks/plugin.mjs')");
    expect(mjsCode).toContain("import('./chunks/default-only.mjs')");
    expect(mjsCode).toContain("import('node:path')");
    expect(mjsCode).toContain("import(specifier)");
  });
});
