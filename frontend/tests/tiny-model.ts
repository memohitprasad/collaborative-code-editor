// Small deterministic llama-shaped test fixture with no trained weights.
// Any prompt ending in a token other than "x" produces "x" then end-of-text.
// Exercises the real local GGUF loader and WASM generation without a download.
export function tinyModel() {
  const u32=(n:number)=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
  const u64=(n:number)=>Buffer.concat([u32(n),u32(0)])
  const str=(s:string)=>Buffer.concat([u64(Buffer.byteLength(s)),Buffer.from(s)])
  const f32=(n:number)=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b}
  const array=(type:number,values:Buffer[])=>Buffer.concat([u32(type),u64(values.length),...values])
  const meta:Buffer[]=[]
  function field(name:string,type:number,value:Buffer){
    meta.push(Buffer.concat([str(name),u32(type),value]))
  }
  const tokens=['<unk>','<s>','</s>',...Array.from({length:256},(_,i)=>'<0x'+i.toString(16).toUpperCase().padStart(2,'0')+'>'),'▁',...'abcdefghijklmnopqrstuvwxyz!?']
  const x=tokens.indexOf('x')
  field('general.architecture',8,str('llama'))
  field('general.name',8,str('CodeCollab test fixture'))
  for(const [key,value] of Object.entries({'context_length':4096,'embedding_length':32,'block_count':1,
    'feed_forward_length':64,'attention.head_count':1,'attention.head_count_kv':1,'rope.dimension_count':32}))
    field('llama.'+key,4,u32(value))
  field('llama.attention.layer_norm_rms_epsilon',6,f32(0.00001))
  field('tokenizer.ggml.model',8,str('llama'))
  field('tokenizer.ggml.tokens',9,array(8,tokens.map(str)))
  field('tokenizer.ggml.scores',9,array(6,tokens.map(()=>f32(0))))
  field('tokenizer.ggml.token_type',9,array(5,tokens.map((_,i)=>u32(i===0?2:i<3?3:i<259?6:1))))
  field('tokenizer.ggml.bos_token_id',4,u32(1))
  field('tokenizer.ggml.eos_token_id',4,u32(2))
  field('tokenizer.ggml.unknown_token_id',4,u32(0))
  field('tokenizer.chat_template',8,str("{% for message in messages %}{{ message['content'] }}{% endfor %}a"))
  const headers:Buffer[]=[],data:Buffer[]=[]
  let offset=0
  function tensor(name:string,shape:number[]){
    const buf=Buffer.alloc(4*shape.reduce((n,v)=>n*v,1))
    headers.push(Buffer.concat([str(name+'.weight'),u32(shape.length),...shape.map(u64),u32(0),u64(offset)]))
    offset+=buf.length
    data.push(buf)
    return new Float32Array(buf.buffer,buf.byteOffset,buf.length/4)
  }
  const embed=tensor('token_embd',[32,tokens.length])
  for(let i=0;i<tokens.length;i++) embed[i*32+(i===x?1:0)]=1
  const output=tensor('output',[32,tokens.length])
  output[x*32]=10
  output[2*32+1]=10
  tensor('output_norm',[32]).fill(1)
  tensor('blk.0.attn_norm',[32]).fill(1)
  for(const key of ['q','k','v','output']) tensor('blk.0.attn_'+key,[32,32])
  tensor('blk.0.ffn_norm',[32]).fill(1)
  tensor('blk.0.ffn_gate',[32,64])
  tensor('blk.0.ffn_down',[64,32])
  tensor('blk.0.ffn_up',[32,64])
  const header=Buffer.concat([Buffer.from('GGUF'),u32(3),u64(headers.length),u64(meta.length),...meta,...headers])
  return Buffer.concat([header,Buffer.alloc((32-header.length%32)%32),...data])
}
