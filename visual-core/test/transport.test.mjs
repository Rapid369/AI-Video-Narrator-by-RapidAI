// Exercise the only available transport without any real sockets.
import test from 'node:test'
import assert from 'node:assert/strict'
import {localTransport} from '../live/transport.mjs'
import {proposalPlan,speechPlan} from '../providers.mjs'

const nonce='c0'.repeat(24)
const api=localTransport(45678,nonce)
const plan=proposalPlan([{id:'test',text:'Synthetic fact'}])
const offer='v=0\r\nm=audio 9 RTP\r\nm=video 9 RTP\r\na=rtpmap:96 H264/90000\r\nm=application 9 SCTP\r\n'
const answer={session:{id:'fixture'},transport:{type:'webrtc',sdp:'v=0\r\ns=answer\r\n'}}
const json=(data,status=200)=>Response.json(data,{status})

test('transport only accepts a port number and the fixture credential',()=>{
  for(const port of ['1234','example.org',null,1,99999,2048.1])assert.throws(()=>localTransport(port,nonce))
  for(const value of [null,{},'','a'.repeat(47),'z'.repeat(48)])assert.throws(()=>localTransport(2049,value))
})

test('HTTP uses loopback, no redirects, no authorization header and fixed routes',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    requests.push(url)
    assert.equal(init.method,'POST')
    assert.equal(init.redirect,'error')
    assert.equal(init.credentials,'omit')
    assert.deepEqual(init.headers,{'content-type':'application/json','x-rehearsal':nonce})
    const body=JSON.parse(init.body)
    if(body.transport){
      assert.equal(body.transport.sdp,offer)
      assert.equal(body.session.model,'gpt-live-1.2')
      return json(answer,201)
    }
    assert.deepEqual(body,plan.body)
    return json({status:'completed'})
  })
  assert.equal(await api.exchange(offer),answer.transport.sdp)
  await api.propose({...plan,url:'https://example.invalid/untrusted'})
  assert.deepEqual(requests,['http://127.0.0.1:45678/v1/live/sessions','http://127.0.0.1:45678/v1/responses'])
})

test('invalid SDP, enabled tools, storage and invalid speech plans never reach a socket',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>assert.fail())
  const websocket=t.mock.method(globalThis,'WebSocket',()=>assert.fail())
  for(const input of [null,offer.replace('H264','other'),offer+'x'.repeat(32768)])await assert.rejects(api.exchange(input))
  for(const change of [{tools:[]},{store:true},{text:{}},{model:'unknown'}])
    assert.throws(()=>api.propose({...plan,body:{...plan.body,...change}}))
  assert.throws(()=>api.propose({...plan,dryRun:false}))
  assert.throws(()=>api.render({dryRun:true,url:'ws://example.invalid'}))
  assert.equal(fetch.mock.callCount()+websocket.mock.callCount(),0)
})

test('signaling holds malformed answers and wrong status codes',async t=>{
  const replies=[json(answer),json({},201),json({...answer,transport:{type:'webrtc',sdp:123}},201),
    json({...answer,session:{}},201),json({...answer,transport:{type:'other',sdp:'v=0'}},201)]
  t.mock.method(globalThis,'fetch',async()=>replies.shift())
  while(replies.length)await assert.rejects(api.exchange(offer),/unexpected session|invalid answer/)
})

test('proposal parser rejects redirects, invalid MIME types, bad JSON and oversized data',async t=>{
  const replies=[json({},307),new Response('{}',{headers:{'content-type':'application/jsonp'}}),
    new Response('{',{headers:{'content-type':'application/json'}}),json('x'.repeat(65536))]
  t.mock.method(globalThis,'fetch',async()=>replies.shift())
  while(replies.length)await assert.rejects(api.propose(plan))
})

test('pre-cancelled calls cannot stream audio and HTTP receives the abort signal',async t=>{
  const signal=AbortSignal.abort()
  const websocket=t.mock.method(globalThis,'WebSocket',()=>assert.fail())
  const speech=speechPlan({id:'demo',text:'Goal for Harbor. One to nil.',confirmed:true,expiresMs:2500},0)
  assert.deepEqual(await api.render(speech,signal),{status:'discard',reason:'aborted'})
  assert.equal(websocket.mock.callCount(),0)
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    init.signal.throwIfAborted()
    return json({})
  })
  await assert.rejects(api.propose(plan,signal),{name:'AbortError'})
})
