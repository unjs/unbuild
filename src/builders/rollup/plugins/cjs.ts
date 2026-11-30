import type { Plugin } from "rollup";
import { findStaticImports } from "mlly";
import MagicString from "magic-string";
import { dirname, resolve } from "pathe";
import type { BuildContext } from "../../../types.ts";
import { FixDtsDefaultCjsExportsPlugin } from "fix-dts-default-cjs-exports/rollup";

export function cjsPlugin(_opts?: any): Plugin {
  return {
    name: "unbuild-cjs",
    renderChunk(code, _chunk, opts) {
      if (opts.format === "es") {
        return CJSToESM(code);
      }
      return null;
    },
  } as Plugin;
}

interface CJSExportAssignments {
  byFilePath: Map<string, boolean>;
  byName: Map<string, boolean | null>;
  byModuleId: Map<string | null, boolean>;
}

export function collectCJSDefaultEntries(
  entries: CJSExportAssignments,
): Plugin {
  return {
    name: "unbuild-cjs-default-entries",
    writeBundle(outputOptions, bundle): void {
      if (outputOptions.format !== "cjs") {
        return;
      }
      const outputDir =
        outputOptions.dir ??
        (outputOptions.file && dirname(outputOptions.file));
      const canAssignDefault =
        outputOptions.exports === "auto" || outputOptions.exports === "default";
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "chunk" && chunk.isEntry) {
          const assignsDefault =
            canAssignDefault &&
            chunk.exports.length === 1 &&
            chunk.exports[0] === "default";
          if (outputDir !== undefined) {
            entries.byFilePath.set(
              resolve(outputDir, chunk.fileName),
              assignsDefault,
            );
          }
          if (chunk.facadeModuleId !== null) {
            entries.byModuleId.set(chunk.facadeModuleId, assignsDefault);
          }
          // Entries from different modules can share a chunk name.
          const previous = entries.byName.get(chunk.name);
          entries.byName.set(
            chunk.name,
            previous === undefined || previous === assignsDefault
              ? assignsDefault
              : null,
          );
        }
      }
    },
  };
}

export function fixCJSExportTypePlugin(
  ctx: BuildContext,
  entries: CJSExportAssignments,
): Plugin {
  const regexp =
    ctx.options.declaration === "node16"
      ? /\.d\.cts$/ // d.cts only
      : /\.d\.c?ts$/; // d.ts and d.cts
  const outputDir = resolve(ctx.options.rootDir, ctx.options.outDir);
  return FixDtsDefaultCjsExportsPlugin({
    warn: (msg) => ctx.warnings.add(msg),
    matcher: (info) => {
      if (
        info.type !== "chunk" ||
        !info.isEntry ||
        !info.exports?.includes("default") ||
        !regexp.test(info.fileName)
      ) {
        return false;
      }
      // A declaration hook can use a different module for the same output.
      const filePath = resolve(
        outputDir,
        info.fileName.replace(regexp, ".cjs"),
      );
      const assignsDefault =
        entries.byFilePath.get(filePath) ??
        entries.byModuleId.get(info.facadeModuleId) ??
        entries.byName.get(info.name);
      return assignsDefault === true;
    },
  });
}

const CJSyntaxRe = /__filename|__dirname|require\(|require\.resolve\(/;

const CJSShim = `

// -- Unbuild CommonJS Shims --
import __cjs_url__ from 'url';
import __cjs_path__ from 'path';
import __cjs_mod__ from 'module';
const __filename = __cjs_url__.fileURLToPath(import.meta.url);
const __dirname = __cjs_path__.dirname(__filename);
const require = __cjs_mod__.createRequire(import.meta.url);
`;

// Shim __dirname, __filename and require
function CJSToESM(code: string): { code: string; map: any } | null {
  if (code.includes(CJSShim) || !CJSyntaxRe.test(code)) {
    return null;
  }

  const lastESMImport = findStaticImports(code).pop();
  const indexToAppend = lastESMImport ? lastESMImport.end : 0;
  const s = new MagicString(code);
  s.appendRight(indexToAppend, CJSShim);

  return {
    code: s.toString(),
    map: s.generateMap(),
  };
}
