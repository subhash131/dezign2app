import { NextRequest, NextResponse } from "next/server";
import {
  ensureRuntimeDir,
  joinRuntimePath,
  readRuntimeDirEntries,
  readRuntimeTextFile,
  runtimePathExists,
  writeRuntimeTextFile,
} from "@/lib/server/runtimeFs";

export interface SyncPackageJsonRequestBody {
  action: "add" | "update" | "remove";
  name: string;
  version?: string;
  isDev?: boolean;
  nodeType?: "service" | "webApp" | "webPage" | "transformer";
  outputDir?: string;
  serviceName?: string;
}

export interface SyncPackageJsonResponse {
  success: boolean;
  action: "add" | "update" | "remove";
  name: string;
  version?: string;
  updatedFile?: string;
  error?: string;
}

interface PackageJsonShape {
  name?: string;
  version?: string;
  private?: boolean;
  description?: string;
  main?: string;
  types?: string;
  exports?: Record<string, string>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/**
 * Resolves the target package.json strictly within the selected project outputDir.
 * NEVER falls back to process.cwd() or internal workspace repository files.
 */
function findTargetPackageJson(
  nodeType: string | undefined,
  cleanOutputDir: string,
  serviceName?: string,
): string | null {
  if (nodeType === "transformer") {
    const transformerDir = joinRuntimePath(cleanOutputDir, "packages", "transformers");
    const transformerSrcDir = joinRuntimePath(transformerDir, "src");
    const transformerPkg = joinRuntimePath(transformerDir, "package.json");

    // Auto-scaffold packages/transformers if not yet created in the generated app
    ensureRuntimeDir(transformerSrcDir);

    if (!runtimePathExists(transformerPkg)) {
      const initialPkg: PackageJsonShape = {
        name: "@workspace/transformers",
        version: "0.0.0",
        private: true,
        description: "Shared pure data-transformation functions",
        main: "src/index.ts",
        types: "src/index.ts",
        exports: {
          ".": "./src/index.ts",
          "./*": "./src/*.ts",
        },
        scripts: {
          build: "tsc",
          "check-types": "tsc --noEmit",
        },
        dependencies: {},
        devDependencies: {
          "@workspace/typescript-config": "workspace:*",
          typescript: "^5.3.3",
        },
      };
      writeRuntimeTextFile(transformerPkg, JSON.stringify(initialPkg, null, 2) + "\n");
    }

    const transformerTsconfig = joinRuntimePath(transformerDir, "tsconfig.json");
    if (!runtimePathExists(transformerTsconfig)) {
      const initialTsconfig = {
        extends: "@workspace/typescript-config/base.json",
        compilerOptions: {
          outDir: "./dist",
          rootDir: "./src",
        },
        include: ["src/**/*"],
      };
      writeRuntimeTextFile(transformerTsconfig, JSON.stringify(initialTsconfig, null, 2) + "\n");
    }

    const transformerIndex = joinRuntimePath(transformerSrcDir, "index.ts");
    if (!runtimePathExists(transformerIndex)) {
      ensureRuntimeDir(transformerSrcDir);
      writeRuntimeTextFile(transformerIndex, "export {};\n");
    }

    return transformerPkg;
  }

  if (nodeType === "service") {
    // 0. If serviceName provided, look directly in apps/<serviceName> or packages/<serviceName>
    if (serviceName) {
      const trimmedService = serviceName.trim().replace(/^@workspace\//, "");
      const candidates = [
        joinRuntimePath(cleanOutputDir, "apps", trimmedService, "package.json"),
        joinRuntimePath(cleanOutputDir, "apps", trimmedService.toLowerCase(), "package.json"),
        joinRuntimePath(cleanOutputDir, "packages", trimmedService, "package.json"),
        joinRuntimePath(cleanOutputDir, "packages", trimmedService.toLowerCase(), "package.json"),
      ];
      for (const cand of candidates) {
        if (runtimePathExists(cand)) return cand;
      }
    }

    // 1. Direct candidate: packages/backend/package.json
    const backendCandidates = [
      joinRuntimePath(cleanOutputDir, "packages", "backend", "package.json"),
    ];
    for (const cand of backendCandidates) {
      if (runtimePathExists(cand)) return cand;
    }

    // 2. apps/* services (skipping web app)
    const appsDir = joinRuntimePath(cleanOutputDir, "apps");
    if (runtimePathExists(appsDir)) {
      try {
        const subs = readRuntimeDirEntries(appsDir);
        for (const s of subs) {
          if (s.isDirectory() && s.name !== "web") {
            const p = joinRuntimePath(appsDir, s.name, "package.json");
            if (runtimePathExists(p)) return p;
          }
        }
      } catch {}
    }

    // 3. packages/* packages (excluding transformers)
    const packagesDir = joinRuntimePath(cleanOutputDir, "packages");
    if (runtimePathExists(packagesDir)) {
      try {
        const subs = readRuntimeDirEntries(packagesDir);
        for (const s of subs) {
          if (s.isDirectory() && s.name !== "transformers") {
            const p = joinRuntimePath(packagesDir, s.name, "package.json");
            if (runtimePathExists(p)) return p;
          }
        }
      } catch {}
    }

    // 4. Root package.json
    const rootPkg = joinRuntimePath(cleanOutputDir, "package.json");
    if (runtimePathExists(rootPkg)) return rootPkg;
    return null;
  }

  // WebApp / WebPage / default client target
  const webPkg = joinRuntimePath(cleanOutputDir, "apps", "web", "package.json");
  if (runtimePathExists(webPkg)) return webPkg;

  const appsDir = joinRuntimePath(cleanOutputDir, "apps");
  if (runtimePathExists(appsDir)) {
    try {
      const subs = readRuntimeDirEntries(appsDir);
      for (const s of subs) {
        if (s.isDirectory()) {
          const p = joinRuntimePath(appsDir, s.name, "package.json");
          if (runtimePathExists(p)) return p;
        }
      }
    } catch {}
  }

  const rootPkg = joinRuntimePath(cleanOutputDir, "package.json");
  if (runtimePathExists(rootPkg)) return rootPkg;

  return null;
}

function sortObjectKeys(obj: Record<string, string>): Record<string, string> {
  const sorted: Record<string, string> = {};
  const keys = Object.keys(obj).sort();
  for (const k of keys) {
    const val = obj[k];
    if (val !== undefined) {
      sorted[k] = val;
    }
  }
  return sorted;
}

export async function POST(request: NextRequest) {
  try {
    const body: SyncPackageJsonRequestBody = await request.json();
    const { action, name, isDev, nodeType, outputDir, serviceName } = body;
    let { version } = body;

    const trimmedName = name?.trim();
    if (!trimmedName) {
      return NextResponse.json<SyncPackageJsonResponse>(
        {
          success: false,
          action: action || "add",
          name: "",
          error: "Package name is required.",
        },
        { status: 400 },
      );
    }

    // Ensure outputDir is provided and exists on disk
    const cleanOutputDir = outputDir ? outputDir.trim().replace(/^["']|["']$/g, "") : "";
    if (!cleanOutputDir) {
      return NextResponse.json<SyncPackageJsonResponse>(
        {
          success: false,
          action: action || "add",
          name: trimmedName,
          error: "Target project directory (outputDir) is required. Please select a workspace folder first.",
        },
        { status: 400 },
      );
    }

    if (!runtimePathExists(cleanOutputDir)) {
      return NextResponse.json<SyncPackageJsonResponse>(
        {
          success: false,
          action: action || "add",
          name: trimmedName,
          error: `Target project directory "${cleanOutputDir}" does not exist on disk.`,
        },
        { status: 400 },
      );
    }

    const pkgPath = findTargetPackageJson(nodeType, cleanOutputDir, serviceName);
    if (!pkgPath) {
      return NextResponse.json<SyncPackageJsonResponse>(
        {
          success: false,
          action,
          name: trimmedName,
          error: `Could not find target package.json in selected project directory: ${cleanOutputDir}`,
        },
        { status: 404 },
      );
    }

    const raw = readRuntimeTextFile(pkgPath);
    const pkg: PackageJsonShape = JSON.parse(raw);

    // Normalize version
    if (!version || version.trim() === "" || version.trim() === "latest") {
      version = "*";
    } else {
      version = version.trim();
    }

    if (action === "add" || action === "update") {
      if (isDev) {
        pkg.devDependencies = pkg.devDependencies || {};
        pkg.devDependencies[trimmedName] = version;
        if (pkg.dependencies && pkg.dependencies[trimmedName] !== undefined) {
          delete pkg.dependencies[trimmedName];
        }
        pkg.devDependencies = sortObjectKeys(pkg.devDependencies);
      } else {
        pkg.dependencies = pkg.dependencies || {};
        pkg.dependencies[trimmedName] = version;
        if (pkg.devDependencies && pkg.devDependencies[trimmedName] !== undefined) {
          delete pkg.devDependencies[trimmedName];
        }
        pkg.dependencies = sortObjectKeys(pkg.dependencies);
      }
    } else if (action === "remove") {
      if (pkg.dependencies && pkg.dependencies[trimmedName] !== undefined) {
        delete pkg.dependencies[trimmedName];
      }
      if (pkg.devDependencies && pkg.devDependencies[trimmedName] !== undefined) {
        delete pkg.devDependencies[trimmedName];
      }
    }

    writeRuntimeTextFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

    return NextResponse.json<SyncPackageJsonResponse>({
      success: true,
      action,
      name: trimmedName,
      version,
      updatedFile: pkgPath,
    });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Failed to update package.json";
    return NextResponse.json<SyncPackageJsonResponse>(
      {
        success: false,
        action: "add",
        name: "",
        error: errorMsg,
      },
      { status: 500 },
    );
  }
}
