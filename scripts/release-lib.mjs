// Pure release/version logic. No I/O here, so every rule is unit-testable (test-scripts/).
// CLI wrappers: check-release.mjs, nuget-drift.mjs, check-packaging-metadata.mjs.

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(text) {
  const m = SEMVER.exec(String(text ?? '').trim());
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ?? null, text: String(text).trim() };
}

/** Semver precedence: negative / 0 / positive. A prerelease sorts below its release. */
export function compareSemver(a, b) {
  const x = typeof a === 'string' ? parseSemver(a) : a;
  const y = typeof b === 'string' ? parseSemver(b) : b;
  if (!x || !y) throw new Error(`cannot compare non-semver: ${a} / ${b}`);
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] - y[k];
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  const xs = x.pre.split('.'), ys = y.pre.split('.');
  for (let i = 0; i < Math.max(xs.length, ys.length); i++) {
    if (xs[i] === undefined) return -1;
    if (ys[i] === undefined) return 1;
    const xn = /^\d+$/.test(xs[i]), yn = /^\d+$/.test(ys[i]);
    if (xn && yn) { if (+xs[i] !== +ys[i]) return +xs[i] - +ys[i]; }
    else if (xn) return -1;
    else if (yn) return 1;
    else if (xs[i] !== ys[i]) return xs[i] < ys[i] ? -1 : 1;
  }
  return 0;
}

/** `v1.2.3` -> `1.2.3`; null when the ref is not a v<semver> tag. */
export function tagToVersion(ref) {
  const m = /^(?:refs\/tags\/)?v(.+)$/.exec(String(ref ?? ''));
  return m && parseSemver(m[1]) ? m[1] : null;
}

export function readCsprojVersion(xml) {
  const m = /<Version>\s*([^<\s]+)\s*<\/Version>/.exec(xml);
  return m ? m[1] : null;
}

export function readCsprojPackageId(xml) {
  const m = /<PackageId>\s*([^<\s]+)\s*<\/PackageId>/.exec(xml);
  return m ? m[1] : null;
}

/** The tag must be v<semver> and equal the csproj version of EVERY package being published. */
export function checkTagMatchesVersions(tagRef, packages) {
  const errors = [];
  const tagVersion = tagToVersion(tagRef);
  if (!tagVersion) errors.push(`ref '${tagRef}' is not a v<semver> tag`);
  for (const p of packages) {
    if (!parseSemver(p.version)) errors.push(`${p.id}: csproj version '${p.version}' is not semver`);
    else if (tagVersion && tagVersion !== p.version)
      errors.push(`${p.id}: tag version ${tagVersion} != csproj version ${p.version}`);
  }
  return errors;
}

/** Pre-publish guard against nuget.org: refuse an existing version or one below the highest published. */
export function checkAgainstPublished(id, version, published, minimumVersion = null) {
  const errors = [];
  if (!parseSemver(version)) return [`${id}: '${version}' is not semver`];
  if (minimumVersion && compareSemver(version, minimumVersion) < 0)
    errors.push(`${id}: ${version} is below the minimum ${minimumVersion}`);
  const valid = published.filter((v) => parseSemver(v));
  if (valid.some((v) => v.toLowerCase() === version.toLowerCase()))
    errors.push(`${id}: ${version} already exists on nuget.org`);
  const highest = valid.reduce((h, v) => (h === null || compareSemver(v, h) > 0 ? v : h), null);
  if (highest && compareSemver(version, highest) < 0)
    errors.push(`${id}: ${version} is lower than the highest published ${highest}`);
  return errors;
}

export function nugetIndexUrl(id) {
  return `https://api.nuget.org/v3-flatcontainer/${id.toLowerCase()}/index.json`;
}

/** Highest stable version, falling back to the highest prerelease; null when nothing is published. */
export function latestPublished(versions) {
  const valid = versions.filter((v) => parseSemver(v));
  const stable = valid.filter((v) => !parseSemver(v).pre);
  const pool = stable.length ? stable : valid;
  return pool.reduce((h, v) => (h === null || compareSemver(v, h) > 0 ? v : h), null);
}

/**
 * Drift: main's version ahead of nuget.org latest.
 * status: ok (equal) | ahead-grace (ahead, within threshold) | ahead-stale (ahead > threshold days)
 *       | behind (main lower than nuget: an error) | unpublished (nothing on nuget yet)
 */
export function evaluateDrift({ id, mainVersion, nugetVersions, versionSetAt, now, thresholdDays }) {
  const latest = latestPublished(nugetVersions);
  if (!latest) return { id, status: 'unpublished', mainVersion, latest, failing: false, message: `${id}: nothing published on nuget.org yet (main ${mainVersion})` };
  const cmp = compareSemver(mainVersion, latest);
  if (cmp === 0) return { id, status: 'ok', mainVersion, latest, failing: false, message: `${id}: main ${mainVersion} matches nuget.org` };
  if (cmp < 0) return { id, status: 'behind', mainVersion, latest, failing: true, message: `${id}: main ${mainVersion} is BEHIND nuget.org ${latest}` };
  const ageDays = versionSetAt ? (new Date(now) - new Date(versionSetAt)) / 86400000 : null;
  if (ageDays === null)
    return { id, status: 'ahead-stale', mainVersion, latest, ageDays, failing: true, message: `${id}: main ${mainVersion} is ahead of nuget.org ${latest} and its age cannot be determined` };
  const stale = ageDays > thresholdDays;
  return {
    id, status: stale ? 'ahead-stale' : 'ahead-grace', mainVersion, latest, ageDays, failing: stale,
    message: `${id}: main ${mainVersion} has been ahead of nuget.org ${latest} for ${ageDays.toFixed(1)} days (threshold ${thresholdDays})`,
  };
}

export const SHARED_PROPS = [
  'Authors', 'Company', 'Copyright', 'PackageLicenseFile', 'PackageProjectUrl', 'PackageReadmeFile',
  'PackageTags', 'RepositoryUrl', 'IncludeSymbols', 'SymbolPackageFormat', 'PublishRepositoryUrl',
  'EmbedUntrackedSources', 'Deterministic', 'ContinuousIntegrationBuild',
];
export const OWN_PROPS = ['PackageId', 'Version', 'Description'];

const hasProp = (xml, name) => new RegExp(`<${name}>[^<]*</${name}>`).test(xml);

export function isPackable(csprojXml) {
  return !/<IsPackable>\s*false\s*<\/IsPackable>/i.test(csprojXml);
}

/** Props file must define every shared property and SourceLink; packable projects own their identity and must not re-declare shared values. */
export function checkPackagingMetadata({ propsXml, projects }) {
  const errors = [];
  if (!propsXml) return ['Directory.Build.props is missing'];
  for (const p of SHARED_PROPS) if (!hasProp(propsXml, p)) errors.push(`Directory.Build.props: missing <${p}>`);
  if (!/Microsoft\.SourceLink\./.test(propsXml)) errors.push('Directory.Build.props: missing SourceLink PackageReference');
  for (const proj of projects) {
    if (!isPackable(proj.xml)) continue;
    for (const p of OWN_PROPS) if (!hasProp(proj.xml, p)) errors.push(`${proj.path}: missing <${p}>`);
    for (const p of SHARED_PROPS) if (hasProp(proj.xml, p)) errors.push(`${proj.path}: re-declares shared <${p}>; set it in Directory.Build.props`);
    if (proj.hasPropsAncestor === false) errors.push(`${proj.path}: no Directory.Build.props in an ancestor directory`);
  }
  return errors;
}
