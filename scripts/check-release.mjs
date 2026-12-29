// Publish guard. Usage: node scripts/check-release.mjs --ref <refs/tags/vX.Y.Z> --expected "<id> <id>" [--publishing]
// Fails unless the tag semver equals the csproj version of every expected package, the commit is an
// ancestor of origin/main, and (when publishing) the version is new and not below the highest published.
import { parseArgs } from 'node:util';
import { packablePackages, fetchPublishedVersions, git, config } from './_io.mjs';
import { checkTagMatchesVersions, checkAgainstPublished } from './release-lib.mjs';

const { values } = parseArgs({ options: { ref: { type: 'string' }, expected: { type: 'string' }, publishing: { type: 'boolean', default: false } } });
const expected = (values.expected ?? '').split(/\s+/).filter(Boolean);
const all = packablePackages();
const errors = [];
const pkgs = expected.map((id) => all.find((p) => p.id === id) ?? (errors.push(`expected package ${id} has no packable csproj`), null)).filter(Boolean);

if (values.publishing) {
  errors.push(...checkTagMatchesVersions(values.ref, pkgs));
  try { git('merge-base', '--is-ancestor', 'HEAD', 'origin/main'); }
  catch { errors.push('the tagged commit is not an ancestor of origin/main'); }
  for (const p of pkgs) {
    try { errors.push(...checkAgainstPublished(p.id, p.version, await fetchPublishedVersions(p.id), config.minimumVersion)); }
    catch (e) { errors.push(`${p.id}: cannot read nuget.org (${e.message})`); }
  }
}
for (const p of pkgs) console.log(`${p.id} ${p.version}`);
if (errors.length) { for (const e of errors) console.error(`::error::${e}`); process.exit(1); }
console.log('release guard passed');
