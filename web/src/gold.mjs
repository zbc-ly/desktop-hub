// Coordinates in the original banner, limited to the calligraphy.
export const box={x:802,y:68,w:590,h:634}
export const duration=3.1
export function goldEffect(image, makeCanvas){
  const {x,y,w,h}=box
  const mask=makeCanvas(w,h),m=mask.getContext('2d')
  m.drawImage(image,-x,-y)
  const pixels=m.getImageData(0,0,w,h),points=[]
  const clip=v=>Math.max(0,Math.min(1,v))
  let seed=4517
  function random(){
    seed=(seed*16807)%2147483647
    return seed/2147483647
  }
  for(let i=0;i<pixels.data.length;i+=4){
    const p=pixels.data
    const a=clip((p[i]-p[i+2]-12)/38)*clip((p[i]-80)/55)
    p[i]=p[i+1]=p[i+2]=255
    p[i+3]=a*255
    if(a>.85 && random()<.004){
      const u=i/4%w,v=Math.floor(i/4/w)
      const angle=Math.atan2(v-300,u-300)+(random()-.5)*1.4
      const speed=40+random()*180
      points.push({u,v,dx:Math.cos(angle)*speed,dy:Math.sin(angle)*speed,
        delay:random()*.12,size:random()*3+1,life:.4+random()*.78})
    }
  }
  m.putImageData(pixels,0,0)
  const light=makeCanvas(w,h),l=light.getContext('2d')
  // Cache the soft halo once. Only the ink and individual sparks move.
  const halo=makeCanvas(w,h),g=halo.getContext('2d')
  g.shadowBlur=32
  g.shadowColor='#ffae16'
  g.shadowOffsetX=w
  g.drawImage(mask,-w,0)
  return function draw(ctx,t){
    ctx.clearRect(0,0,w,h)
    if(t>=duration||t<=0)return
    const d=t-1.76
    const flash=d<0?Math.pow(clip(1+d/.48),3):Math.exp(-d*5)
    const sweep=clip((t-.09)/1.57)
    const s=-200+1130*sweep
    const shine=l.createLinearGradient(s-115,0,s+115,83)
    ;['#ff970000','#ffb712b0','#fffed9ff','#ffca39cd','#ffa80b00'].forEach((v,i)=>shine.addColorStop(i/4,v))
    l.clearRect(0,0,w,h)
    l.fillStyle=shine
    l.fillRect(0,0,w,h)
    l.globalCompositeOperation='destination-in'
    l.drawImage(mask,0,0)
    l.globalCompositeOperation='source-over'
    ctx.save()
    ctx.globalAlpha=.17*Math.sin(Math.PI*sweep)+flash
    ctx.drawImage(halo,0,0)
    ctx.globalAlpha=flash*.85
    ctx.drawImage(mask,0,0)
    ctx.globalAlpha=1
    ctx.drawImage(light,0,0)
    for(const p of points){
      const age=d-p.delay
      const near=Math.abs(p.u+p.v*.36-s-115)
      if(age<0){
        if(near>45)continue
        ctx.globalAlpha=(1-near/45)*.9
        ctx.fillStyle='#fffed9'
        ctx.fillRect(p.u,p.v,p.size*1.5,p.size*1.5)
        continue
      }
      if(age>p.life)continue
      const f=1-Math.exp(-age*4)
      const a=p.u+f*p.dx,b=p.v+f*p.dy+63*age*age
      const edge=clip(Math.min(a,b,w-a,h-b)/40)
      ctx.globalAlpha=edge*(1-age/p.life)
      ctx.lineWidth=p.size
      ctx.strokeStyle=p.size>2.7?'#fff3ac':'#ffc239'
      ctx.beginPath()
      ctx.moveTo(a,b)
      ctx.lineTo(a-p.dx*(1-f)*.105,b-p.dy*(1-f)*.105-3*age)
      ctx.stroke()
    }
    ctx.restore()
  }
}
