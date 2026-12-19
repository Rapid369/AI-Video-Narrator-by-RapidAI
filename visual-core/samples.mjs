import {W,H,glyphs,Stream} from './core.mjs'

function painter(color){
  const pixels=new Uint8ClampedArray(W*H*4)
  const box=(x,y,w,h,c)=>{
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
      const k=(j*W+i)*4
      pixels[k]=c>>16;pixels[k+1]=c>>8&255;pixels[k+2]=c&255;pixels[k+3]=255
    }
  }
  box(0,0,W,H,color)
  const digit=(str,x,y,s)=>{
    for(const char of str){
      for(let i=0;i<15;i++)if(glyphs[char][i]==='1')box(x+i%3*s,y+Math.floor(i/3)*s,s,s,0xffffff)
      x+=4*s
    }
  }
  return {pixels,box,digit}
}

export function work(t,source='4821',destination=t>=1400?source:'',session='demo-shop'){
  const {pixels,box,digit}=painter(0x0b1421)
  for(const x of [12,172]){
    box(x,30,136,114,0x192838)
    box(x+12,68,112,35,0x0d1929)
    box(x+12,116,72,3,0x405369)
    box(x+12,125,42,3,0x405369)
    box(x+12,30,32,2,x===12?0x5ee5bb:0xadabff)
  }
  digit(source,58,78,3);digit(destination,218,78,3)
  return {mode:'work',session,synthetic:true,t,replay:false,pixels}
}

export const cases=['confirmed','unconfirmed','overturned','wide','replay','conflict']
export function soccer(t,scenario='overturned',session='demo-field'){
  if(!cases.includes(scenario))throw Error('unknown play')
  const {pixels,box,digit}=painter(0x103e35)
  for(let j=0;j<10;j++)box(12+j*28,30,14,136,0x15463c)
  const line=0x7eb4a1
  const rect=(x,y,w,h)=>{box(x,y,w,1,line);box(x,y+h,w,1,line);box(x,y,1,h,line);box(x+w,y,1,h+1,line)}
  rect(12,30,280,136);rect(239,54,53,88);rect(270,74,22,48);rect(292,70,14,40)
  box(148,30,1,136,line)
  for(let a=0;a<6.29;a+=0.018)box(Math.round(148+22*Math.cos(a)),Math.round(98+22*Math.sin(a)),1,1,line)
  for(let x=295;x<306;x+=3)box(x,71,1,39,0x679e8c)
  box(0,0,W,26,0x0d1929)
  const replay=scenario==='replay'||(t>=5600&&t<8000)
  const elapsed=t>=5600&&t<8000?t-5600:t
  const shift=Math.round(Math.min(1,elapsed/2200)*17)
  for(const [px,py,home] of [[42,105,1],[78,91,1],[112,51,1],[129,129,1],[159,70,1],
    [175,126,0],[207,88,0],[220,60,0],[237,114,0],[267,90,0]]){
    const x=px+(home?shift:-Math.round(shift/3))
    box(x-3,py-3,7,7,0x0d2828);box(x-2,py-2,5,5,home?0x64f6cc:0xe6d6ff)
  }
  const scored=t>=2600&&scenario!=='wide'&&scenario!=='conflict'&&!(scenario==='overturned'&&t>=8400)
  digit(scored?'1':'0',127,7,2);digit('0',185,7,2)
  if(elapsed<=2400){
    const x=Math.min(302,98+Math.round(elapsed*.09))
    const y=scenario==='wide'?55:90
    box(x-2,y-1,5,3,0xffe122);box(x-1,y-2,3,5,0xffe122)
  }
  let official
  if(t===2800&&scenario!=='unconfirmed')official={session,at:t,type:'goal',source:'scorer',team:'Harbor',score:'10',id:'gate-1'}
  if(t===8800&&scenario==='overturned')official={session,at:t,type:'overturn',source:'scorer',score:'00',id:'gate-2',ref:'gate-1'}
  return {mode:'soccer',session,t,synthetic:true,replay,pixels,official}
}
export function timeline(scenario){
  const stream=new Stream('soccer','demo-field')
  const frames=[],cues=[]
  for(let t=0;t<=12400;t+=100){
    const f=soccer(t,scenario),e=stream.push(f,t)
    if(e.confirmed)cues.push({id:e.id,startMs:t,endMs:t+3000,text:e.text})
    frames.push({t,event:e,score:stream.score,official:f.official?.type})
  }
  return {cues,frames}
}
export function demonstration(){
  const stream=new Stream('work','demo-shop')
  for(let t=0;t<=1400;t+=100)stream.push(work(t),t)
  return stream.match
}
