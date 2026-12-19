// Node-only UI wiring test with small stand-ins. No browser, rendering or audio device.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const html=readFileSync(process.argv[2]||'RapidAi-Visual-Lab.html','utf8')
assert.match(html,/connect-src 'none'/)
const script=html.split('<script>')[1].split('</script>')[0]
assert.doesNotMatch(script,/fetch\s*\(|XMLHttpRequest|WebSocket|getUserMedia|getDisplayMedia|sendBeacon|localStorage/)
const all=new Map(),menus=[],voices=[]
class Element {
  children=[];dataset={};textContent=''
  constructor(tag){this.tag=tag}
  setAttribute(k,v){this[k]=v}
  reportValidity(){return true}
  replaceChildren(...args){this.children=args}
  append(...args){this.children.push(...args)}
  prepend(n){this.children.unshift(n)}
  getContext(){return {putImageData(){},drawImage(){},fillText(){}}}
}
for(const m of html.matchAll(/<([a-z0-9]+)\b([^>]+)>/gi)){
  const el=new Element(m[1])
  for(const attr of m[2].matchAll(/([a-z-]+)="([^"]*)"/gi)) el[attr[1]]=attr[2]
  if(el.id)all.set(el.id,el)
  if(el['data-view']){el.dataset.view=el['data-view'];menus.push(el)}
}
const el=k=>all.get(k)
el('scenario').value=html.match(/<option value="([^"]+)"/)[1]
const document={
  createElement:t=>new Element(t),getElementById:el,
  querySelectorAll:s=>s==='nav button'?menus:['video','audio','voice'].map(el),
  addEventListener(){}
}
class Audio {
  constructor(data){assert.match(data,/^data:audio\/wav;base64,UklGR/);voices.push(this)}
  play(){this.played=true;return Promise.resolve()}
  pause(){this.paused=true}
}
let step,now=0
runInNewContext(script,{document,Audio,ImageData:class{},performance:{now:()=>now},
  requestAnimationFrame:f=>{step=f},cancelAnimationFrame:()=>{step=null},
  clearTimeout(){},setTimeout(fn){fn()}},{timeout:6000})
function tree(e){return [e,...e.children.flatMap(tree)]}
const answer=label=>tree(el('question')).find(n=>n.textContent===label).onclick()
const content=()=>tree(el('question')).map(n=>n.textContent).join(' ')
assert.match(content(),/retype/)
el('again').onclick();answer('Automatic');assert.match(content(),/exception/)
el('reset').onclick();answer('Retyped');answer('Entry errors');answer('A spreadsheet')
for(const n of [100,6]){
  tree(el('question')).find(o=>o.tag==='input').value=n
  answer('Next')
}
answer('Business owner')
assert.match(content(),/10 staff hours/);assert.match(content(),/import sheet/)
el('example').onclick();assert.match(content(),/4 staff hours/)
menus[1].onclick()
el('sound').onclick();el('toggle').onclick()
for(now=100;now<=12400;now+=100){
  step()
  if(now===2200)assert.equal(el('caption').textContent,'No call')
  if(now===2800)assert.match(el('caption').textContent,/Goal for Harbor/)
  if(now===8800)assert.match(el('caption').textContent,/Correction/)
}
assert.equal(voices.length,2)
assert.ok(voices.every(v=>v.played))
for(const o of html.matchAll(/<option value="([^"]+)"/g)){
  el('scenario').value=o[1];el('scenario').onchange();el('end').onclick()
  if(!['confirmed','overturned'].includes(o[1]))assert.equal(el('caption').textContent,'No call')
}
menus[2].onclick()
assert.equal(el('cprice').textContent,'$1.11')
assert.equal(el('sprice').textContent,'$1.01')
el('voice').value=0;el('voice').oninput()
assert.equal(el('sprice').textContent,'$0.29')
console.log('PASS · HTML bundle logic with test doubles. Sample and custom proposals, clarification, all scenarios, timing, both audio triggers and price changes. Browser rendering and device playout untested.')
