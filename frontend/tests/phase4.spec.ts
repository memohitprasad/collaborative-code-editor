import {tinyModel} from './tiny-model'
import { test, expect, type Page } from '@playwright/test'

const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const canvas=(p:Page)=>p.getByLabel('Drawing canvas')
async function room(p:Page){
  await p.goto('/')
  await p.getByPlaceholder('My Coding Session').fill('Studio')
  await button(p,'Create Room').click()
  await expect(p.locator('.monaco-editor textarea').first()).toBeAttached()
  return p.url()
}

test('choose, consent, switch and remove local models without uploading files',async ({page})=>{
  const requests:string[]=[]
  const downloads:string[]=[]
  const sample=tinyModel()
  await page.route('https://models.example/**',async route=>{
    downloads.push(route.request().url())
    await route.fulfill({body:sample,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/octet-stream'}})
  })
  page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/local-model')) requests.push(req.url())})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await room(page)
  await button(page,'Assistant').click()
  if(process.env.CC_TEST_INSTALLED==='1'){
    await button(page,'Remove model').click()
    await button(page,'Confirm removal').click()
  }
  const files=page.getByLabel('Pick GGUF files')
  await files.setInputFiles({name:'broken.gguf',mimeType:'application/octet-stream',buffer:Buffer.from('bad')})
  await expect(page.locator('.library').getByRole('alert')).toContainText('supported GGUF')
  await files.setInputFiles(['one','two'].map(name=>({name:name+'.gguf',mimeType:'application/octet-stream',buffer:sample})))
  const choices=page.getByLabel('Selected model')
  await expect(choices.locator('option')).toHaveCount(2)
  await choices.selectOption({index:1})
  await expect(page.locator('.model-info strong')).toHaveText('two.gguf')
  await button(page,'Remove model').click()
  await button(page,'Confirm removal').click()
  await expect(page.locator('.model-info strong')).toHaveText('one.gguf')
  await page.getByText('Download another model').click()
  await page.getByLabel('HTTPS model link').fill('https://models.example/helper.gguf')
  await button(page,'Review download').click()
  await expect(button(page,'Confirm download')).toBeVisible()
  expect(downloads).toEqual([])
  await button(page,'Confirm download').click()
  await expect(page.locator('.model-info strong')).toHaveText('helper.gguf')
  expect(downloads).toHaveLength(1)
  await page.reload()
  await button(page,'Assistant').click()
  await expect(page.locator('.model-info strong')).toHaveText('helper.gguf')
  await expect(choices.locator('option')).toHaveCount(1)
  await button(page,'Allow and use model').click()
  await expect(button(page,'Change model')).toBeVisible({timeout:12000})
  await button(page,'Change model').click()
  await button(page,'Remove model').click()
  await button(page,'Confirm removal').click()
  await page.reload()
  await button(page,'Assistant').click()
  await expect(page.getByText('No model selected.',{exact:false})).toBeVisible()
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

test('shared board syncs simultaneous drawings, moves, pins and erases across refresh',async({page,browser})=>{
  const peer=await browser.newPage()
  const url=await room(page)
  await peer.goto(url)
  const errors:string[]=[]
  for(const p of [page,peer]){
    p.on('pageerror',e=>errors.push(e.message))
    await button(p,'Collaboration board').click()
    await expect(canvas(p)).toBeVisible()
  }
  async function drag(p:Page,tool:string,x:number,y:number,u:number,v:number){
    await button(p,tool).click()
    const b=(await canvas(p).boundingBox())!
    await p.mouse.move(b.x+x*b.width,b.y+y*b.height)
    await p.mouse.down()
    await p.mouse.move(b.x+u*b.width,b.y+v*b.height,{steps:10})
    await p.mouse.up()
  }
  await Promise.all([drag(page,'Rectangle',.15,.25,.34,.45),drag(peer,'Arrow',.38,.35,.57,.35)])
  await drag(page,'Pen',.15,.7,.6,.85)
  for(const p of [page,peer]) await expect(p.locator('[data-board-id]')).toHaveCount(3)
  await drag(peer,'Select and move',.2,.3,.25,.35)
  await expect.poll(async()=>Number(await page.locator('[data-kind=box] rect').getAttribute('x'))).toBeGreaterThan(230)
  await button(page,'Sticky note').click()
  await canvas(page).click()
  await page.getByLabel('Note text').fill('Cart service')
  await button(page,'Add note').click()
  await expect(peer.getByText('Cart service')).toBeVisible()
  if(process.env.CC_PREVIEW) await page.screenshot({path:'test-results/board.png'})
  await button(page,'Pin active file').click()
  const size=(await canvas(page).boundingBox())!
  await canvas(page).click({position:{x:size.width*.72,y:size.height*.29}})
  await peer.getByText('↗ main.js').click()
  await expect(peer.locator('.monaco-editor textarea').first()).toBeVisible()
  await expect(canvas(page)).toBeVisible()
  await button(page,'Eraser').click()
  await page.getByText('Cart service').click()
  await expect(page.getByText('Cart service')).toHaveCount(0)
  await page.reload()
  await button(page,'Collaboration board').click()
  await expect(page.locator('[data-board-id]')).toHaveCount(4)
  await expect(page.getByText('Cart service')).toHaveCount(0)
  await page.setViewportSize({width:390,height:844})
  await button(page,'Zoom in').click()
  await expect(button(page,'150%')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390)
  expect(errors).toEqual([])
  await peer.close()
})

test('read-only room members cannot mutate board items',async({page,browser})=>{
  const peer=await browser.newPage()
  for(const [p,username] of [[page,'boardadmin'],[peer,'boardviewer']] as const){
    expect((await p.request.post('/api/v1/signup',{data:{username,password:'board-12345-test'}})).ok()).toBe(true)
  }
  const {roomCode,joinUrl}=await (await page.request.post('/api/v1/rooms',{data:{name:'Design',language:'javascript',maxUsers:5}})).json()
  await page.request.post('/api/v1/rooms/'+roomCode+'/members',{data:{username:'boardviewer',role:'viewer'}})
  await page.goto(joinUrl)
  await peer.goto(page.url())
  await button(peer,'Collaboration board').click()
  await expect(button(peer,'Pen')).toHaveCount(0)
  const msg=await peer.evaluate(code=>new Promise<string>(resolve=>{
    const ws=new WebSocket('ws://'+location.host+'/ws/'+code)
    ws.onopen=()=>ws.send(JSON.stringify({type:'board',action:'add',kind:'pen',color:1,points:[1,2,3,4]}))
    ws.onmessage=e=>{
      if(typeof e.data!=='string')return
      const data=JSON.parse(e.data)
      if(data.type==='notice'){ws.close();resolve(data.message)}
    }
  }),roomCode)
  expect(msg).toContain('only read')
  await peer.close()
})

test('a local GGUF runs in the browser only after consent',async({page})=>{
  await room(page)
  const requests:string[]=[]
  const errors:string[]=[]
  page.on('request',r=>{if(r.url().includes('wllama') || (r.url().startsWith('https:'))) requests.push(r.url())})
  page.on('pageerror',e=>errors.push(e.message))
  await button(page,'Assistant').click()
  await page.getByLabel('Pick GGUF files').setInputFiles({name:'tiny.gguf',mimeType:'application/octet-stream',buffer:tinyModel()})
  await expect(page.locator('.model-info strong')).toHaveText('tiny.gguf')
  expect(requests).toEqual([])
  await button(page,'Allow and use model').click()
  await expect(button(page,'Change model')).toBeVisible({timeout:12000})
  await page.getByLabel('Question',{exact:true}).fill('test')
  await button(page,'Ask assistant').click()
  await expect(page.locator('.answer')).toHaveText('x',{timeout:10000})
  expect(requests.some(url=>url.includes('wllama') && url.endsWith('.wasm'))).toBe(true)
  expect(requests.filter(url=>url.startsWith('https:'))).toEqual([])
  await button(page,'Change model').click()
  await expect(page.locator('.model-info strong')).toHaveText('tiny.gguf')
  expect(errors).toEqual([])
})

test('folder access is opt-in and skips other file types and subfolders',async({page})=>{
  await room(page)
  // Simulate a user granting access to a browser sandbox directory.
  await page.evaluate(async bytes=>{
    const root=await navigator.storage.getDirectory()
    const dir=await root.getDirectoryHandle('models',{create:true})
    await dir.getDirectoryHandle('subfolder',{create:true})
    for(const name of ['readme.txt','invalid.gguf','chosen.gguf']){
      const handle=await dir.getFileHandle(name,{create:true})
      const stream=await handle.createWritable()
      await stream.write(name==='invalid.gguf'?'invalid':new Uint8Array(bytes))
      await stream.close()
    }
    Object.defineProperty(window,'showDirectoryPicker',{value:async()=>dir})
  },Array.from(tinyModel()))
  await button(page,'Assistant').click()
  await expect(page.getByText('chosen.gguf')).toHaveCount(0)
  await button(page,'Choose folder').click()
  await expect(page.locator('.model-info strong')).toHaveText('chosen.gguf')
  await expect(page.getByLabel('Selected model')).not.toContainText(/readme|invalid|subfolder/)
  await expect(button(page,'Allow and use model')).toBeVisible()
  if(process.env.CC_PREVIEW) await page.screenshot({path:'test-results/models.png'})
})

test('removing browser Qwen preserves unrelated cached files',async({page})=>{
  await room(page)
  await page.evaluate(async()=>{
    const cache=await caches.open('transformers-cache')
    await cache.put('https://huggingface.co/onnx-community/Qwen3.5-0.8B-Text-ONNX/resolve/main/config.json',new Response('{}'))
    await cache.put('/other',new Response('unrelated'))
  })
  await button(page,'Assistant').click()
  await page.getByLabel('AI connection').selectOption('local')
  await button(page,'Remove browser Qwen cache').click()
  await button(page,'Confirm removal').click()
  await expect(page.getByText('Browser Qwen cache removed.')).toBeVisible()
  expect(await page.evaluate(async()=> (await (await caches.open('transformers-cache')).keys())
    .map(key=>new URL(key.url).pathname))).toEqual(['/other'])
})
