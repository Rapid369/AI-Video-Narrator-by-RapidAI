// A preview-only lane. Session IDs and official event objects must come from
// the trusted Stream instance. No function in this module can route to program.
import {speechPlan} from '../providers.mjs'
import {speech} from '../core.mjs'

export class PreviewDesk {
  #scope
  #render
  #events=new Map()
  #crossings=new Set()
  #muted=false
  #closed=false
  #last=-1

  constructor(session,render){
    if(typeof session!=='string'||!/^demo-[a-z0-9-]{1,36}$/.test(session)||typeof render!=='function')
      throw Error('invalid monitor')
    this.#scope=session
    this.#render=render
  }
  #stop(item){
    item.abort.abort()
    item.bytes?.fill(0)
    item.bytes=null
    item.status='void'
  }
  mute(value){
    if(typeof value!=='boolean'||this.#closed)throw Error('invalid mute')
    this.#muted=value
    if(value)for(const e of this.#events.values()){
      if(['pending','ready'].includes(e.status))this.#stop(e)
    }
  }
  close(){
    if(this.#closed)return
    this.mute(true)
    this.#events.clear()
    this.#crossings.clear()
    this.#closed=true
  }
  async enqueue(e,now){
    const reject=reason=>({status:'discard',reason})
    if(this.#closed || !e || e.confirmed!==true || !Number.isSafeInteger(e.t) || e.t<0 ||
       e.id!==this.#scope+':'+e.t || this.#events.has(e.id) || e.t<=this.#last ||
       !Number.isSafeInteger(now) || now<e.t || e.expiresMs!==e.t+2500 ||
       this.#events.size>=2048)return reject('out of scope or duplicate')
    const isGoal=e.kind==='goal' && e.text===speech[0] && e.board==='10'
    const correction=e.kind==='correction' && e.text===speech[1] && e.board==='00'
    if(!isGoal&&!correction)return reject('unrecognized event')
    if(isGoal){
      const crossing=typeof e.crossing==='string'?Number(e.crossing.split(':')[1]):NaN
      if(!Number.isSafeInteger(crossing)||crossing<0||e.crossing!==this.#scope+':'+crossing||
         crossing>e.t||e.t-crossing>1400||this.#crossings.has(e.crossing))return reject('invalid or repeated crossing')
      this.#crossings.add(e.crossing)
    }
    const old=correction?this.#events.get(e.ref):null
    if(correction&&old?.kind!=='goal')return reject('unmatched reversal')
    this.#last=e.t
    const id=e.id
    const record={kind:e.kind,abort:new AbortController(),status:'pending',expires:e.expiresMs,bytes:null}
    this.#events.set(id,record)
    if(correction){
      const heard=old.status==='auditioned'
      this.#stop(old)
      if(!heard){this.#stop(record);return reject('original never previewed')}
    }
    const plan=speechPlan({id:id.replace(':','-'),text:e.text,confirmed:true,expiresMs:e.expiresMs},now)
    if(!plan||this.#muted){this.#stop(record);return reject('stale or muted')}
    let result
    try{result=await this.#render(plan,record.abort.signal)}catch{this.#stop(record);return reject('unavailable')}
    const bytes=result?.pcm
    const latency=result?.totalMs
    const first=result?.firstChunkMs
    if(!Number.isSafeInteger(latency)||!Number.isSafeInteger(first)||first<0||latency<first||
       now+latency>=record.expires||record.abort.signal.aborted || result?.status!=='producer_review' ||
       !Buffer.isBuffer(bytes)||!bytes.length||bytes.length>384000||bytes.length%2){
      if(Buffer.isBuffer(bytes))bytes.fill(0)
      this.#stop(record)
      return reject('unverified or cancelled')
    }
    record.available=now+latency
    record.status='ready'
    record.bytes=bytes
    return {id,status:'producer_review',firstChunkMs:result.firstChunkMs,totalMs:result.totalMs}
  }
  // Explicit one-time audition (simulated in the test). The consumer owns
  // the returned bytes. No output driver or real on-air acknowledgement.
  audition(id,now,explicit){
    const item=this.#events.get(id)
    if(this.#closed||this.#muted||explicit!==true||item?.status!=='ready'||!Number.isSafeInteger(now))return null
    if(now>=item.expires||now<item.available){this.#stop(item);return null}
    const result=item.bytes
    item.bytes=null
    item.status='auditioned'
    return result
  }
}
