import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readCsprojVersion, readCsprojPackageId, isPackable } from './release-lib.mjs';

export const repoRoot = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
export const config = JSON.parse(readFileSync(join(repoRoot, 'scripts', 'release-config.json'), 'utf8'));

export function findCsprojs(dir = repoRoot, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'bin', 'obj', 'nupkg'].includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) findCsprojs(p, out);
    else if (e.name.endsWith('.csproj')) out.push(p);
  }
  return out;
}

/** Packable projects: {id, version, path}. */
export function packablePackages() {
  return findCsprojs().map((p) => ({ p, xml: readFileSync(p, 'utf8') }))
    .filter((x) => isPackable(x.xml))
    .map((x) => ({ id: readCsprojPackageId(x.xml), version: readCsprojVersion(x.xml), path: relative(repoRoot, x.p).replaceAll('\\', '/') }));
}

export function hasPropsAncestor(csprojPath) {
  for (let d = dirname(csprojPath); ; d = dirname(d)) {
    if (existsSync(join(d, 'Directory.Build.props'))) return true;
    if (d === repoRoot || dirname(d) === d) return false;
  }
}

export function git(...args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

export async function fetchPublishedVersions(id, fetchImpl = fetch) {
  const { nugetIndexUrl } = await import('./release-lib.mjs');
  const r = await fetchImpl(nugetIndexUrl(id));
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`nuget.org index for ${id} returned HTTP ${r.status}`);
  return (await r.json()).versions ?? [];
}
