import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { build } from "../src/build";

const require = createRequire(import.meta.url);

async function withPackage(
  run: (root: string) => Promise<void>,
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "unbuild-cjs-types-"));
  try {
    await mkdir(join(root, "src"));
    await writeFile(join(root, "package.json"), '{"name":"cjs-types-fixture"}');
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

it.each(["auto", "named"] as const)(
  "matches CommonJS export types to the %s output mode",
  async (exports) => {
    await withPackage(async (root) => {
      await Promise.all([
        writeFile(
          join(root, "src/mixed.ts"),
          'export default function mixed() { return "works"; } export const foo = 42;',
        ),
        writeFile(
          join(root, "src/pure.ts"),
          "export default function pure() { return 7; }",
        ),
        writeFile(
          join(root, "src/typed.ts"),
          "export interface Options { label: string } export default function typed(opts: Options) { return opts.label; }",
        ),
      ]);
      await build(root, false, {
        entries: ["src/mixed", "src/pure", "src/typed"],
        declaration: "compatible",
        rollup: { emitCJS: true, output: { exports } },
      });

      const mixed = require(join(root, "dist/mixed.cjs"));
      expect(mixed.default()).toBe("works");
      expect(mixed.foo).toBe(42);
      const pure = require(join(root, "dist/pure.cjs"));
      const typed = require(join(root, "dist/typed.cjs"));
      expect((exports === "auto" ? pure : pure.default)()).toBe(7);
      expect(
        (exports === "auto" ? typed : typed.default)({ label: "ok" }),
      ).toBe("ok");

      for (const extension of ["d.cts", "d.ts"]) {
        const mixedTypes = await readFile(
          join(root, `dist/mixed.${extension}`),
          "utf8",
        );
        expect(mixedTypes).toContain("mixed as default");
        expect(mixedTypes).not.toContain("export =");

        const pureTypes = await readFile(
          join(root, `dist/pure.${extension}`),
          "utf8",
        );
        const typedTypes = await readFile(
          join(root, `dist/typed.${extension}`),
          "utf8",
        );
        expect(pureTypes).toContain(
          exports === "auto" ? "export = pure" : "pure as default",
        );
        expect(typedTypes).toContain(
          exports === "auto" ? "export = typed" : "typed as default",
        );
        expect(typedTypes).toContain("Options");
      }
    });
  },
);

it("matches custom declaration inputs to their CommonJS entries", async () => {
  await withPackage(async (root) => {
    await Promise.all([
      writeFile(
        join(root, "src/index.ts"),
        "export default function answer() { return 42; }",
      ),
      writeFile(
        join(root, "src/alternate.ts"),
        "export default function alternate() { return 7; }",
      ),
      writeFile(
        join(root, "src/public.d.ts"),
        "declare function publicAnswer(): number; export { publicAnswer as default };",
      ),
    ]);
    await build(root, false, {
      entries: ["src/index", "src/alternate"],
      declaration: "node16",
      rollup: { emitCJS: true },
      hooks: {
        "rollup:dts:options"(_ctx, options): void {
          options.input = {
            index: join(root, "src/public.d.ts"),
            public: join(root, "src/alternate.ts"),
          };
          options.plugins = options.plugins.filter(
            (plugin) => plugin.name !== "esbuild",
          );
        },
      },
    });

    expect(require(join(root, "dist/index.cjs"))()).toBe(42);
    expect(require(join(root, "dist/alternate.cjs"))()).toBe(7);
    expect(await readFile(join(root, "dist/index.d.cts"), "utf8")).toContain(
      "export = publicAnswer",
    );
    expect(await readFile(join(root, "dist/public.d.cts"), "utf8")).toContain(
      "export = alternate",
    );
  });
});
