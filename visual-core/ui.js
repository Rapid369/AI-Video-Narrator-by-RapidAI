// Inlined after the core and fixture modules by build_demo.py
const $=id=>document.getElementById(id)
const raster=document.createElement('canvas')
raster.width=W;raster.height=H
function display(id,frame){
  const c=$(id).getContext('2d')
  raster.getContext('2d').putImageData(new ImageData(frame.pixels,W,H),0,0)
  c.imageSmoothingEnabled=false;c.drawImage(raster,0,0,960,540)
  return (text,x,y,size,color='#ecf5ff')=>{
    c.textAlign='center';c.fillStyle=color;c.font='600 '+size+'px system-ui'
    c.fillText(text,x*3,y*3)
  }
}
let answers={},matched=demonstration(),workTimer=0
function drawWork(t){
  const label=display('work',work(t))
  label('WORK ORDER',80,54,26,'#70e6c4');label('BILLING FORM',240,54,26,'#beb5ff')
  label('→',160,91,48)
  if(t<1400)label('Empty',240,89,26,'#91a4b9')
  label('00:00.0',80,162,21,'#b8c8dc')
  label(t<1400?'Waiting for entry':'00:01.4',240,162,21,'#b8c8dc')
  $('seen').textContent=t<1400?'Watching the billing field…':
    'The same number appeared on both screens 1.4 seconds apart. The image alone cannot tell us who entered it.'
}
function node(tag,text,cls){
  const n=document.createElement(tag);n.textContent=text
  if(cls)n.className=cls
  return n
}
function showQuestion(){
  const result=consult(matched,answers),root=$('question')
  root.replaceChildren()
  const keys=Object.keys(answers)
  $('progress').textContent=result.status==='draft'?'Internal draft · review only':
    result.status==='ask'?'Discovery · '+(keys.length+1)+' / 6':'Follow-up'
  if(result.status==='observe'){root.append(node('p',result.question));return}
  if(result.status==='draft'){
    const d=result.draft
    root.append(node('h2',d.title))
    for(const [k,title] of [['baseline','Workload'],['pilot','Pilot'],['control','Approval'],['measure','Success test'],['unknowns','Open items']]){
      const p=node('p',d[k]);p.prepend(node('b',title+'  '));root.append(p)
    }
    root.append(node('small','Sample evidence · '+d.evidence+' · 6 answers'))
  }else{
    root.append(node('h2',result.question))
    if(result.status==='ask'){
      const answer=value=>{answers[result.key]=value;showQuestion()}
      if(Array.isArray(result.options)){
        const group=node('div','','options')
        for(const option of result.options){
          const b=node('button',option);b.onclick=()=>answer(option);group.append(b)
        }
        root.append(group)
      }else{
        const n=node('input','');n.type='number';n.required=true;n.min=1;n.max=result.options
        n.setAttribute('aria-label',result.question)
        n.value=result.key==='count'?60:4
        const b=node('button','Next','primary'),group=node('div','','bar')
        b.onclick=()=>{if(n.reportValidity())answer(Number(n.value))}
        n.onkeydown=e=>{if(e.key==='Enter')b.click()};group.append(n,b);root.append(group)
      }
      root.append(node('small','Answer as the sample customer. The proposal stays here for review.'))
    }else if(result.status==='clarify')root.append(node('p','No proposal yet. We need a clearer example of manual work.'))
  }
  if(keys.length){
    const back=node('button','← Previous answer','text')
    back.onclick=()=>{delete answers[keys.at(-1)];showQuestion()};root.append(back)
  }
}
$('reset').onclick=()=>{answers={};showQuestion()}
$('example').onclick=()=>{
  answers={manual:'Retyped',goal:'Time spent',system:'QuickBooks',count:60,minutes:4,owner:'Bookkeeper'}
  showQuestion()
}
$('again').onclick=()=>{
  clearTimeout(workTimer);matched=null;drawWork(0);showQuestion()
  $('example').disabled=true
  workTimer=setTimeout(()=>{matched=demonstration();drawWork(1400);$('example').disabled=false;showQuestion()},1400)
}
drawWork(1400);showQuestion()

