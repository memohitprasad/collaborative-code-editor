import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

test('restart preserves saved text and merges offline edits', async ({ page, request }, info) => {
  const origin = 'http://127.0.0.1:4318'
  async function start() {
    const child = spawn(process.execPath, ['server.mjs'], {
      env: { ...process.env, HOST: '127.0.0.1', PORT: '4318', DATA_DIR: info.outputPath('data'), PUBLIC_ORIGIN: origin },
      windowsHide: true,
    })
    await Promise.race([
      once(child.stdout, 'data'),
      once(child, 'exit').then(() => { throw Error('Test server stopped') }),
    ])
    return async () => {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
  }
  let stop = await start()
  try {
    const res = await request.post(origin + '/api/v1/rooms', { data: { name: 'Restart', language: 'javascript', maxUsers: 3 } })
    const { joinUrl, roomCode } = await res.json()
    const saved = async () => (await (await request.get(origin + '/api/v1/rooms/' + roomCode + '/document')).json()).content
    await page.goto(origin + joinUrl)
    await page.locator('.monaco-editor textarea').first().focus()
    await page.keyboard.insertText('first')
    await expect.poll(saved).toBe('first')
    await page.keyboard.press('Control+Alt+m')
    await page.getByLabel('Review comment').fill('Revisit after restart')
    await page.getByRole('button',{name:'Post review'}).click()
    await expect(page.getByText('Revisit after restart')).toBeVisible()
    await page.getByRole('button',{name:'Close panel'}).click()
    await page.locator('.monaco-editor textarea').first().focus()
    await page.keyboard.press('Control+End')
    await stop()
    await expect(page.getByText(/Reconnecting/)).toBeVisible()
    await page.keyboard.insertText(' second')
    stop = await start()
    await expect.poll(saved).toBe('first')
    await expect(page.getByText('Connected', { exact: true })).toBeVisible()
    await expect.poll(saved).toBe('first second')
    await page.reload()
    await page.getByRole('button',{name:'Review',exact:true}).click()
    await expect(page.getByText('Revisit after restart')).toBeVisible()
    await expect(page.locator('.review-pin').first()).toBeVisible()
  } finally {
    await stop()
  }
})
