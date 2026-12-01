// Vercel runs /api as native Node ES modules ("type": "module"), which require
// file extensions on relative imports. tsx and tsc accept extensionless paths,
// so this guard catches what the other tests can't: an import that loads
// locally but crashes in production with ERR_MODULE_NOT_FOUND.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts')) files.push(p);
  }
};
walk('api');

let bad = 0;
const re = /(?:import|export)[^'"]*from\s*['"](\.{1,2}\/[^'"]+)['"]/g;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(re)) {
    if (!m[1].endsWith('.js')) { console.log(`FAIL ${f}: relative import '${m[1]}' needs a .js extension`); bad++; }
  }
}
console.log(`esm import check: ${files.length} api files, ${bad} problem(s)`);
if (bad) process.exit(1);
