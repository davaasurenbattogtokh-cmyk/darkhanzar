import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {connectForMigration} from '../server/node/migrate.mjs';

test('PM2 loads the app .env even when the daemon starts in another directory', t => {
  const base = mkdtempSync(path.join(tmpdir(), 'darkhanzar-pm2-'));
  t.after(() => rmSync(base, {recursive: true, force: true}));
  const app = path.join(base, 'app');
  const config = path.join(app, 'deploy', 'ecosystem.config.cjs');
  mkdirSync(path.dirname(config), {recursive: true});
  copyFileSync(new URL('../deploy/ecosystem.config.cjs', import.meta.url), config);
  writeFileSync(path.join(base, '.env'), 'APP_ORIGIN=https://wrong.invalid\n');
  writeFileSync(path.join(app, '.env'), 'APP_ORIGIN=https://app.invalid\n');

  const {apps} = createRequire(import.meta.url)(config);
  const target = apps.find(item => item.name === 'darkhanzar');
  assert.equal(target.cwd, app);
  const args = [target.node_args].flat();
  const origin = execFileSync(process.execPath, [...args, '-p', 'process.env.APP_ORIGIN'], {
    cwd: base, env: {NODE_ENV: 'production'}, encoding: 'utf8',
  });
  assert.equal(origin.trim(), 'https://app.invalid');
});

test('startup tolerates a late MySQL listener and returns the first connection', async () => {
  const connection = {};
  let attempts = 0;
  const waits = [];
  const pool = {async getConnection() {
    if (++attempts < 3) throw Object.assign(new Error(), {code: 'ECONNREFUSED'});
    return connection;
  }};
  assert.equal(await connectForMigration(pool, ms => waits.push(ms)), connection);
  assert.deepEqual(waits, [2000, 2000]);
  assert.equal(attempts, 3);
});

test('startup limits connection retries and propagates access errors immediately', async () => {
  for (const [code, retries] of [['ECONNREFUSED', 15], ['ER_ACCESS_DENIED_ERROR', 0]]) {
    const error = Object.assign(new Error(), {code});
    let delays = 0;
    const pool = {async getConnection() { throw error; }};
    await assert.rejects(connectForMigration(pool, () => delays++), e => e === error);
    assert.equal(delays, retries);
  }
});
