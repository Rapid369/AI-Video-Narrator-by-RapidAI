// Node + FFmpeg, all bytes generated in memory. Test real H.264 4:2:0 video
// and Opus audio in Matroska. This does not simulate an ICE / WebRTC link.
import {roundTrip} from '../live/codec.mjs'
import assert from 'node:assert/strict'
import {W,H,Stream,ballCenters} from '../core.mjs'
import {soccer,work} from '../samples.mjs'
import {normalizeFixture} from '../live/fixture-normalize.mjs'

const size=W*H*4
const summary={codec:'H.264 CRF23 yuv420p, Opus 32 kb/s, 10 fps',frames:0,
  audioSamples:0,expectedEvents:0,rawEvents:0,normalizedEvents:0,cases:{}}
function check(name,fixture,n,expected){
  const raw=Buffer.alloc(size*n)
  const sidecar=[]
  for(let i=0;i<n;i++){
    const {pixels,...metadata}=fixture(i*100)
    raw.set(pixels,i*size)
    // Preserve only fixture timestamps, session identity, replay flag and
    // independent simulated scorer feed. Do not reuse source pixels downstream.
    sidecar.push(metadata)
  }
  const rgba=roundTrip(raw,n)
  assert.ok(!rgba.equals(raw))
  const {mode,session}=sidecar[0]
  const events=normalized=>{
    const s=new Stream(mode,session),observed=[]
    for(let i=0;i<n;i++){
      let pixels=new Uint8ClampedArray(rgba.buffer,rgba.byteOffset+i*size,size)
      if(normalized)pixels=normalizeFixture(pixels,mode)
      const e=s.push({...sidecar[i],pixels},i*100)
      if(e.confirmed||e.kind==='match')observed.push([e.kind,e.t])
    }
    return observed
  }
  const baseline=events(false),normalized=events(true)
  assert.deepEqual(normalized,expected,name)
  summary.cases[name]={baseline,normalized}
  summary.frames+=n;summary.audioSamples+=n*4800
  summary.expectedEvents+=expected.length
  summary.rawEvents+=baseline.length;summary.normalizedEvents+=normalized.length
}
check('order',t=>work(t),15,[['match',1400]])
check('differentOrder',t=>work(t,'0926',t<1400?'':'0926'),15,[['match',1400]])
check('mismatch',t=>work(t,'0926',t<1400?'':'0928'),15,[])
const goal=['goal',2800],correction=['correction',8800]
for(const [scenario,expected] of Object.entries({
  confirmed:[goal],overturned:[goal,correction],unconfirmed:[],conflict:[],wide:[],replay:[]
}))check(scenario,t=>soccer(t,scenario),125,expected)
check('blackout',t=>{
  const f=soccer(t,'confirmed')
  f.pixels.fill(0)
  return f
},31,[])
check('missingBall',t=>{
  const f=soccer(t,'confirmed')
  // Erase the entire ball area at the crossing before encoding.
  if(t===2200)for(let y=86;y<95;y++)f.pixels.fill(0,4*(W*y+290),4*(W*y+305))
  return f
},31,[])

const damaged=soccer(2200).pixels
damaged.set([0,0,0,255],4*(W*90+296))
assert.deepEqual(ballCenters(normalizeFixture(damaged,'soccer')),[])
// Two full candidates are ambiguous, even if one is currently on a shot path.
const doubled=soccer(2200).pixels
for(let row=88;row<=92;row++)
  doubled.copyWithin(4*(W*row+100),4*(W*row+294),4*(W*row+299))
assert.deepEqual(ballCenters(normalizeFixture(doubled,'soccer')),[])
// A midtone occlusion cannot qualify as an empty destination field.
const blocked=work(0)
blocked.pixels.set([125,125,125,255],4*(W*78+218))
const shop=new Stream('work',blocked.session)
shop.push({...blocked,pixels:normalizeFixture(blocked.pixels,'work')},0)
assert.notEqual(shop.push(work(100,'4821','4821'),100).kind,'match')
assert.throws(()=>normalizeFixture(new Uint8ClampedArray(32),'soccer'),TypeError)
assert.throws(()=>normalizeFixture(damaged,'camera'),TypeError)
console.log(JSON.stringify(summary,null,2))
