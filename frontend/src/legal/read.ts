import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Server only. next.config.ts puts these files into the standalone build: pages with
// a parameter, such as /me/projects/[id], read them at request time.
const LEGAL_DIR = path.join(process.cwd(), "src", "legal");

export type LegalName = "terms" | "distribution";

/** The versions that have a text, for example ["1", "2"]. */
export function legalVersions(name: LegalName): string[] {
  return readdirSync(LEGAL_DIR).flatMap((file) => {
    const match = /^([a-z]+)-v(\d+)\.md$/.exec(file);
    return match?.[1] === name ? [match[2]] : [];
  });
}

export function readLegal(name: LegalName, version: string): string {
  return readFileSync(path.join(LEGAL_DIR, `${name}-v${version}.md`), "utf8");
}
