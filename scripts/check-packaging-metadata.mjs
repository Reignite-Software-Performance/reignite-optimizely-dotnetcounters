import { readFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { repoRoot, findCsprojs, hasPropsAncestor } from './_io.mjs';
import { checkPackagingMetadata } from './release-lib.mjs';

const propsPath = join(repoRoot, 'Directory.Build.props');
const errors = checkPackagingMetadata({
  propsXml: existsSync(propsPath) ? readFileSync(propsPath, 'utf8') : null,
  projects: findCsprojs().map((p) => ({ path: relative(repoRoot, p).replaceAll('\\', '/'), xml: readFileSync(p, 'utf8'), hasPropsAncestor: hasPropsAncestor(p) })),
});
if (errors.length) { for (const e of errors) console.error(`::error::${e}`); process.exit(1); }
console.log('packaging metadata ok');
