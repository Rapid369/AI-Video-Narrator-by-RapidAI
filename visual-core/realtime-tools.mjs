// Optional audio-only Realtime fallback, separate from Live client delegation.
// Clean implementation of documented event semantics. Do not load the POC.
// https://developers.openai.com/api/docs/guides/realtime-conversations
// Instantiate once per session. Data only. Context comes from the application.

export const discoveryTool={
  type:'function',name:'next_question',
  description:'Return the next missing discovery question. No external actions.',
  parameters:{type:'object',properties:{},additionalProperties:false}
}

export function callReducer(){
  const handled=new Set()
  return function reduce(event,discovery){
    const r=event?.response
    if(event?.type!=='response.done'||r?.status!=='completed'||
       !Array.isArray(r.output)||r.output.length!==1||
       discovery?.status!=='ask'||typeof discovery.question!=='string'||
       discovery.question.length>160||!discovery.question.endsWith('?'))return null
    const call=r.output[0]
    if(call?.type!=='function_call'||call.status!=='completed'||call.name!==discoveryTool.name||
       typeof call.call_id!=='string'||!/^call_[a-zA-Z0-9_-]{1,90}$/.test(call.call_id)||
       handled.size>=128||handled.has(call.call_id))return null
    handled.add(call.call_id)
    // Read final arguments only. Never mix deltas from concurrent calls.
    if(typeof call.arguments!=='string'||call.arguments.length>64||
       !/^\s*\{\s*\}\s*$/.test(call.arguments))return null
    return {dryRun:true,events:[
      {type:'conversation.item.create',item:{type:'function_call_output',call_id:call.call_id,
        output:JSON.stringify({question:discovery.question})}},
      {type:'response.create',response:{output_modalities:['text'],tool_choice:'none'}}
    ]}
  }
}
