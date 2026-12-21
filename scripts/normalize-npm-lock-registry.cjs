const fs = require('node:fs');
const path = require('node:path');

const lockPath = path.resolve(process.cwd(), 'package-lock.json');
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
const internalRegistry = /^https?:\/\/package-firewall\.replit\.(?:internal|local)\/npm\//;
let normalizedCount = 0;

for (const entry of Object.values(lock.packages ?? {})) {
  if (typeof entry.resolved === 'string' && internalRegistry.test(entry.resolved)) {
    entry.resolved = entry.resolved.replace(
      internalRegistry,
      'https://registry.npmjs.org/',
    );
    normalizedCount += 1;
  }
}

const remainingInternalUrls = Object.values(lock.packages ?? {}).filter(
  (entry) =>
    typeof entry.resolved === 'string' &&
    /^https?:\/\/package-firewall\.replit\.(?:internal|local)\//.test(entry.resolved),
).length;

if (remainingInternalUrls > 0) {
  throw new Error(`Found ${remainingInternalUrls} unsupported internal registry URLs`);
}

if (normalizedCount > 0) {
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
}

console.log(`Normalized ${normalizedCount} package lock registry URL(s) for Docker builds.`);
