import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSemver, compareSemver, tagToVersion, checkTagMatchesVersions, checkAgainstPublished,
  latestPublished, evaluateDrift, checkPackagingMetadata, readCsprojVersion, SHARED_PROPS,
} from '../scripts/release-lib.mjs';

test('semver compare handles numeric (not lexical) order and prereleases', () => {
  assert.ok(compareSemver('1.10.0', '1.9.9') > 0);
  assert.ok(compareSemver('1.2.0-rc.1', '1.2.0') < 0);
  assert.ok(compareSemver('1.2.0-rc.2', '1.2.0-rc.10') < 0);
  assert.equal(compareSemver('1.2.0', '1.2.0+build5'), 0);
  assert.equal(parseSemver('1.2'), null);
});

test('tagToVersion accepts only v<semver>', () => {
  assert.equal(tagToVersion('refs/tags/v1.2.0'), '1.2.0');
  assert.equal(tagToVersion('v1.2.0-rc.1'), '1.2.0-rc.1');
  assert.equal(tagToVersion('1.2.0'), null);
  assert.equal(tagToVersion('refs/heads/main'), null);
  assert.equal(tagToVersion('v1.2'), null);
});

test('tag must equal csproj version of every package', () => {
  const pk = [{ id: 'A', version: '1.2.0' }];
  assert.deepEqual(checkTagMatchesVersions('refs/tags/v1.2.0', pk), []);
  assert.match(checkTagMatchesVersions('refs/tags/v1.2.1', pk)[0], /!= csproj/);
  assert.match(checkTagMatchesVersions('refs/heads/main', pk)[0], /not a v<semver>/);
  assert.equal(checkTagMatchesVersions('refs/tags/v1.2.0', [...pk, { id: 'B', version: '1.3.0' }]).length, 1);
});

test('publish refuses an existing or lower version, and one below the minimum', () => {
  assert.deepEqual(checkAgainstPublished('A', '1.2.0', ['1.0.0', '1.1.0'], '1.2.0'), []);
  assert.match(checkAgainstPublished('A', '1.1.0', ['1.1.0'])[0], /already exists/);
  assert.match(checkAgainstPublished('A', '1.1.5', ['1.2.0'])[0], /lower than the highest/);
  assert.match(checkAgainstPublished('A', '1.1.9', [], '1.2.0')[0], /below the minimum/);
});

test('latestPublished prefers stable over prerelease', () => {
  assert.equal(latestPublished(['1.1.0', '1.2.0-rc.1']), '1.1.0');
  assert.equal(latestPublished(['1.2.0-rc.1']), '1.2.0-rc.1');
  assert.equal(latestPublished([]), null);
});

const base = { id: 'A', now: '2026-12-28T00:00:00Z', thresholdDays: 7 };
test('drift: equal, grace, stale, behind, unpublished, unknown age', () => {
  assert.equal(evaluateDrift({ ...base, mainVersion: '1.2.0', nugetVersions: ['1.2.0'], versionSetAt: null }).status, 'ok');
  const g = evaluateDrift({ ...base, mainVersion: '1.2.0', nugetVersions: ['1.1.0'], versionSetAt: '2026-12-25T00:00:00Z' });
  assert.equal(g.status, 'ahead-grace'); assert.equal(g.failing, false);
  const s = evaluateDrift({ ...base, mainVersion: '1.2.0', nugetVersions: ['1.1.0'], versionSetAt: '2026-12-10T00:00:00Z' });
  assert.equal(s.status, 'ahead-stale'); assert.equal(s.failing, true);
  assert.equal(evaluateDrift({ ...base, mainVersion: '1.1.0', nugetVersions: ['1.2.0'], versionSetAt: null }).failing, true);
  assert.equal(evaluateDrift({ ...base, mainVersion: '1.2.0', nugetVersions: [], versionSetAt: null }).status, 'unpublished');
  assert.equal(evaluateDrift({ ...base, mainVersion: '1.2.0', nugetVersions: ['1.1.0'], versionSetAt: null }).failing, true);
});

test('drift threshold boundary is exclusive of exactly N days', () => {
  const r = evaluateDrift({ ...base, mainVersion: '1.2.0', nugetVersions: ['1.1.0'], versionSetAt: '2026-12-21T00:00:00Z' });
  assert.equal(r.failing, false);
});

const props = '<Project>' + SHARED_PROPS.map((p) => `<${p}>x</${p}>`).join('') + '<PackageReference Include="Microsoft.SourceLink.GitHub"/></Project>';
const proj = '<Project><PropertyGroup><PackageId>A</PackageId><Version>1.2.0</Version><Description>d</Description></PropertyGroup></Project>';
test('packaging metadata check', () => {
  assert.deepEqual(checkPackagingMetadata({ propsXml: props, projects: [{ path: 'a.csproj', xml: proj, hasPropsAncestor: true }] }), []);
  assert.match(checkPackagingMetadata({ propsXml: null, projects: [] })[0], /missing/);
  assert.ok(checkPackagingMetadata({ propsXml: props.replace('<Authors>x</Authors>', ''), projects: [] })[0].includes('Authors'));
  assert.ok(checkPackagingMetadata({ propsXml: props, projects: [{ path: 'a', xml: proj.replace('<Version>1.2.0</Version>', ''), hasPropsAncestor: true }] })[0].includes('Version'));
  assert.ok(checkPackagingMetadata({ propsXml: props, projects: [{ path: 'a', xml: proj.replace('</PropertyGroup>', '<Authors>z</Authors></PropertyGroup>'), hasPropsAncestor: true }] })[0].includes('re-declares'));
  assert.deepEqual(checkPackagingMetadata({ propsXml: props, projects: [{ path: 's', xml: '<IsPackable>false</IsPackable>', hasPropsAncestor: false }] }), []);
});

test('readCsprojVersion', () => assert.equal(readCsprojVersion(proj), '1.2.0'));
