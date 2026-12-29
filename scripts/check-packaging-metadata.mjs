import { readFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { repoRoot, findCsprojs, hasPropsAncestor } from './_io.mjs';
import { checkPackagingMetadata, checkCopyrightYears, checkPackageIcon, YEAR_CHECKED_FILES } from './release-lib.mjs';

const readIf = (f, enc) => (existsSync(join(repoRoot, f)) ? readFileSync(join(repoRoot, f), enc) : null);
const propsXml = readIf('Directory.Build.props', 'utf8');
const errors = [
  ...checkPackagingMetadata({
    propsXml,
    projects: findCsprojs().map((p) => ({ path: relative(repoRoot, p).replaceAll('\\', '/'), xml: readFileSync(p, 'utf8'), hasPropsAncestor: hasPropsAncestor(p) })),
  }),
  ...checkCopyrightYears(Object.fromEntries(YEAR_CHECKED_FILES.map((f) => [f, readIf(f, 'utf8')]))),
  ...(propsXml ? checkPackageIcon(propsXml, readIf('packaging/icon.png')) : []),
];
if (errors.length) { for (const e of errors) console.error(`::error::${e}`); process.exit(1); }
console.log('packaging metadata ok');
