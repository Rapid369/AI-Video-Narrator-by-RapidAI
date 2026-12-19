// Cross a goal line at different heights with a shifted graphic and decision.
// Keep frame capture and arrival clocks separate. Expectations are defined from
// the fixture parameters before rendering the pixels or running the recognizer.
import {Stream,W} from './core.mjs'
import {soccer} from './samples.mjs'
import assert from 'node:assert/strict'

const cases=[],lag=[]
for(const y of [62,72,73,84,90,107,108,114]){
  for(const at of [2200,2300,2600,2800,3600,3700]){
    for(const variant of ['ok','conflict','replay','lost','duplicate','cut','stale']){
      // Earliest scoreboard change 2600. Scorer TTL 350 ms and play TTL 1400 ms.
      const expected=y>=73 && y<=107 && at>=2300 && at<=3600 &&
        ['ok','duplicate'].includes(variant)
      const s=new Stream('soccer','demo-field')
      let calls=0
      for(let t=1900;t<=3900;t+=100){
        const frame=soccer(t,variant==='conflict'?'conflict':'confirmed')
        delete frame.official
        const p=frame.pixels
        if(t<=2400){
          const x=Math.min(302,98+Math.round(t*.09))
          for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++)if(Math.abs(j)+Math.abs(k)<4){
            p.set([16,62,53,255],4*((90+j)*W+x+k))
          }
          if(variant!=='lost'||t!==2100){
            for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++)if(Math.abs(j)+Math.abs(k)<4)
              p.set([255,225,34,255],4*((y+j)*W+x+k))
          }
        }
        if(variant==='cut' && t===2200)frame.cut=true
        if(variant==='replay')frame.replay=true
        if(t===at||variant==='duplicate'&&t===at+100)
          frame.official={session:frame.session,at,source:'scorer',type:'goal',team:'Harbor',id:'s1',score:'10'}
        const e=s.push(frame,t+(variant==='stale'?400:0))
        if(e.confirmed){calls++;lag.push(e.delay);assert.equal(e.kind,'goal')}
      }
      cases.push({variant,y,at,expected,calls})
    }
  }
}
const positive=cases.filter(c=>c.expected)
const fp=cases.filter(c=>!c.expected&&c.calls).length
const tp=positive.filter(c=>c.calls).length
const misses=positive.length-tp
const duplicate=cases.filter(c=>c.calls>1).length
lag.sort((a,b)=>a-b)
console.log(JSON.stringify({total:cases.length,expectedCalls:positive.length,expectedSilent:cases.length-positive.length,
  trueCalls:tp,falseCalls:fp,misses,duplicate,
  scriptedWaitMs:{min:lag[0],p50:lag[Math.ceil(.50*lag.length)-1],p95:lag[Math.ceil(.95*lag.length)-1],max:lag.at(-1)}},null,2))
assert.deepEqual(cases.filter(c=>c.calls!==Number(c.expected)),[])
