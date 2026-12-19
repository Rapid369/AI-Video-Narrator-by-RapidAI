import {estimate,consult} from './core.mjs'
import {timeline,demonstration,cases} from './samples.mjs'
import {preview} from './bridge.mjs'
import {performance} from 'node:perf_hooks'
import {Stream} from './core.mjs'
import {soccer,work} from './samples.mjs'

const answers={manual:'Retyped',goal:'Time spent',system:'QuickBooks',count:60,minutes:4,owner:'Bookkeeper'}
const plans=preview(answers,'overturned')
const option=process.argv[2]
if(option==='--cues')console.log(JSON.stringify(plans.cues))
else if(option==='--plans')console.log(JSON.stringify(plans,null,2))
else{
  const stats={}
  for(const mode of ['work','soccer']){
    const samples=Array.from({length:125},(_,i)=>mode==='work'?work(i*100):soccer(i*100))
    const times=[]
    for(let lap=0;lap<25;lap++){
      const engine=new Stream(mode,samples[0].session)
      for(const f of samples){
        const start=performance.now()
        engine.push(f,f.t)
        if(lap>=5)times.push(performance.now()-start)
      }
    }
    times.sort((a,b)=>a-b)
    const at=q=>+times[Math.ceil(q*times.length)-1].toFixed(4)
    stats[mode]={frames:times.length,p50:at(.50),p95:at(.95),p99:at(.99)}
  }
  const plays=cases.map(scenario=>{
    const {frames,cues}=timeline(scenario)
    const goal=frames.find(f=>f.event.kind==='goal')
    return {scenario,corroborationMs:goal?.event.delay??null,cues}
  })
  console.log(JSON.stringify({runtime:process.version,localProcessingMs:stats,
    draft:consult(demonstration(),answers).draft,plays,estimateUSD:estimate()},null,2))
}
