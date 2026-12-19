// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Runs the end-to-end suite with node --test, one file and one browser at a time.
//   PLAYWRIGHT_MODULE=… PMTILES_BIN=… TILES_DIR=… node tests/e2e/run.mjs
// Optional: BROWSERS=chromium,webkit WIDTHS=390,1280 TEST_PATTERN=<regexp>. Telemetry of every tool stays off.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

for (const k of ['PLAYWRIGHT_MODULE', 'PMTILES_BIN', 'TILES_DIR']) {
  if (!process.env[k]) { console.error(`set ${k} (see tests/e2e/harness.mjs)`); process.exit(2); }
}
const file = fileURLToPath(new URL('./s0.e2e.mjs', import.meta.url));
const pattern = process.env.TEST_PATTERN ? ['--test-name-pattern', process.env.TEST_PATTERN] : [];
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=spec', ...pattern, file], {
  stdio: 'inherit', env: { ...process.env, DO_NOT_TRACK: '1' },
});
process.exit(r.status ?? 1);
