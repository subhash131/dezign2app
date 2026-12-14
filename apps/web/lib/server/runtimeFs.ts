import fs from "fs";
import path from "path";

/**
 * Runtime-only path and filesystem helpers that opt out of Next.js/Turbopack
 * static output-file tracing via `/*turbopackIgnore: true* /`.
 * Use these when inspecting dynamic workspace, package, or database paths at
 * runtime so Turbopack does not trace and bundle the entire repository.
 */

export function resolveRuntimePath(base: string, ...segments: string[]): string {
  return path.resolve(/*turbopackIgnore: true*/ base, ...segments);
}

export function joinRuntimePath(base: string, ...segments: string[]): string {
  return path.join(/*turbopackIgnore: true*/ base, ...segments);
}

export function runtimePathExists(targetPath: string): boolean {
  return fs.existsSync(/*turbopackIgnore: true*/ targetPath);
}

export function getRuntimeFileSizeBytes(filePath: string): number {
  return runtimePathExists(filePath)
    ? fs.statSync(/*turbopackIgnore: true*/ filePath).size
    : 0;
}

export function ensureRuntimeDir(dirPath: string): void {
  if (!runtimePathExists(dirPath)) {
    fs.mkdirSync(/*turbopackIgnore: true*/ dirPath, { recursive: true });
  }
}

export function ensureRuntimeParentDir(filePath: string): void {
  ensureRuntimeDir(path.dirname(filePath));
}

export function readRuntimeDirEntries(dirPath: string): fs.Dirent[] {
  return fs.readdirSync(/*turbopackIgnore: true*/ dirPath, { withFileTypes: true });
}

export function readRuntimeTextFile(filePath: string): string {
  return fs.readFileSync(/*turbopackIgnore: true*/ filePath, "utf-8");
}

export function writeRuntimeTextFile(filePath: string, content: string): void {
  fs.writeFileSync(/*turbopackIgnore: true*/ filePath, content, "utf-8");
}
