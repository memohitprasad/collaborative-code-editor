import { env, pipeline } from '@huggingface/transformers'
import wasm from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url'
import mjs from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url'

env.allowLocalModels=false
if(env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths={wasm:new URL(wasm,location.href).href,mjs:new URL(mjs,location.href).href}
  env.backends.onnx.wasm.numThreads=1
}
async function load() {
  const gpu = (navigator as Navigator & {gpu?:{requestAdapter:()=>Promise<unknown>}}).gpu
  const adapter=await gpu?.requestAdapter().catch(()=>null)
  return pipeline('text-generation','onnx-community/Qwen3.5-0.8B-Text-ONNX',{
    revision:'25cdf33f386b487a25f3d743e86442517bdb77ff',
    device:adapter?'webgpu':'wasm',dtype:'q4',
    progress_callback:(event)=>{
      if(event.status==='progress' && event.total>1000000)
        self.postMessage({progress:event.file+' · '+Math.round(event.progress)+'%'})
    }
  })
}

let generator:Awaited<ReturnType<typeof load>>
self.onmessage=async ({data})=>{
  try {
    if(data.setup) {
      generator=await load()
      self.postMessage({ready:true})
      return
    }
    const result=await generator([{role:'system',content:data.instruction},{role:'user',content:data.input}],{
      do_sample:false,max_new_tokens:data.limit,tokenizer_encode_kwargs:{enable_thinking:false}
    })
    const messages=result[0].generated_text
    const text=String(messages[messages.length-1]?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g,'').trim()
    self.postMessage({text})
  } catch(error) {
    self.postMessage({error:error instanceof Error?error.message:'Local generation failed'})
  }
}
