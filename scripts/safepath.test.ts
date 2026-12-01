import { isSafeReturnPath } from '../src/lib/safePath';
const ok = ['/deal/abc-123', '/pipeline?view=list&stage=funded', '/deals?stage=closing', '/account'];
const bad = ['//evil.com', '/\\evil.com', '/\\/evil.com', '\\\\evil.com', 'https://evil.com', 'evil.com', '/\tevil', '/x y', '/a\\b', '', null, undefined, '/' + 'a'.repeat(600)];
let fails = 0;
for (const p of ok) if (!isSafeReturnPath(p)) { console.log('FAIL should accept', JSON.stringify(p)); fails++; }
for (const p of bad) if (isSafeReturnPath(p as any)) { console.log('FAIL should reject', JSON.stringify(p)); fails++; }
if (fails) process.exit(1);
console.log('All return-path checks passed');
