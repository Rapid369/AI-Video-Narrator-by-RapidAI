// Session-bound discovery. Only the trusted operator's confirmed choices become facts.
// Video, speech transcripts, model responses and tool text cannot confirm an answer.
import {consult} from '../core.mjs'
import {proposalPlan,readProposal,createDelegationRouter} from '../providers.mjs'

export class Interview {
  #evidence
  #answers = {}
  #epoch = 0
  #active
  #closed = false
  #submitted = false
  #route = createDelegationRouter()

  constructor(match){
    if(consult(match).status!=='ask') throw Error('missing visual evidence')
    this.#evidence=Object.freeze({...match})
  }

  get step(){
    if(this.#closed)return {status:'closed'}
    return structuredClone(consult(this.#evidence,this.#answers))
  }

  confirm(key,value,explicit){
    const pending=this.step
    if(explicit!==true || pending.status!=='ask' || key!==pending.key || value===undefined)
      throw Error('confirm the pending field only')
    const next={...this.#answers,[key]:value}
    consult(this.#evidence,next)
    this.#answers=next
    return this.step
  }

  revise(key){
    if(this.#closed || !Object.hasOwn(this.#answers,key))throw Error('unknown answer')
    const entries=Object.entries(this.#answers)
    this.#answers=Object.fromEntries(entries.slice(0,entries.findIndex(([k])=>k===key)))
    this.#epoch++
    this.#active?.abort()
    this.#submitted=false
    return this.step
  }

  // Correlate the delegation via the existing router. Ask the exact current
  // question. There is no authority for the model to select the next action.
  delegate(event){
    const step=this.step
    if(!['ask','clarify'].includes(step.status))return null
    const action=({owner:'ask_review',goal:'ask_priority',count:'ask_volume',
      minutes:'ask_volume'})[step.key]??'ask_systems'
    const reply=this.#route(event,action)
    return reply ? {...reply,content:step.question} : null
  }

  async requestDraft(post,explicit){
    const step=this.step
    if(this.#submitted || this.#closed || step.status!=='draft' || explicit!==true)
      throw Error('no confirmed request for a new draft')
    const version=this.#epoch
    const revision=crypto.randomUUID()
    const plan=proposalPlan(step.facts.map(f=>({...f,id:f.id+'_'+revision})))
    const ctrl=new AbortController()
    this.#active=ctrl
    this.#submitted=true
    try{
      const response=await post(plan,ctrl.signal)
      if(this.#closed || version!==this.#epoch || ctrl.signal.aborted) return {status:'superseded'}
      const review=readProposal(plan,response)
      // This workflow requires all six facts, including approver, not a subset.
      if(!review || review.draft.evidence_ids.length!==step.facts.length ||
         review.draft.reviewer!==this.#answers.owner)
        return {status:'hold',reason:'missing evidence or reviewer mismatch'}
      return {...review,evidence:this.#evidence.id,workload:step.draft.baseline}
    }catch{
      return this.#closed||version!==this.#epoch ? {status:'superseded'} :
        {status:'hold',reason:'request failed without retry'}
    }finally{
      if(this.#active===ctrl)this.#active=undefined
    }
  }

  close(){
    this.#closed=true
    this.#active?.abort()
    this.#answers={}
    this.#evidence=null
    this.#route=null
  }
}
