// Offline reference engine. Receives only explicitly synthetic RGBA frames.
// Both products share ordering, privacy, visual decoding and evidence IDs.
export const W=320, H=180, MAX_AGE=350
export const glyphs=['111101101101111','010110010010111','111001111100111',
  '111001111001111','101101111001001','111100111001111','111100111101111',
  '111001001001001','111101111101111','111101111001111']
export const speech=['Goal for Harbor. One to nil.', 'Correction. No goal. Still nil nil.']

function numberAt(pixels, x, y, count, scale){
  // Inspect the full fixture region. A corrupt field is never an empty one.
  const padding=count===4?32:9
  const right=x+(count*4-1)*scale
  let ink=false
  for(let j=y-2;j<y+scale*5+2;j++)for(let i=x-padding;i<right+padding;i++){
    const pos=(j*W+i)*4,lit=pixels[pos]===255
    if(pixels[pos+3]!==255||pixels[pos]!== (lit?255:13) ||
      pixels[pos+1]!== (lit?255:25)||pixels[pos+2]!== (lit?255:41))return null
    if(j<y||j>=y+5*scale||i<x||i>=right||Math.floor((i-x)/scale)%4===3){
      if(lit)return null
    }else{
      const origin=4*((y+Math.floor((j-y)/scale)*scale)*W+x+Math.floor((i-x)/scale)*scale)
      if(pixels[origin]!==pixels[pos])return null
      ink ||=lit
    }
  }
  if(!ink)return ''
  let value=''
  for(let i=0;i<count;i++){
    let key=''
    for(let j=0;j<15;j++){
      const pos=4*((y+Math.floor(j/3)*scale)*W+x+i*4*scale+(j%3)*scale)
      const [r,g,b,a]=pixels.subarray(pos,pos+4)
      if(a!==255 || !((r>225&&g>225&&b>225)||(r<80&&g<80&&b<80)))return null
      key+=r>225?'1':'0'
    }
    const digit=glyphs.indexOf(key)
    if(digit<0)return null
    value+=digit
  }
  return value
}

// Port of the centroid selector in sports/common/ball.py L68–103.
// MIT, copyright (c) 2024 Roboflow. See LICENSE.roboflow.
// Keep only selected points and withhold ambiguous associations.
export class Centroid {
  history=[]
  select(points){
    if(!points.length || (!this.history.length && points.length!==1)){
      this.history=[]
      return null
    }
    const center=[0,1].map(d=>this.history.reduce((s,p)=>s+p[d],0)/(this.history.length||1))
    const rank=points.map(p=>[Math.hypot(p[0]-center[0],p[1]-center[1]),p]).sort((a,b)=>a[0]-b[0])
    if(rank.length>1 && rank[1][0]-rank[0][0]<4){this.history=[];return null}
    this.history.push(rank[0][1])
    if(this.history.length>5)this.history.shift()
    return rank[0][1]
  }
}

// Connected components for a high-contrast fixture ball. Reject partial blobs.
export function ballCenters(p){
  const found=[], seen=new Uint8Array(W*H)
  const hit=i=>!seen[i] && p[i*4]>238 && p[i*4+1]>198 && p[i*4+2]<55 && p[i*4+3]===255
  for(let i=26*W;i<seen.length;i++){
    if(!hit(i))continue
    const todo=[i]; seen[i]=1
    let x=0,y=0
    for(let j=0;j<todo.length;j++){
      const k=todo[j]; x+=k%W; y+=Math.floor(k/W)
      for(const q of [k-W,k+W,k-1,k+1]){
        if(q>=26*W&&q<seen.length&&Math.abs(q%W-k%W)<=1&&hit(q)){
          seen[q]=1;todo.push(q)
        }
      }
    }
    if(todo.length===21)found.push([x/21,y/21])
    if(found.length>8)return []
  }
  return found
}

