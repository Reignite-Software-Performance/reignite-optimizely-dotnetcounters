// Weekly drift check: main's csproj version vs nuget.org latest. Claude-free.
// Threshold lives in scripts/release-config.json (driftThresholdDays).
import { packablePackages, fetchPublishedVersions, git, config } from './_io.mjs';
import { evaluateDrift } from './release-lib.mjs';

function versionSetAt(path, version) {
  // Oldest commit on main that introduced the current <Version> value.
  const out = git('log', 'origin/main', '--format=%cI', `-S<Version>${version}</Version>`, '--', path);
  const lines = out.split('\n').filter(Boolean);
  return lines.length ? lines[lines.length - 1] : null;
}

let failing = false;
for (const p of packablePackages()) {
  const r = evaluateDrift({
    id: p.id, mainVersion: p.version, nugetVersions: await fetchPublishedVersions(p.id),
    versionSetAt: versionSetAt(p.path, p.version), now: new Date().toISOString(), thresholdDays: config.driftThresholdDays,
  });
  const level = r.failing ? 'error' : r.status.startsWith('ahead') ? 'warning' : 'notice';
  console.log(`::${level}::${r.message}`);
  failing ||= r.failing;
}
process.exit(failing ? 1 : 0);
