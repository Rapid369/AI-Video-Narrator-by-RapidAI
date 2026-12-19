import {test} from 'node:test'
import assert from 'node:assert/strict'
import {callReducer} from '../realtime-tools.mjs'
import {consult} from '../core.mjs'
import {demonstration} from '../samples.mjs'
const q=consult(demonstration())
const done=(patch={})=>({type:'response.done',response:{status:'completed',output:[
  {type:'function_call',status:'completed',name:'next_question',arguments:'{}',call_id:'call_test',...patch}
]}})
test('correlate final output once, no mixed argument buffers',()=>{
  const apply=callReducer()
  assert.equal(apply({type:'response.function_call_arguments.delta',delta:'x'},q),null)
  const b=apply(done({call_id:'call_b'}),q)
  const a=apply(done(),q)
  assert.equal(a.events[0].item.call_id,'call_test')
  assert.equal(b.events[0].item.call_id,'call_b')
  assert.equal(a.events[0].item.type,'function_call_output')
  assert.equal(JSON.parse(a.events[0].item.output).question,q.question)
  assert.equal(a.events[1].response.tool_choice,'none')
  assert.equal(apply(done(),q),null)
  assert.ok(callReducer()(done(),q).dryRun)
})
test('no desktop tools or model-provided arguments',()=>{
  for(const patch of [{arguments:'{'},{arguments:'[]'},{arguments:'{"email":"x"}'},
    {name:'send'},{name:'delete_file'},{name:'execute_python'},{name:'post_score'},
    {status:'in_progress'},{call_id:'other'}])assert.equal(callReducer()(done(patch),q),null)
})
test('ignore cancellations, unknowns and multi-call ambiguity',()=>{
  const a=done(),b=done()
  a.response.status='cancelled';b.response.output.push(done().response.output[0])
  for(const e of [a,b,{},null])assert.equal(callReducer()(e,q),null)
  assert.equal(callReducer()(done(),{status:'draft'}),null)
})
