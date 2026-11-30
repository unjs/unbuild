import type { Plugin } from "rollup";
import { findStaticImports } from "mlly";
import MagicString from "magic-string";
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
  byName: Map<string, boolean>;
  byModuleId: Map<string | null, boolean>;
}

export function collectCJSDefaultEntries(
  entries: CJSExportAssignments,
): Plugin {
  return {
    name: "unbuild-cjs-default-entries",
    generateBundle(outputOptions, bundle): void {
      if (outputOptions.format !== "cjs") {
        return;
      }
      const canAssignDefault =
        outputOptions.exports === "auto" || outputOptions.exports === "default";
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "chunk" && chunk.isEntry) {
          const assignsDefault =
            canAssignDefault &&
            chunk.exports.length === 1 &&
            chunk.exports[0] === "default";
          entries.byName.set(chunk.name, assignsDefault);
          if (chunk.facadeModuleId !== null) {
            entries.byModuleId.set(chunk.facadeModuleId, assignsDefault);
          }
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
  return FixDtsDefaultCjsExportsPlugin({
    warn: (msg) => ctx.warnings.add(msg),
    matcher: (info) => {
      const assignsDefault =
        entries.byName.get(info.name) ??
        entries.byModuleId.get(info.facadeModuleId);
      return (
        info.type === "chunk" &&
        info.exports?.length > 0 &&
        info.exports.includes("default") &&
        regexp.test(info.fileName) &&
        info.isEntry &&
        assignsDefault === true
      );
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
