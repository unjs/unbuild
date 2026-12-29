import { beforeEach, describe, expect, it, vi } from "vitest";
import { runCommand } from "citty";
import type { BuildOptions } from "../src/types";

const { buildMock } = vi.hoisted(() => ({
  buildMock: vi.fn<
    (rootDir: string, stub: boolean, options: BuildOptions) => Promise<void>
  >(() => Promise.resolve()),
}));

vi.mock("../src/build", () => ({ build: buildMock }));
vi.mock("citty", async (importOriginal) => {
  const mod = await importOriginal<typeof import("citty")>();
  return { ...mod, runMain: vi.fn() };
});

const { main } = await import("../src/cli");

describe("cli", () => {
  beforeEach(() => {
    buildMock.mockClear();
  });

  it("forwards --parallel to the build options", async () => {
    await runCommand(main, { rawArgs: ["--parallel"] });
    expect(buildMock).toHaveBeenCalledOnce();
    expect(buildMock.mock.calls[0][2]).toMatchObject({ parallel: true });
  });

  it("forwards --no-parallel as false", async () => {
    await runCommand(main, { rawArgs: ["--no-parallel"] });
    expect(buildMock.mock.calls[0][2]).toMatchObject({ parallel: false });
  });

  it("leaves parallel undefined when the flag is omitted", async () => {
    await runCommand(main, { rawArgs: [] });
    expect(buildMock.mock.calls[0][2].parallel).toBeUndefined();
  });
});
