// Executed only by rehearse.py. Synthetic inputs, real loopback HTTP/WS,
// simulated WebRTC signaling, independent mock decisions and offline speech.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Stream} from '../core.mjs'
import {work,soccer} from '../samples.mjs'
import {speechPlan} from '../providers.mjs'
import {decodedFrames} from './codec.mjs'
import {createPeer} from './peer.mjs'
import {Interview} from './consultant.mjs'
import {PreviewDesk} from './desk.mjs'
import {localTransport} from './transport.mjs'

const {port,nonce}=JSON.parse(readFileSync(0,'utf8'))
const local=localTransport(port,nonce)
const report={mode:'local simulation',externalRequests:0,privateInputs:0,apiSpend:0}

function mockPeer(){
  const sent=[]
  const emit=e=>channel.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(e)}))
  const channel=Object.assign(new EventTarget(),{
    readyState:'open',
    send(payload){
      const body=JSON.parse(payload)
      if(body.type==='session.close')return emit({type:'session.closed'})
      sent.push(body)
    },
    close(){this.readyState='closed'}
  })
  const peer=Object.assign(new EventTarget(),{
    iceGatheringState:'complete',
    addTrack(t){assert.equal(t.kind,'audio')},
    addTransceiver(){return {currentDirection:'sendonly',sender:{async replaceTrack(t){this.track=t}}}},
    createDataChannel(label){assert.equal(label,'oai-events');return channel},
    async createOffer(){
      return {type:'offer',sdp:'v=0\r\nm=audio 9 RTP\r\nm=video 9 RTP\r\na=rtpmap:96 H264/90000\r\nm=application 9 SCTP\r\n'}
    },
    async setLocalDescription(offer){this.localDescription=offer},
    async setRemoteDescription(answer){
      assert.match(answer.sdp,/synthetic-answer/)
      emit({type:'session.started'})
    },
    close(){}
  })
  return {peer,emit,sent}
}
const track=kind=>Object.assign(new EventTarget(),{kind,readyState:'live',stop(){this.readyState='ended'}})
const business=new Stream('work','demo-shop')
for(const f of decodedFrames(work,15))business.push(f,f.t)
const interview=new Interview(business.match)
const {peer,emit,sent}=mockPeer()
const client=createPeer({peer,exchange:local.exchange,onEvent:e=>{
  const next=interview.delegate(e)
  if(next)assert.ok(client.send(next))
}})
const mic=track('audio'),video=track('video')
await client.start(mic,true)
assert.equal(await client.share(video,true),true)
const answers={manual:'Retyped',goal:'Time spent',system:'QuickBooks',count:60,minutes:4,owner:'Bookkeeper'}
for(const [i,[key,value]] of Object.entries(answers).entries()){
  const trigger={type:'session.delegation.created',offset_ms:1500+i*1500,
    delegation:{id:'turn_'+i,type:'delegation',target:'client'}}
  emit(trigger)
  emit(trigger)
  assert.equal(sent.length,i+1)
  assert.equal(sent.at(-1).content,interview.step.question)
  interview.confirm(key,value,true)
}
await client.stopSharing()
assert.equal(video.readyState,'ended')
const review=await interview.requestDraft(local.propose,true)
assert.equal(review.status,'internal_review')
assert.equal(review.draft.reviewer,answers.owner)
const closed=await client.close()
assert.equal(closed.confirmed,true)
assert.equal(mic.readyState,'ended')
report.consultation={
  source:'15 decoded H.264 frames and synthetic operator responses',
  delegatedQuestions:sent.map(({content})=>content),
  duplicateDelegationsIgnored:6,review,closed:closed.confirmed
}
interview.close()
business.stop()

const game=new Stream('soccer','demo-field')
const desk=new PreviewDesk('demo-field',local.render)
report.auditions=[]
for(const f of decodedFrames(soccer,125)){
  const event=game.push(f,f.t)
  if(!event.confirmed)continue
  const item=await desk.enqueue(event,event.t)
  assert.equal(item.status,'producer_review',JSON.stringify(item))
  const bytes=desk.audition(event.id,event.t+item.totalMs,true)
  assert.ok(bytes?.length)
  assert.equal(desk.audition(event.id,event.t+item.totalMs,true),null)
  report.auditions.push({...item,cueMs:event.t,text:event.text,samples:bytes.toString('base64')})
  bytes.fill(0)
}
assert.equal(report.auditions.length,2)
const bad=await local.render(speechPlan({id:'mismatch',text:report.auditions[0].text,
  confirmed:true,expiresMs:2500},0))
assert.equal(bad.status,'discard')
assert.equal(bad.reason,'transcript')
assert.equal(bad.pcm,undefined)
report.mismatchedTranscript=bad.status
desk.close()
game.stop()
console.log(JSON.stringify(report))