const voiceFiles=/*SOUNDS*/
const tracks=voiceFiles.map(data=>new Audio('data:audio/wav;base64,'+data))
let current=timeline('overturned'),ms=0,playing=false,enabled=false,startTime=0,request,active=-1
function mute(){
  for(const a of tracks)a.pause()
  active=-1
}
function sync(){
  const cue=current.cues.find(q=>q.startMs<=ms&&ms<q.endMs)
  const idx=cue?speech.indexOf(cue.text):-1
  if(!playing||!enabled||idx<0){if(active!==-1)mute();return}
  if(idx!==active){
    mute();active=idx;const audio=tracks[idx]
    audio.currentTime=(ms-cue.startMs)/1000
    audio.play().catch(e=>{if(e.name!=='AbortError')$('soundnote').textContent='This browser blocked playback. Captions are available.'})
  }
}
function paint(){
  const frame=current.frames[Math.min(124,Math.floor(ms/100))]
  const scene=soccer(frame.t,$('scenario').value),label=display('pitch',scene)
  label('HARBOR',89,15,22,'#70e6c4');label('GROVE',230,15,22,'#c5baff');label('–',160,15,25)
  if(scene.replay)label('REPLAY',282,15,19,'#f8cf82')
  $('seek').value=frame.t;$('clock').textContent=(frame.t/1000).toFixed(1)+' s'
  $('score').textContent='Harbor  '+frame.score+' – 0  Grove'
  const log=$('trail');log.replaceChildren()
  let rows=[],prev='',explain='The yellow ball is tracked from the pixels. The score stays at zero until a call is verified.'
  for(const {t,event:e} of current.frames){
    if(t>frame.t)break
    let note=''
    if(e.kind==='crossing'){note='Ball crossed the line';explain='Waiting for a matching score and scorer decision.'}
    if(e.kind==='hold'&&e.board==='10'&&prev!=='10')note='Score graphic changed'
    if(e.kind==='goal'){note='Scorer confirmed · '+e.delay+' ms wait';explain='The crossing, score graphic and scorer agree. No player was identified.'}
    if(e.kind==='replay'&&prev!=='replay')note='Replay suppressed'
    if(e.kind==='correction'){note='Scorer overturned the goal';explain='The score was reversed. A correction refers back to the original call.'}
    if(e.kind==='unconfirmed'){
      note=prev==='10'?'No scorer confirmation':'Verification window closed'
      explain='No matching confirmation arrived in time. The commentator stays silent.'
    }
    if(note)rows.push([t,note])
    prev=e.kind==='hold'?e.board:e.kind
  }
  if($('scenario').value==='replay')explain='The replay flag disables scoring. This is a repeated view of an earlier play.'
  if($('scenario').value==='wide'&&ms>=2200)explain='The ball went wide of the posts. A scorer message alone cannot trigger a goal.'
  if($('scenario').value==='conflict'&&ms>=2800)explain='The scorer and graphic disagree. Hold the call for the producer.'
  if(!rows.length)rows.push([0,'Tracking started'])
  for(const [t,note] of rows){
    const li=node('li',note);li.prepend(node('b',(t/1000).toFixed(1)+'s'));log.append(li)
  }
  const cue=current.cues.find(q=>q.startMs<=ms&&ms<q.endMs)
  const last=current.cues.filter(q=>q.startMs<=ms).at(-1)
  $('caption').textContent=cue?'“'+cue.text+'”':ms>=12400&&last?'Last call · “'+last.text+'”':'No call'
  $('state').textContent=scene.replay?'Replay':cue?'Verified':frame.event.kind==='hold'?'Checking':'Monitoring'
  $('reason').textContent=explain
  sync()
}
function pause(){
  playing=false;cancelAnimationFrame(request);mute();$('toggle').textContent=ms>=12400?'Replay':'Play'
}
function tick(){
  ms=Math.min(12400,performance.now()-startTime)
  if(Math.floor(ms/100)!==Number($('seek').value)/100)paint()
  else sync()
  if(ms>=12400)pause()
  else request=requestAnimationFrame(tick)
}
$('toggle').onclick=()=>{
  if(playing)return pause()
  if(ms>=12400)ms=0
  playing=true;startTime=performance.now()-ms;$('toggle').textContent='Pause';tick()
}
$('sound').onclick=()=>{
  enabled=!enabled;$('sound').textContent=enabled?'Sound on':'Sound off'
  if(!enabled)mute()
  else sync()
}
$('end').onclick=()=>{ms=12400;pause();paint()}
$('seek').oninput=()=>{ms=Number($('seek').value);pause();paint()}
$('scenario').onchange=()=>{ms=0;pause();current=timeline($('scenario').value);paint()}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
for(const btn of document.querySelectorAll('nav button'))btn.onclick=()=>{
  pause()
  for(const b of document.querySelectorAll('nav button')){
    b.setAttribute('aria-pressed',String(b===btn));$(b.dataset.view).hidden=b!==btn
  }
}
paint()
function cost(){
  const v=+$('video').value,a=+$('audio').value,s=+$('voice').value
  const values=estimate(v,a,s)
  $('vnum').textContent=v;$('anum').textContent=a;$('snum').textContent=s
  $('cprice').textContent='$'+values.consultant.toFixed(2);$('sprice').textContent='$'+values.sports.toFixed(2)
}
for(const n of document.querySelectorAll('.calc input'))n.oninput=cost
cost()
