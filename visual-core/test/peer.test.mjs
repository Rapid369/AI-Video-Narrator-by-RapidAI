import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPeer} from '../live/peer.mjs'
import {createDelegationRouter} from '../providers.mjs'

const tick = () => new Promise(resolve => setImmediate(resolve))
const sdp = 'v=0\r\nm=audio 9 RTP\r\nm=video 9 RTP\r\na=rtpmap:96 H264/90000\r\nm=application 9 SCTP\r\n'
class Track extends EventTarget {
  readyState='live'
  constructor(kind) { super(); this.kind=kind }
  stop() { this.readyState='ended' }
  end() { this.stop(); this.dispatchEvent(new Event('ended')) }
}
function rig({timeoutMs=1000}={}) {
  const audio=new Track('audio'),camera=new Track('video')
  const calls=[],sent=[],seen=[],exchanges=[]
  const ch=Object.assign(new EventTarget(), {
    readyState:'open',send(raw){sent.push(JSON.parse(raw))},
    close(){this.readyState='closed'}
  })
  const sender={track:null,async replaceTrack(t){this.track=t}}
  const video={sender,currentDirection:'sendonly'}
  const peer=Object.assign(new EventTarget(),{
    iceGatheringState:'complete',connectionState:'connected',
    addTrack(track){assert.equal(track,audio);calls.push('audio')},
    addTransceiver(kind,{direction}){calls.push(kind+'-'+direction);return video},
    createDataChannel(name){calls.push(name);return ch},
    async createOffer(){calls.push('offer');return {type:'offer',sdp}},
    async setLocalDescription(d){this.localDescription=d},
    async setRemoteDescription(d){this.remoteDescription=d},
    close(){this.connectionState='closed'}
  })
  const exchange=async (sdp,signal)=>{exchanges.push({sdp,signal});return 'synthetic-answer'}
  const client=createPeer({peer,exchange,onEvent:e=>seen.push(e),timeoutMs})
  const emit=type=>ch.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({type})}))
  const start=async ()=>{
    const task=client.start(audio,true)
    await tick()
    emit('session.started')
    await task
  }
  return {audio,camera,calls,sent,seen,exchanges,ch,sender,video,peer,client,emit,start}
}

