import { defineConfig } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const baseURL = 'http://127.0.0.1:4317'
export default defineConfig({
  testDir: 'tests',
  timeout: 60000,
  use: { baseURL, channel: process.env.BROWSER_CHANNEL },
  webServer: {
    command: 'node server.mjs',
    url: baseURL + '/healthz',
    env: { HOST: '127.0.0.1', PORT: '4317', PUBLIC_ORIGIN: baseURL,
      DATA_DIR: mkdtempSync(join(tmpdir(), 'codecollab-test-')) },
  },
})
