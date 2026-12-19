// Generate fixture frames at 10 fps. Pipe them through a real, lossless
// Matroska/FFV1 round trip, with source PTS preserved in the container.
// No filenames, URLs or cameras are accepted as input.
import {spawn} from 'node:child_process'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {W,H,Stream} from '../core.mjs'
import {work,soccer} from '../samples.mjs'

const size=4*W*H
const ff=args=>spawn('ffmpeg',['-nostdin','-v','error','-threads','1','-filter_threads','1',...args],
  {stdio:['pipe','pipe','inherit']})
async function run(mode,fixture,count){
  const stream=new Stream(mode,fixture(0).session)
  const encode=ff(['-f','rawvideo','-pix_fmt','rgba','-s',W+'x'+H,'-framerate','10','-i','pipe:0',
    '-c:v','ffv1','-pix_fmt','bgra','-threads','1','-f','matroska','pipe:1'])
  const decode=ff(['-f','matroska','-i','pipe:0','-pix_fmt','rgba','-f','rawvideo','pipe:1'])
  function* source(){for(let i=0;i<count;i++)yield Buffer.from(fixture(i*100).pixels)}
  const result=[],raw=Buffer.alloc(size)
  let offset=0,n=0
  async function consume(){
    for await(const chunk of decode.stdout){
      let i=0
      while(i<chunk.length){
        const bytes=Math.min(chunk.length-i,size-offset)
        chunk.copy(raw,offset,i,i+bytes);offset+=bytes;i+=bytes
        if(offset===size){
          const f=fixture(n*100)
          assert.ok(raw.equals(Buffer.from(f.pixels.buffer)),'lossless pixel mismatch')
          f.pixels=new Uint8ClampedArray(raw)
          // The fixture is CFR. Use its own frame clock and simulated scorer
          // sidecar. No embedded game metadata is inferred by the decoder.
          const event=stream.push(f,f.t)
          if(event.confirmed||event.kind==='match')result.push([event.t,event.kind])
          offset=0;n++
        }
      }
    }
  }
  const [a,b]=await Promise.all([once(encode,'close'),once(decode,'close'),
    pipeline(Readable.from(source()),encode.stdin),pipeline(encode.stdout,decode.stdin),consume()])
  assert.equal(a[0],0);assert.equal(b[0],0)
  assert.equal(offset,0);assert.equal(n,count)
  console.log(mode,n,'decoded frames',result)
  return result
}
assert.deepEqual(await run('work',work,15),[[1400,'match']])
assert.deepEqual(await run('soccer',soccer,125),[[2800,'goal'],[8800,'correction']])