test('wait for ICE, server offer exchange and session.started before sharing', async()=>{
  const r=rig()
  r.peer.iceGatheringState='gathering'
  const running=r.client.start(r.audio,true)
  await tick()
  assert.deepEqual(r.calls,['audio','video-sendonly','oai-events','offer'])
  assert.equal(r.exchanges.length,0)
  r.peer.iceGatheringState='complete'
  r.peer.localDescription.sdp+='a=candidate:synthetic\r\n'
  r.peer.dispatchEvent(new Event('icegatheringstatechange'))
  await tick()
  assert.equal(r.exchanges[0].sdp,r.peer.localDescription.sdp)
  assert.equal(r.peer.remoteDescription.sdp,'synthetic-answer')
  assert.equal(r.client.state,'connecting')
  const early=new Track('video')
  await assert.rejects(r.client.share(early,true))
  assert.equal(early.readyState,'ended')
  assert.equal(r.sender.track,null)
  r.emit('session.started')
  await running
  assert.deepEqual(r.sent,[])
  assert.equal(await r.client.share(r.camera,true),true)
  assert.equal(r.client.state,'sharing')
  assert.equal(r.sender.track,r.camera)
  assert.equal(await r.client.stopSharing(),true)
  assert.equal(r.camera.readyState,'ended')
  assert.equal(r.sender.track,null)
  assert.equal(r.audio.readyState,'live')
  const closed=r.client.close()
  assert.equal(r.client.close(),closed)
  assert.equal(r.audio.readyState,'ended')
  assert.equal(r.client.state,'closing')
  assert.deepEqual(r.sent,[{type:'session.close'}])
  r.emit('session.closed')
  assert.deepEqual(await closed,{confirmed:true})
  assert.equal(r.client.state,'closed')
  assert.equal(r.ch.readyState,'closed')
  assert.equal(r.peer.connectionState,'closed')
  r.emit('session.started')
  assert.deepEqual(r.seen.map(e=>e.type),['session.started','session.closed'])
})
test('consent is per track, strictly boolean, and revocable',async()=>{
  const denied=rig()
  await assert.rejects(denied.client.start(denied.audio,'true'))
  assert.equal(denied.audio.readyState,'ended')
  assert.equal(denied.exchanges.length,0)
  const r=rig()
  await r.start()
  await r.client.share(r.camera,true)
  const next=new Track('video')
  await assert.rejects(r.client.share(next,false))
  await tick()
  assert.equal(next.readyState,'ended')
  assert.equal(r.camera.readyState,'ended')
  assert.equal(r.sender.track,null)
  assert.equal(r.client.state,'ready')
  await assert.rejects(r.client.start(r.audio,false))
  assert.equal(r.audio.readyState,'ended')
  r.emit('session.closed')
})
test('close during ICE cancels before exchange, late ICE cannot revive a call',async()=>{
  const r=rig()
  r.peer.iceGatheringState='gathering'
  const start=r.client.start(r.audio,true)
  await tick()
  await r.client.close()
  r.peer.iceGatheringState='complete'
  r.peer.dispatchEvent(new Event('icegatheringstatechange'))
  await assert.rejects(start,/stopped/)
  assert.equal(r.exchanges.length,0)
  assert.equal(r.client.state,'closed')
})
test('close aborts a pending exchange and discards a late answer',async()=>{
  const r=rig()
  let resolve,signal
  const client=createPeer({peer:r.peer,exchange:(_,s)=>{signal=s;return new Promise(res=>{resolve=res})}})
  const start=client.start(r.audio,true)
  await tick()
  await client.close()
  await assert.rejects(start)
  assert.equal(signal.aborted,true)
  resolve('too late')
  await tick()
  assert.equal(r.peer.remoteDescription,undefined)
  assert.equal(r.audio.readyState,'ended')
  assert.equal(r.peer.connectionState,'closed')
})
test('startup failure or deadline releases microphone and peer',async()=>{
  for(const mode of ['offer','codec','answer','timeout']){
    const r=rig({timeoutMs:25})
    if(mode==='offer')r.peer.createOffer=()=>Promise.reject(new Error('offer failed'))
    if(mode==='codec')r.peer.createOffer=async()=>({sdp:sdp.replace('H264','VP90')})
    if(mode==='answer')r.peer.setRemoteDescription=async()=>{throw Error('bad answer')}
    await assert.rejects(r.client.start(r.audio,true))
    assert.equal(r.audio.readyState,'ended')
    assert.equal(r.peer.connectionState,'closed')
    if(mode==='offer'||mode==='codec')assert.equal(r.exchanges.length,0)
  }
})
test('a superseded pending share cannot replace a newer selection',async()=>{
  const r=rig()
  await r.start()
  let release
  r.sender.replaceTrack=async track=>{
    if(track===r.camera)await new Promise(resolve=>{release=resolve})
    r.sender.track=track
  }
  const old=r.client.share(r.camera,true)
  await tick()
  const stop=r.client.stopSharing()
  assert.equal(r.camera.readyState,'ended')
  const screen=new Track('video')
  const next=r.client.share(screen,true)
  release()
  assert.equal(await old,false)
  assert.equal(await stop,true)
  assert.equal(await next,true)
  assert.equal(r.sender.track,screen)
  r.camera.end()
  assert.equal(r.sender.track,screen)
  screen.end()
  await tick()
  assert.equal(r.sender.track,null)
  assert.equal(r.client.state,'ready')
  r.audio.end()
  r.emit('session.closed')
  assert.equal(r.client.state,'closed')
})
test('a failed share stops input and leaves a usable voice session',async()=>{
  const r=rig()
  await r.start()
  r.video.currentDirection='inactive'
  await assert.rejects(r.client.share(r.camera,true))
  assert.equal(r.camera.readyState,'ended')
  r.video.currentDirection='sendonly'
  const screen=new Track('video')
  r.sender.replaceTrack=async()=>{throw Error('incompatible')}
  assert.equal(await r.client.share(screen,true),false)
  assert.equal(screen.readyState,'ended')
  assert.equal(r.client.state,'ready')
  assert.equal(r.audio.readyState,'live')
  r.emit('session.closed')
})
test('disconnect, malformed event or channel failure immediately releases input',async()=>{
  for(const fault of ['peer','ice','data','channel','remote']){
    const r=rig()
    await r.start()
    await r.client.share(r.camera,true)
    if(fault==='peer'){
      r.peer.connectionState='disconnected'
      r.peer.dispatchEvent(new Event('connectionstatechange'))
    }else if(fault==='ice'){
      r.peer.iceConnectionState='failed'
      r.peer.dispatchEvent(new Event('iceconnectionstatechange'))
    }else if(fault==='data')r.ch.dispatchEvent(new MessageEvent('message',{data:'{'}))
    else if(fault==='channel')r.ch.dispatchEvent(new Event('close'))
    else r.emit('error')
    assert.equal(r.client.state,'closed')
    assert.equal(r.audio.readyState,'ended')
    assert.equal(r.camera.readyState,'ended')
    assert.deepEqual(await r.client.close(),{confirmed:false})
    const late=new Track('video')
    await assert.rejects(r.client.share(late,true))
    assert.equal(late.readyState,'ended')
  }
})
test('forward only the question envelope, never send startup or tool commands',async()=>{
  const r=rig({timeoutMs:50})
  const next=createDelegationRouter()({type:'session.delegation.created',offset_ms:5,
    delegation:{type:'delegation',target:'client',id:'item_1'}},'ask_priority')
  assert.equal(r.client.send(next),false)
  await r.start()
  for (const type of ['session.start','session.close','session.update','response.create']) {
    assert.equal(r.client.send({...next,type}),false)
  }
  assert.equal(r.client.send({...next,pixels:'never forward'}),true)
  assert.deepEqual(r.sent,[next])
  const closer=r.client.close()
  assert.equal(r.client.send(next),false)
  assert.deepEqual(await closer,{confirmed:false})
  assert.equal(r.client.state,'closed')
})
test('stuck sender cannot hold tracks or a later request indefinitely',async()=>{
  const r=rig({timeoutMs:50})
  await r.start()
  r.sender.replaceTrack=()=>new Promise(()=>{})
  const stuck=r.client.share(r.camera,true)
  await tick()
  const screen=new Track('video')
  const later=r.client.share(screen,true)
  assert.equal(await stuck,false)
  assert.equal(await later,false)
  assert.equal(r.client.state,'closed')
  for(const input of [r.audio,r.camera,screen])assert.equal(input.readyState,'ended')
})
