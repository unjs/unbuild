import type { BuildContext } from "../src/types";
import { mkdist } from "mkdist";
import { expect, it, vi } from "vitest";
import { mkdistBuild } from "../src/builders/mkdist";

vi.mock("mkdist", () => ({
  mkdist: vi.fn(async () => ({ writtenFiles: [] })),
}));

it("applies shared mkdist options before entry overrides", async () => {
  const ctx = {
    options: {
      rootDir: "/project",
      mkdist: { format: "esm", ext: "mjs" },
      entries: [
        { builder: "mkdist", input: "src/a", outDir: "dist/a", ext: "js" },
        { builder: "mkdist", input: "src/b", outDir: "dist/b" },
      ],
    },
    hooks: { callHook: vi.fn() },
    buildEntries: [],
  } as unknown as BuildContext;

  await mkdistBuild(ctx);

  expect(vi.mocked(mkdist).mock.calls.map(([options]) => options)).toEqual([
    expect.objectContaining({
      srcDir: "src/a",
      distDir: "dist/a",
      format: "esm",
      ext: "js",
    }),
    expect.objectContaining({
      srcDir: "src/b",
      distDir: "dist/b",
      format: "esm",
      ext: "mjs",
    }),
  ]);
});
