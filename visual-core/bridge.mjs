import {speechPlan,livePlan,replayPlan,proposalPlan} from './providers.mjs'
import {consult} from './core.mjs'
import {timeline,demonstration} from './samples.mjs'

// Exercise the same decisions as the screen, then check outbound *shapes* only.
// No plan in this package has a sender. IDs contain no customer or player data.
export function preview(answers,scenario){
  const result=consult(demonstration(),answers)
  const proposal=result.status==='draft'?proposalPlan(result.facts):null
  const {frames,cues}=timeline(scenario)
  const speech=frames.filter(f=>f.event.confirmed).map(({event:e})=>{
    const plan=speechPlan({id:e.id.replaceAll(':','-'),text:e.text,confirmed:e.confirmed,expiresMs:e.expiresMs},e.t)
    if(!plan)throw Error('unmapped cue')
    return plan
  })
  return {live:livePlan(),proposal,speech,replay:replayPlan(),cues}
}
