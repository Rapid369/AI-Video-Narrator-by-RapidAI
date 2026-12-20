// The only runnable network transport in this build targets a temporary,
// nonce-protected loopback fixture. No endpoint argument, redirects, cloud keys
// or paid mode. A production transport requires a separate implementation.
import {livePlan} from '../providers.mjs'
import {SpeechCollector} from './collector.mjs'

export function localTransport(port,nonce){
  if(!Number.isInteger(port)||port<1024||port>65535||typeof nonce!=='string'||!/^[a-f0-9]{48}$/.test(nonce))
    throw Error('invalid fixture')
  const origin='127.0.0.1:'+port
  const domain='http://'+origin+'/v1/'
  const endpoint='ws://'+origin+'/v1/realtime?model=gpt-realtime-2.1-mini'

  async function request(path,body,expected,signal){
    const timer=AbortSignal.timeout(3000)
    const r=await fetch(domain+path,{
      method:'POST',redirect:'error',credentials:'omit',
      headers:{'content-type':'application/json','x-rehearsal':nonce},
      signal:signal?AbortSignal.any([signal,timer]):timer,
      body:JSON.stringify(body)
    })
    if(r.status!==expected || r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'){
      await r.body?.cancel()
      throw Error('unexpected session or response status')
    }
    let size=0
    const buffers=[]
    for await(const chunk of r.body){
      size+=chunk.byteLength
      if(size>65536)throw Error('reply too large')
      buffers.push(chunk)
    }
    return JSON.parse(Buffer.concat(buffers).toString('utf8'))
  }

  async function exchange(sdp,signal){
    if(typeof sdp!=='string'||sdp.length>32768||!sdp.startsWith('v=0')||
       !sdp.includes('m=video ')||!sdp.includes('H264/90000')||
       !sdp.includes('m=audio ')||!sdp.includes('m=application '))throw Error('incomplete offer')
    const {session}=livePlan().body
    const reply=await request('live/sessions',{session,transport:{type:'webrtc',sdp}},201,signal)
    if(typeof reply?.session?.id!=='string'||!reply.session.id||
       reply.transport?.type!=='webrtc'||typeof reply.transport.sdp!=='string'||!reply.transport.sdp.startsWith('v=0'))throw Error('invalid answer')
    return reply.transport.sdp
  }
  function propose(plan,signal){
    if(plan?.dryRun!==true||plan.body?.model!=='gpt-6.3-astra'||
       plan.body.store!==false||plan.body.tools||plan.body.text?.format?.strict!==true)
      throw Error('only planned proposals')
    return request('responses',plan.body,200,signal)
  }

  // One connection per deterministic fixture, so parallel cues cannot share
  // state. Collector correlates audio with the exact cue before monitoring.
  function render(plan,signal){
    if(!plan?.dryRun||plan.url!=='wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini')
      throw Error('bad speech plan')
    const collector=new SpeechCollector(plan)
    const start=performance.now()
    const elapsed=()=>Math.round(performance.now()-start)
    return new Promise(resolve=>{
      if(signal?.aborted)return resolve({status:'discard',reason:'aborted'})
      const socket=new WebSocket(endpoint,['fixture-'+nonce])
      let ended=false,firstChunkMs=null
      const timer=setTimeout(()=>stop({status:'discard',reason:'deadline'}),plan.cue.expiresMs-plan.createdMs)
      function stop(outcome){
        if(ended)return
        ended=true
        if(outcome.status!=='producer_review')collector.cancel()
        clearTimeout(timer)
        signal?.removeEventListener('abort',cancel)
        socket.close()
        resolve({...outcome,firstChunkMs,totalMs:elapsed()})
      }
      const cancel=()=>stop({status:'discard',reason:'aborted'})
      signal?.addEventListener('abort',cancel,{once:true})
      socket.addEventListener('error',()=>stop({status:'discard',reason:'socket error'}))
      socket.addEventListener('close',()=>stop({status:'discard',reason:'disconnected'}))
      socket.addEventListener('message',msg=>{
        if(ended)return
        try{
          if(typeof msg.data!=='string'||msg.data.length>262144)throw Error()
          const e=JSON.parse(msg.data)
          if(e.type==='response.output_audio.delta'&&firstChunkMs===null)firstChunkMs=elapsed()
          const result=collector.push(e,plan.createdMs+elapsed())
          if(result)return stop(result)
          if(e.type==='session.created')socket.send(JSON.stringify(plan.setup))
          if(e.type==='session.updated')socket.send(JSON.stringify(plan.event))
        }catch{stop({status:'discard',reason:'invalid message'})}
      })
    })
  }
  return Object.freeze({exchange,propose,render})
}
