// Input adapter for the fixed 320 x 180 synthetic artwork only. It has no
// timestamps, scenario labels, original frames, team names or scorer inputs.
// Never run against untrusted footage in place of a calibrated detector.
import {W,H} from '../core.mjs'

export function normalizeFixture(pixels, mode){
  if(!(pixels instanceof Uint8ClampedArray) || pixels.length !== W*H*4 ||
    !['work','soccer'].includes(mode)) throw new TypeError('invalid fixture')
  const out = pixels.slice()
  // Recover white ink and dark background. Uncertain samples stay invalid.
  // The original parser still checks every pixel, glyph, gap and margin.
  function panel(x,y,w,h){
    for(let j=y;j<y+h;j++) for(let i=x;i<x+w;i++){
      const k=4*(W*j+i), r=pixels[k], g=pixels[k+1], b=pixels[k+2]
      if(pixels[k+3]!==255)continue
      if(Math.min(r,g,b)>=170) out.set([255,255,255],k)
      else if(r<=78 && g<=86 && b>=5 && b<=100 && b>=r)
        out.set([13,25,41],k)
      else out[k+3]=0
    }
  }
  if(mode==='work'){
    panel(26,76,109,19); panel(186,76,109,19)
    return out
  }
  panel(118,5,24,14); panel(176,5,24,14)
  // Chroma subsampling bleeds color over edges. Demand a bright, isolated
  // 5x5 disk with all 21 interior samples present and strong yellow contrast.
  // No hole filling, prior location, trajectory extrapolation or color guessing.
  const luma=new Uint8Array(W*H)
  for(let i=26*W;i<W*H;i++){
    const k=4*i
    if(pixels[k+3]===255)
      luma[i]=(77*pixels[k]+150*pixels[k+1]+29*pixels[k+2])>>8
    // Start with the original yellow detector disabled in this region.
    if(out[k]>238 && out[k+1]>198 && out[k+2]<55)out[k+3]=0
  }
  let found=null
  for(let y=28;y<H-2;y++)for(let x=2;x<W-2;x++){
    const i=W*y+x, k=i*4
    if(luma[i]<170 || pixels[k]-pixels[k+2]<95 || pixels[k+1]-pixels[k+2]<90)continue
    const indices=[]
    let red=0,green=0,brightness=0
    disk: for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      const n=i+dy*W+dx, p=n*4
      if(Math.abs(dx)+Math.abs(dy)===4){
        if(luma[n]>=180 || pixels[p+3]!==255){indices.length=0;break disk}
        continue
      }
      if(luma[n]<155)break disk
      indices.push(p)
      brightness+=luma[n]
      red+=pixels[p]-pixels[p+2];green+=pixels[p+1]-pixels[p+2]
    }
    if(indices.length!==21 || brightness<190*21 || red<90*21 || green<80*21)continue
    if(found)return out // Ambiguous. The detector stays disabled.
    found=indices
  }
  if(found)for(const p of found)out.set([255,225,34,255],p)
  return out
}
