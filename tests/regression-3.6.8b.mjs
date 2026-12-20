import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));

const displayVersion = read('VERSION').trim();
assert.match(displayVersion, /^(?:3\.6\.8[a-z]?|3\.7\.0[a-z]?|4\.\d+\.\d+[a-z]?)$/, 'Historical 3.6.8 regression must remain valid on later HGR 4.x releases');
const npmVersion = displayVersion.replace(/^(\d+\.\d+\.\d+)([a-z])$/, '$1-$2')
for (const file of ['package.json','client/package.json','server/package.json','shared/package.json','desktop/package.json']) {
  assert.equal(json(file).version, npmVersion, `${file} version mismatch`);
}

const rootPackage = json('package.json');
assert.deepEqual(rootPackage.overrides, {
  postcss: '8.5.26',
  nanoid: '3.3.18',
  picomatch: '4.0.7',
  esbuild: '0.28.1',
  qs: '6.17.2',
  'proxy-addr': '2.0.8',
  'source-map-js': '1.2.2',
  semver: '6.3.2',
}, 'security overrides must stay pinned');
assert.equal(rootPackage.engines?.node, '>=20.19.0', 'Vite 7 Node floor must be enforced');

const clientPackage = json('client/package.json');
assert.equal(clientPackage.dependencies?.vite, '7.3.8', 'Vite 7.3.8 security patch floor must remain pinned');
assert.equal(clientPackage.dependencies?.['@vitejs/plugin-react'], '5.2.0', 'React Vite plugin floor regressed');

const lock = json('package-lock.json');
// Check every installed copy. A second, nested ws or qs can bypass a root-only pin.
for (const [name, version] of Object.entries({
  'engine.io': '6.6.13', 'engine.io-client': '6.6.9', 'socket.io-adapter': '2.5.9',
  ws: '8.23.2', qs: rootPackage.overrides.qs,
  vite: clientPackage.dependencies.vite, semver: rootPackage.overrides.semver,
})) {
  const copies = Object.entries(lock.packages).filter(([path]) =>
    path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`));
  assert.ok(copies.length, `Missing ${name} in lockfile`);
  for (const [path, entry] of copies) assert.equal(entry.version, version, `${path} security pin`);
}
for (const [name, version] of Object.entries({
  postcss: '8.5.26',
  nanoid: '3.3.18',
  picomatch: '4.0.7',
  esbuild: '0.28.1',
  'proxy-addr': '2.0.8',
  'source-map-js': '1.2.2',
  vite: '7.3.8',
  '@vitejs/plugin-react': '5.2.0',
  '@rolldown/pluginutils': '1.0.0-rc.3',
  'react-refresh': '0.18.0',
})) {
  assert.equal(lock.packages?.[`node_modules/${name}`]?.version, version, `${name} lockfile security/toolchain floor regressed`);
}
assert.ok(!Object.keys(lock.packages || {}).some((path) => path.startsWith('node_modules/vite/node_modules/esbuild')), 'Vite must not carry a private stale esbuild copy');
assert.match(lock.packages['node_modules/vite']?.dependencies?.esbuild || '', /0\.28\.0/, 'Vite must accept the pinned esbuild 0.28 line');

const oracleInstaller = read('tests/dev-tools/Oracle Quick Deploy/quick-install.sh');
// 3.6.8c supersedes 3.6.8b's moderate threshold while retaining a registry-backed audit gate.
assert.match(oracleInstaller, /npm audit --audit-level=(?:moderate|high)/, 'Oracle deploy must retain a registry-backed audit gate');

console.log('Halieus Game Room 3.6.8b npm security regression: PASS');
