import { test, expect, type Page } from '@playwright/test'

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const editor=(page:Page)=>page.locator('.monaco-editor textarea').first()
async function start(page:Page) {
  await page.goto('/')
  await page.getByPlaceholder('My Coding Session').fill('Studio test')
  await page.getByPlaceholder('Anonymous').first().fill('Alex')
  await button(page,'Create Room').click()
  await expect(editor(page)).toBeAttached()
  return page.url()
}

test('replay retains author edits across reload without changing the live file', async ({page,browser})=>{
  const other=await browser.newPage()
  await other.goto(await start(page))
  await expect(editor(other)).toBeAttached()
  await editor(page).focus()
  await page.keyboard.insertText('one')
  await expect(other.locator('.view-lines').first()).toContainText('one')
  await editor(other).focus()
  await other.keyboard.press('End')
  await other.keyboard.insertText('two')
  await expect(page.locator('.view-lines').first()).toContainText('onetwo')
  await page.reload()
  await button(page,'Timeline').click()
  await expect(page.locator('.replay')).toHaveText('onetwo')
  await button(page,'First revision').click()
  await expect(page.locator('.replay')).toHaveText('Empty file')
  await button(page,'Play').click()
  await expect(page.locator('.replay')).toHaveText('one')
  await expect(page.locator('.replay')).toHaveText('onetwo')
  await button(page,'Close').click()
  await expect(other.locator('.view-lines').first()).toContainText('onetwo')
  await other.close()
})

test('opt-in AI, API chat, translation and MCP tool selection',async({page,browser})=>{
  const requests:string[]=[]
  page.on('request',r=>{if(r.url().includes('huggingface.co')) requests.push(r.url())})
  const peer=await browser.newPage()
  await peer.goto(await start(page))
  await button(peer,'Chat').click()
  await editor(page).focus()
  await page.keyboard.insertText('let x=7')
  await button(page,'Assistant').click()
  const choice=page.getByLabel('AI connection')
  await choice.selectOption('local')
  await expect(button(page,'Allow download and use in this room')).toBeVisible()
  if (process.env.CC_PREVIEW) await page.screenshot({path:'test-results/assistant.png'})
  expect(requests).toEqual([])
  let received=''
  await page.route('https://mock.example/ai',async route=>{
    received=route.request().postData() || ''
    const text=received.includes('Translate into')?'Bonjour':'Sample answer'
    await route.fulfill({json:{choices:[{message:{content:text}}]},headers:{'access-control-allow-origin':'*'}})
  })
  await choice.selectOption('api')
  await page.getByLabel('Chat Completions URL').fill('https://mock.example/ai')
  await page.getByLabel('Model ID').fill('demo')
  await button(page,'Connect API').click()
  await page.getByRole('textbox',{name:'Question',exact:true}).fill('What is x?')
  await button(page,'Ask assistant').click()
  await expect(page.locator('.answer')).toHaveText('Sample answer')
  expect(received).not.toContain('let x=7')
  await page.getByLabel(/Include main/).check()
  await button(page,'Ask assistant').click()
  await expect.poll(()=>received).toContain('let x=7')
  await expect(peer.getByText('Sample answer',{exact:false})).toHaveCount(0)
  await button(page,'Share question and reply in chat').click()
  await expect(peer.getByText(/Sample answer/)).toBeVisible()
  await page.getByLabel('Translate new messages').selectOption('French')
  await peer.getByPlaceholder('Message...').fill('Hello')
  await peer.getByPlaceholder('Message...').press('Enter')
  await expect(page.getByText('Bonjour')).toBeVisible()
  await button(page,'Assistant').click()
  await page.getByTitle('Disconnect AI').click()
  await choice.selectOption('mcp')
  await page.route('https://mock.example/mcp',async route=>{
    const {id,method,params}=route.request().postDataJSON()
    const result=method==='tools/list'?{tools:[{name:'complete',inputSchema:{properties:{prompt:{type:'string'}}}}]}:
      {content:[{type:'text',text:'MCP response '+params.arguments.prompt.slice(-5)}]}
    await route.fulfill({json:{jsonrpc:'2.0',id,result},headers:{'access-control-allow-origin':'*'}})
  })
  await page.getByLabel('MCP Streamable HTTP URL').fill('https://mock.example/mcp')
  await button(page,'List MCP tools').click()
  await button(page,'Use selected tool').click()
  await page.getByRole('textbox',{name:'Question',exact:true}).fill('hello')
  await button(page,'Ask assistant').click()
  await expect(page.locator('.answer')).toHaveText('MCP response hello')
  expect(requests).toEqual([])
  await peer.close()
})

test.use({launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']}})
test.describe('peer calls',()=>{
  test('two browsers exchange live video and audio and release tracks',async({page,browser})=>{
    const other=await browser.newPage()
    await other.goto(await start(page))
    for(const p of [page,other]){
      await p.getByRole('button',{name:/^Call/}).click()
      await button(p,'Join with video').click()
      await expect(button(p,'Leave call')).toBeVisible()
    }
    for(const p of [page,other]){
      await expect(p.locator('video')).toHaveCount(2)
      await expect.poll(()=>p.locator('video').evaluateAll(videos=>videos.some(v=>{
        const video=v as HTMLVideoElement
        return !video.muted && video.videoWidth>0 && video.currentTime>0 &&
          (video.srcObject as MediaStream)?.getAudioTracks().some(t=>t.readyState==='live')
      })),{timeout:15000}).toBeTruthy()
    }
    await page.getByTitle('Mute',{exact:true}).click()
    await expect(page.getByTitle('Unmute')).toBeVisible()
    await page.getByTitle('Turn camera off').click()
    await expect(page.getByTitle('Turn camera on')).toBeVisible()
    await button(page,'Leave call').click()
    await expect(other.locator('video')).toHaveCount(1)
    await expect(page.locator('video')).toHaveCount(0)
    await other.close()
  })
})

if(process.env.CC_TEST_INSTALLED==='1') test('installed Qwen answers a sample and translates chat', async ({page,browser})=>{
  test.setTimeout(210000)
  const peer=await browser.newPage()
  await peer.goto(await start(page))
  await button(page,'Assistant').click()
  await button(page,'Allow installed Qwen for this room').click()
  await page.getByRole('textbox',{name:'Question',exact:true}).fill('What does console.log(6 * 7) print? Return only the number.')
  await button(page,'Ask assistant').click()
  await expect(page.locator('.answer')).toContainText('42',{timeout:170000})
  await button(page,'Chat').click()
  await page.getByLabel('Translate new messages').selectOption('French')
  await button(peer,'Chat').click()
  await peer.getByPlaceholder('Message...').fill('Hello everyone')
  await peer.getByPlaceholder('Message...').press('Enter')
  await expect(page.getByText(/Bonjour|Salut/i)).toBeVisible({timeout:30000})
  await peer.close()
})