export class Stream {
  constructor(mode,session){
    if(typeof session!=='string'||!['work','soccer'].includes(mode)||!/^demo-[a-z0-9-]{1,36}$/.test(session))throw Error('invalid scope')
    this.mode=mode;this.session=session;this.last=-1;this.closed=false
    this.score=0;this.used=new Set();this.log=[];this.clear()
  }
  clear(){
    this.track=new Centroid();this.prev=null;this.pending=null
    this.source=null;this.match=null;this.waiting=null;this.oldBoard=null
  }
  stop(){this.closed=true;this.clear();this.log=[];this.used.clear();this.goal=null;this.score=0}
  push(f,now){
    if(this.closed||!f||f.synthetic!==true||f.session!==this.session||f.mode!==this.mode)
      throw Error('closed or outside fixture scope')
    const {t,pixels:p}=f
    if(!Number.isSafeInteger(now)||!Number.isSafeInteger(t)||t<0||now<t||
      !(p instanceof Uint8ClampedArray)||p.length!==W*H*4)throw Error('invalid frame')
    if(t<=this.last){
      if(t===this.last && f.cut===true)this.clear()
      return {kind:'ignored'}
    }
    if(t-this.last>250||f.cut===true)this.clear()
    this.last=t
    const out=(kind,detail={})=>{
      const event={id:this.session+':'+t,t,kind,...detail}
      if(!['tracking','idle'].includes(kind)){
        this.log.push(event)
        if(this.log.length>120)this.log.shift()
      }
      return event
    }
    if(now-t>MAX_AGE || f.replay!==false){
      this.clear()
      return out(now-t>MAX_AGE?'stale':'replay')
    }
    if(this.mode==='work'){
      const a=numberAt(p,58,78,4,3), b=numberAt(p,218,78,4,3)
      if(!a){this.clear();return out('unreadable')}
      if(!this.source || this.source.a!==a){
        this.source=b===''?{a,t}:null;this.match=null
        return out(this.source?'source':'idle')
      }
      if(b!==a){this.match=null;return out(b===''?'idle':'mismatch')}
      if(!this.match)this.match=out('match',{sourceAt:this.source.t})
      return this.match
    }
    const a=numberAt(p,127,7,1,2),b=numberAt(p,185,7,1,2)
    const board=a&&b?a+b:null
    const ball=this.track.select(ballCenters(p))
    const prev=this.prev;this.prev=ball
    // One scorekeeper per synthetic session. Consume each fresh decision ID once,
    // even on malformed payloads. Never carry pending confirmation across a cut.
    const signal=f.official
    if(this.waiting && now-this.waiting.at>MAX_AGE)this.waiting=null
    if(signal && signal.source==='scorer' && signal.session===this.session &&
       Number.isSafeInteger(signal.at) && signal.at>=0 && signal.at<=t && now-signal.at<=MAX_AGE &&
       typeof signal.id==='string' && /^[A-Za-z0-9-]{1,40}$/.test(signal.id) &&
       !this.used.has(signal.id) && this.used.size<2048){
      this.used.add(signal.id)
      const goal=signal.type==='goal' && signal.team==='Harbor' && signal.score==='10'
      const reversal=signal.type==='overturn' && signal.ref===this.goal?.key && signal.score==='00'
      const keys=['source','session','at','id','type','score',goal?'team':'ref']
      const valid=(goal||reversal) && Object.keys(signal).length===keys.length &&
        keys.every(k=>Object.hasOwn(signal,k))
      this.waiting=valid?{...signal}:null
    }
    const decision=this.waiting,fresh=!!decision
    if(this.goal && fresh && decision.type==='overturn' && decision.ref===this.goal.key &&
       decision.at>this.goal.t && board==='00' && decision.score==='00'){
      const ref=this.goal.id;this.goal=null;this.score=0;this.waiting=null
      return out('correction',{ref,board,ball,text:speech[1],confirmed:true,expiresMs:t+2500})
    }
    const timedOut=this.pending && now-this.pending.t>1400
    if(timedOut)this.pending=null
    const lineY=prev&&ball&&ball[0]>prev[0]?
      prev[1]+(ball[1]-prev[1])*(294-prev[0])/(ball[0]-prev[0]):null
    if(!this.goal && !this.pending && prev && ball && prev[0]<=294 && ball[0]>294 &&
       Math.abs(ball[0]-prev[0])<=18 && Math.abs(ball[1]-prev[1])<=12 &&
       lineY>=73 && lineY<=107 && this.oldBoard==='00'){
      this.pending={t,id:this.session+':'+t}
    }
    this.oldBoard=board
    if(this.pending&&fresh&&decision.type==='goal'&&decision.at>=this.pending.t&&
       board==='10'&&decision.score===board&&decision.team==='Harbor'){
      const crossing=this.pending;this.pending=null;this.score=1
      this.waiting=null;this.goal={id:this.session+':'+t,key:decision.id,t}
      return out('goal',{crossing:crossing.id,delay:t-crossing.t,board,ball,
        text:speech[0],confirmed:true,expiresMs:t+2500})
    }
    if(this.pending)return out(this.pending.t===t?'crossing':'hold',{board,ball})
    return out(timedOut?'unconfirmed':'tracking',{board,ball})
  }
}

