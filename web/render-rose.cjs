// Offline renderer. Run from web with node render-rose.cjs [stills].
const {createCanvas,loadImage}=require('@napi-rs/canvas')
const {spawn}=require('child_process')
const {once}=require('events')
const fs=require('fs')
const W=1440,H=900,FPS=30
const {sin,cos,PI,exp,pow}=Math
let seed=78931
const rand=()=>((seed=seed*16807%2147483647)/2147483647)
const clamp=x=>Math.min(1,Math.max(0,x))
const smooth=x=>clamp(x)**2*(3-2*clamp(x))
const particles=n=>Array.from({length:n},()=>({
 a:rand()*2*PI,r:rand(),s:rand(),v:rand(),p:rand()*6.28,z:rand()
}))
const embers=particles(510),sparks=particles(880),loose=particles(95)
const layers=[9,8,7,6,5,4,4,3,3,3]
const flower=layers.flatMap((n,j)=>particles(n).map((p,i)=>({
 ...p,theta:(i+.12*p.s)*2*PI/n+j*1.91,layer:j
})))
let c,ink,dust=[]
function glow(x,y,w,h,color){
 c.save()
 c.translate(x,y);c.scale(w,h)
 const g=c.createRadialGradient(0,0,0,0,0,1)
 g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00')
 c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore()
}
// The banner's isolated gold ink is the source of the departing fragments.
async function brush(){
 const src=await loadImage('public/banner-hao.png')
 ink=createCanvas(580,502)
 const b=ink.getContext('2d')
 b.drawImage(src,-811,-124)
 const data=b.getImageData(0,0,580,502)
 for(let i=0;i<data.data.length;i+=4){
   const [r,g,blue]=data.data.subarray(i,i+3)
   const alpha=clamp((r-blue-9)/42)*clamp((r-80)/55)
   data.data[i+3]=255*alpha
   if(alpha>.8&&rand()<.027)dust.push({x:i/4%580-290,y:Math.floor(i/2320)-251,v:rand(),s:rand(),a:rand()})
 }
 b.putImageData(data,0,0)
}
function petal(p,open){
 const g=c.createLinearGradient(-.26,-1,.12,.1)
 ;['#ff6261','#d50a32','#920019','#3b0010','#110008'].forEach((v,i)=>g.addColorStop([0,.13,.48,.81,1][i],v))
 c.fillStyle=g
 const lip=.82+.15*p.s
 c.beginPath();c.moveTo(.02,.08)
 c.bezierCurveTo(-.32,.03,-.77,-.44,-.63,-lip)
 c.bezierCurveTo(-.53,-1.08,-.2,-.83,.02,-.96)
 c.bezierCurveTo(.27,-1.09,.71,-.98,.66,-.73)
 c.bezierCurveTo(.61,-.31,.29,-.16,.02,.08);c.fill()
 const rim=c.createLinearGradient(-.62,0,.7,0)
 rim.addColorStop(0,'#650013');rim.addColorStop(.35,'#ff3948')
 rim.addColorStop(.7,'#ff9b82');rim.addColorStop(1,'#7b021b')
 c.fillStyle=rim;c.beginPath();c.moveTo(-.63,-lip)
 c.bezierCurveTo(-.53,-1.08,-.2,-.83,.02,-.96)
 c.bezierCurveTo(.27,-1.09,.71,-.98,.66,-.73)
 c.bezierCurveTo(.56,-1.02,.3,-.88,.03,-.86-open*.07)
 c.bezierCurveTo(-.25,-.76,-.48,-1,-.63,-lip);c.fill()
}
function draw(t){
 const frame=createCanvas(W,H)
 c=frame.getContext('2d')
 const d=t-1.76,dt=Math.max(0,d),crush=smooth((t-1.15)/.61)
 const travel=1-exp(-dt*5)+dt*.16
 const flash=d<0?0:exp(-d*13)
 c.fillStyle='#070409';c.fillRect(0,0,W,H);c.translate(W/2,H/2)
 glow(0,0,930,640,'#61031c88')
 glow(-320,-200,710,470,'#a91d282f')
 glow(0,0,550,510,'#db07254a')
 for(const p of embers){
   const x=1550*(p.r-.5)+t*16*sin(p.p),y=530-((p.v*1150+t*(12+p.s*31))%1100)
   c.globalAlpha=(.45+.38*sin(t*2+p.p))*p.z
   c.fillStyle=p.v>.5?'#ffb672':'#ff3452'
   c.fillRect(x,y,1+2*p.z,1+3*p.z)
 }
 c.globalAlpha=1
 // Inward arcs accelerate into the crush.
 c.globalCompositeOperation='lighter'
 for(const p of sparks){
   if(d<0){
     const r=(p.r*840+90)*(1-crush*.94)
     const a=p.a+t*.24+p.v*.3+crush*.52
     c.globalAlpha=(.13+.75*crush)*p.s
     c.strokeStyle=p.z>.7?'#ffc879':'#eb1235'
     c.lineWidth=.6+p.z*1.5
     c.beginPath();c.moveTo(r*cos(a),r*sin(a))
     const tail=r*(1+.35*crush*p.z)+3
     c.lineTo(tail*cos(a-.06*crush),tail*sin(a-.06*crush));c.stroke()
   }else{
     const r=travel*(135+1000*p.r),x=cos(p.a)*r*1.27,y=sin(p.a)*r+63*dt*dt*p.v
     c.globalAlpha=clamp(1-d/(.3+2.3*p.s))
     c.lineWidth=.5+2.2*p.v;c.strokeStyle=p.z>.4?'#ff9e45':'#e91829'
     c.beginPath();c.moveTo(x,y)
     const l=1+145*exp(-dt*8)*p.s
     c.lineTo(x-l*cos(p.a),y-l*sin(p.a));c.stroke()
   }
 }
 c.globalAlpha=1;c.globalCompositeOperation='source-over'
 for(const p of flower){
   const j=p.layer,theta=p.theta+.21*t+crush*.73
   const r=(.8+.24*smooth(t/.95))*(1-.85*crush)*(212*pow(.79,j))*(.93+p.v*.16)
   const distance=travel*(300+p.r*665)
   const a=theta+.2*p.s
   const x=(r*.32+distance*1.32)*sin(a),y=-(r*.32+distance)*cos(a)+dt*dt*95
   const h=r*.97+smooth(dt/.18)*(27+65*p.s)
   c.save();c.translate(x,y);c.rotate(theta+.36+dt*(p.v-.5)*9)
   c.scale(h*(.93+j*.08)*cos(dt*(4+p.z*6)),h*(1-.15*crush))
   c.globalAlpha=1-smooth((dt-1.2)/1.55)
   petal(p,crush);c.restore()
 }
 if(d<0){
   glow(0,0,53,53,'#300009e0')
   glow(0,0,26,26,'#170008ef')
   c.globalAlpha=crush
   glow(0,0,260,220,'#ff3813cf');glow(0,0,145,120,'#ffcf70ee')
   glow(0,0,675,4,'#fff8bdff')
   c.globalAlpha=1
 }
 if(d>=0){
   c.globalCompositeOperation='lighter'
   glow(0,0,590,440,'#f08b2536')
   c.globalAlpha=flash
   glow(0,0,1000,830,'#ff9e6aff');glow(0,0,650,590,'#fffbe0ff')
   glow(0,0,920,35,'#ffdec4ff')
   c.globalAlpha=1;c.globalCompositeOperation='source-over'
   const scale=(.16+.99*(1-exp(-dt*18))-.22*(1-exp(-dt*3)))
   c.save();c.scale(scale,scale)
   c.globalAlpha=1-smooth((d-1.6)/.57)
   c.drawImage(ink,-290,-251)
   c.restore()
   c.globalCompositeOperation='lighter'
   for(const p of dust){
     const q=smooth((d-1.39-p.a*.45)/.94)
     c.globalAlpha=clamp(flash+q*6)*(1-q)
     const x=p.x*scale+q*(130+510*p.s),y=p.y*scale-q*(295*p.v+40)
     c.fillStyle='#ffb347';c.fillRect(x,y,1+p.v*3,1+p.s*3)
   }
   c.globalAlpha=1;c.globalCompositeOperation='source-over'
 }
 for(const p of loose){
   const r=travel*(280+1080*p.r)+((d<0)?900-810*crush:85)
   const a=p.a+.3*t
   const x=cos(a)*r*1.22,y=sin(a)*r*.84+80*dt*dt
   const h=7+p.s**4*80
   c.save();c.translate(x,y);c.rotate(p.p+t*(p.z*4-2))
   c.scale(h*cos(p.a+3*t),h)
   c.globalAlpha=(d<0?.58:1)*(1-smooth((dt-1.55)/1.14))
   petal(p,0);c.restore()
 }
 c.fillStyle='rgba(5,3,6,'+(1-smooth(t/.25)*(1-smooth((t-3.94)/.55)))+')'
 c.fillRect(-W/2,-H/2,W,H)
 return frame
}
async function main(){
 await brush()
 if(process.argv[2]==='stills'){
   const grid=createCanvas(1200,750)
   ;[1,1.6,1.9,2.7].forEach((t,i)=>grid.getContext('2d').drawImage(draw(t),i%2*600,Math.floor(i/2)*375,600,375))
   fs.writeFileSync('../rose-check.jpg',grid.toBuffer('image/jpeg',90))
   return
 }
 const enc=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pixel_format','rgba','-video_size',W+'x'+H,'-framerate','30','-i','-','-an','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart','public/rose.mp4'],{stdio:['pipe','inherit','inherit']})
 for(let i=0;i<135;i++)if(!enc.stdin.write(draw(i/FPS).data()))await once(enc.stdin,'drain')
 enc.stdin.end()
 if((await once(enc,'close'))[0])process.exitCode=1
}
main()
