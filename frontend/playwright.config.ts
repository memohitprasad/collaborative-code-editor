import { defineConfig } from '@playwright/test'
import { mkdtempSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const baseURL = 'http://127.0.0.1:4317'
const data = mkdtempSync(join(tmpdir(), 'codecollab-test-'))
const live = process.env.CC_TEST_INSTALLED === '1'
if(live) copyFileSync('data/local-ai.json',join(data,'local-ai.json'))
export default defineConfig({
  testDir: 'tests',
  timeout: 60000,
  use: { baseURL, channel: process.env.BROWSER_CHANNEL },
  webServer: {
    command: 'node server.mjs',
    url: baseURL + '/healthz',
    env: { HOST: '127.0.0.1', PORT: '4317', PUBLIC_ORIGIN: live ? '' : baseURL,
      DATA_DIR: data },
  },
})