const questions=[
 ['manual','Did a person retype the number, or did the software fill it in?',['Retyped','Automatic','Unsure']],
 ['goal','Which problem would you most like to fix?',['Time spent','Entry errors']],
 ['system','Where does the second entry go?',['QuickBooks','A spreadsheet','Another system']],
 ['count','How many records do you handle each week?',50000],
 ['minutes','How many minutes does each record take?',480],
 ['owner','Who should approve a draft before it leaves the queue?',['Office manager','Bookkeeper','Business owner']]
]
export function consult(match,answers={}){
  if(!match||match.kind!=='match'||!Number.isSafeInteger(match.t)||!Number.isSafeInteger(match.sourceAt)||
     match.sourceAt<0||match.sourceAt>=match.t||typeof match.id!=='string'||
     !/^demo-[a-z0-9-]{1,36}:[0-9]+$/.test(match.id)||!match.id.endsWith(':'+match.t))return {status:'observe',question:'Show the same record moving between the two screens.'}
  const facts=[]
  for(const [key,q,options] of questions){
    const v=answers[key]
    if(v===undefined)return {status:'ask',key,question:q,options}
    if(Array.isArray(options)?!options.includes(v):!(Number.isInteger(v)&&v>0&&v<=options))
      throw Error('invalid answer for '+key)
    facts.push({id:'answer-'+key,text:q+' '+v})
    if(key==='manual'&&v!=='Retyped')return {status:'clarify',question:v==='Automatic'?
      'Which exception still needs a person to step in?':'Can you repeat the step slowly and tell me when you type?'}
  }
  const {count,minutes,owner,goal,system}=answers
  const hours=count*minutes<3?'<0.1':Math.round(10*count*minutes/60)/10
  const target=system==='QuickBooks'?'prepare draft invoices for QuickBooks after account and tax mapping checks':
    system==='A spreadsheet'?'stage validated rows in a separate import sheet':'test a CSV handoff to the destination system'
  const draft={
    title:goal==='Time spent'?'Reduce repeat entry':'Catch entry errors before posting',
    status:'Internal draft for RapidAi review',
    evidence:match.id,
    baseline:count+' records per week × '+minutes+' min = '+hours+' staff hours per week of estimated work. Measure savings during the pilot.',
    pilot:'Use 20 sample records to '+target+'. Flag missing fields and duplicate numbers.',
    control:owner+' reviews every proposed entry. Keep the current process available. No automatic posting or sending.',
    measure:goal==='Time spent'?'Compare median handling time with the manual process. Check every total.':
      'Compare mismatches per 20 records before and after the pilot. Check every total.',
    unknowns:'Confirm export permissions, field mapping, exceptions and pilot budget. No price or delivery date has been approved.'
  }
  return {status:'draft',draft,facts}
}

export function estimate(video=10,audio=5,voice=30){
  if([video,audio,voice].some(n=>!Number.isFinite(n)||n<0||n>240))throw Error('duration')
  // Totals across all requests, uncached short context. Round only in UI.
  const astra=(input,output)=>(8*input+40*output)/1e6
  const backend=astra(12000,1500)
  const gameText=(60000*0.60+6000*2.40)/1e6
  const review=astra(20000,2000)
  return {consultant:video*0.07+audio*0.05+backend,backend,
    sports:voice*1200*20/1e6+gameText+review,gameText,review}
}
