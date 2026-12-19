import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Stream,W} from '../core.mjs'
import {soccer,work} from '../samples.mjs'

function run(edit){
  const stream=new Stream('soccer','demo-field'),calls=[]
  for(let t=0;t<=9200;t+=100){
    const f=soccer(t)
    edit(f,stream)
    const response=stream.push(f,t)
    if(response.confirmed)calls.push([response.kind,t])
  }
  return calls
}
test('accept early authoritative evidence for 350ms only',()=>{
  for(const at of [2200,2400]){
    const calls=run(f=>{
      if(f.t===at)f.official={...soccer(2800).official,at}
      if(f.t===2800)delete f.official
    })
    assert.deepEqual(calls,at===2200?[]:[['goal',2600],['correction',8800]])
  }
})
test('reject contradictory metadata on both decisions',()=>{
  assert.deepEqual(run(f=>{if(f.t===2800)f.official.ref='other'}),[])
  assert.deepEqual(run(f=>{if(f.t===8800)f.official.team='Away'}),[['goal',2800]])
  assert.deepEqual(run(f=>{if(f.t===2600)f.official={...soccer(2800).official,at:2600,team:'Away'}}),[])
})
test('diagonal shot behind the post is not a goal',()=>{
  const calls=run(({t,pixels})=>{
    if(t===2100||t===2200){
      const x=t===2100?292:302, y=t===2100?62:74
      for(let i=0;i<pixels.length;i+=4){
        if(pixels[i]===255&&pixels[i+1]===225&&pixels[i+2]===34)pixels[i]=0
      }
      for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)if(Math.abs(i)+Math.abs(j)<4)
        pixels.set([255,225,34,255],4*((y+j)*W+x+i))
    }
  })
  assert.deepEqual(calls,[])
})
test('same-time cut breaks track, reconnect clears evidence and preserves cursor',()=>{
  assert.deepEqual(run((f,s)=>{if(f.t===2200)s.push({...soccer(2100),cut:true},2100)}),[])
  assert.deepEqual(run((f,s)=>{if(f.t===2700)s.clear()}),[])
  assert.deepEqual(run((f,s)=>{
    if(f.t===3100){
      s.clear()
      for(let t=2000;t<=2800;t+=100)assert.equal(s.push(soccer(t),3100).kind,'ignored')
    }
  }),[['goal',2800],['correction',8800]])
})
test('partial, additional and damaged digits cannot form evidence',()=>{
  const corrupt=work(0,'4821','4821')
  corrupt.pixels[4*(W*78+218)]=110
  for(const [from,to] of [[corrupt,work(100,'4821','4821')],[work(0,'4821','48'),work(100,'4821','4821')],
    [work(0),work(100,'4821','48216')]]){
    const s=new Stream('work','demo-shop')
    s.push(from,0);assert.notEqual(s.push(to,100).kind,'match')
  }
})
