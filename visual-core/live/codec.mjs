// In-memory codec round trip for fixed, generated fixture streams.
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {W,H} from '../core.mjs'
import {normalizeFixture} from './fixture-normalize.mjs'

const size=W*H*4
function ff(input,args){
  const result=spawnSync('ffmpeg',['-nostdin','-v','error','-threads','1',
    '-filter_threads','1','-filter_complex_threads','1',...args,'pipe:1'],
    {input,timeout:20000,maxBuffer:32*1024*1024})
  if(result.error)throw result.error
  assert.equal(result.status,0,result.stderr.toString())
  return result.stdout
}
export function roundTrip(raw,n){
  const muxed=ff(raw,['-f','rawvideo','-pix_fmt','rgba','-s',W+'x'+H,
    '-framerate','10','-i','pipe:0','-f','lavfi','-i',
    'sine=frequency=660:sample_rate=48000:duration='+n/10,
    '-c:v','libx264','-crf','23','-threads','1','-pix_fmt','yuv420p',
    '-c:a','libopus','-b:a','32k','-f','matroska'])
  const demux=['-f','matroska','-i','pipe:0','-map']
  const rgba=ff(muxed,[...demux,'0:v:0','-threads','1','-pix_fmt','rgba','-f','rawvideo'])
  const pcm=ff(muxed,[...demux,'0:a:0','-ac','1','-ar','48000','-f','s16le'])
  assert.equal(rgba.length,n*size)
  assert.equal(pcm.length,2*4800*n)
  // Check the demuxed tone over every 100 ms window, not just the sample count.
  for(let win=0;win<n;win++){
    let a=0,b=0
    for(let j=0;j<4800;j++){
      const rad=2*Math.PI*660*j/48000, sample=pcm.readInt16LE(2*(4800*win+j))
      a+=sample*Math.sin(rad);b+=sample*Math.cos(rad)
    }
    assert.ok(Math.hypot(a,b)/2400>1500,'missing Opus test tone')
  }
  return rgba
}


export function decodedFrames(fixture,n){
  const raw=Buffer.alloc(size*n)
  const sidecars=[]
  for(let i=0;i<n;i++){
    const {pixels,...sidecar}=fixture(i*100)
    raw.set(pixels,i*size)
    sidecars.push(sidecar)
  }
  const decoded=roundTrip(raw,n)
  return sidecars.map((sidecar,i)=>({
    ...sidecar,pixels:normalizeFixture(new Uint8ClampedArray(decoded.buffer,decoded.byteOffset+i*size,size),sidecar.mode)
  }))
}
