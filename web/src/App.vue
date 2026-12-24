<script setup>
import {ref,computed,onMounted,onBeforeUnmount} from 'vue'
import {goldEffect,box,duration as goldDuration} from './gold.mjs'
import {Settings,Activity,ArrowUp,ArrowDown,Plus,Play,Pause,SkipBack,SkipForward,Volume2,VolumeX,LockKeyhole,Moon,Gamepad2,X,AppWindow} from 'lucide-vue-next'
const names=['Steam','WeGame','ChatGPT','Codex','Chrome','微信','网易云音乐','IntelliJ IDEA']
const tabs=['主页','游戏','工作']
const pages=ref(JSON.parse(localStorage.pages||'null')||[names.slice(),['Steam','WeGame','网易云音乐','微信'],['ChatGPT','Codex','Chrome','IntelliJ IDEA','微信']])
const page=ref(0), tiles=computed(()=>pages.value[page.value])
const state=ref({}),online=ref(false),clock=ref(new Date()),history=ref({cpu:[],gpu:[]})
const modal=ref(''),notice=ref(''),pin=ref(''),volume=ref(0),editing=ref(false),busy=ref('')
const song=computed(()=>state.value.media)
const cue=new Audio()
const musicOn=ref(false)
const launchError=ref('')
const diagnosis=ref(''),checking=ref(false)
async function diagnose(){
  checking.value=true
  diagnosis.value='正在打开并识别 WeGame，请保持窗口在前台…'
  try{
    const r=await fetch('/api/detect-delta',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(48000)})
    const data=await r.json()
    diagnosis.value=data.message||data.detail||'请重启电脑端服务'
  }catch(e){diagnosis.value=e.message}
  finally{checking.value=false}
}

const gold=ref(null)
let drawGold,observer,frame
onMounted(()=>{
  const canvas=gold.value
  const image=new Image()
  image.onload=()=>{
    drawGold=goldEffect(image,(width,height)=>Object.assign(document.createElement('canvas'),{width,height}))
    observer=new ResizeObserver(([entry])=>{
      // Match the banner's cover sizing and 53% 10% background position.
      const {width,height}=entry.contentRect
      const scale=Math.max(width/image.width,height/image.height)
      Object.assign(canvas.style,{
        left:((width-image.width*scale)*.53+box.x*scale)+'px',
        top:((height-image.height*scale)*.1+box.y*scale)+'px',
        width:box.w*scale+'px',height:box.h*scale+'px'
      })
    })
    observer.observe(canvas.parentElement)
  }
  image.src='/banner-hao.png'
})
function stopGold(){
  cancelAnimationFrame(frame)
  gold.value?.getContext('2d').clearRect(0,0,box.w,box.h)
}
onBeforeUnmount(()=>{observer?.disconnect();stopGold()})
function startGold(preview=false){
  stopGold()
  playMusic()
  if(!preview && matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const start=performance.now()
  function render(now){
    const elapsed=(now-start)/1000
    const t=cue.paused || elapsed>goldDuration+1 ? elapsed : cue.currentTime
    drawGold?.(gold.value.getContext('2d'),t)
    if(t<goldDuration)frame=requestAnimationFrame(render)
  }
  frame=requestAnimationFrame(render)
}
function togglePreview(){
  if(musicOn.value){cue.pause();stopGold()}
  else startGold(true)
}
cue.volume=.4
cue.onpause=cue.onended=()=>{musicOn.value=false}
function playMusic(){
  if(!cue.src)cue.src='/api/launch.wav'
  cue.currentTime=0
  musicOn.value=true
  cue.play().catch(error=>{
    musicOn.value=false
    if(error.name!=='AbortError')toast('启动音乐播放失败，请检查配对和音频文件')
  })
}
let timeout,ws,lastBeat,lastSample
function toast(message){
  notice.value=message
  clearTimeout(timeout)
  timeout=setTimeout(()=>notice.value='',3200)
}
function connect(){
  if(ws && ws.readyState<2)return
  ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws')
  lastBeat=Date.now()
  ws.onmessage=e=>{
    lastBeat=Date.now()
    const data=JSON.parse(e.data)
    online.value=true
    state.value=data
    if(!editing.value)volume.value=data.volume??0
    if(lastSample!==data.stamp){
      for(const key of ['cpu','gpu']){
        const list=history.value[key]
        if(data[key]!=null)list.push(data[key])
        if(list.length>31)list.shift()
      }
      lastSample=data.stamp
    }
  }
  ws.onclose=e=>{
    online.value=false
    state.value={}
    history.value={cpu:[],gpu:[]}
    if(e.code===4401)modal.value='配对'
    else setTimeout(connect,2000)
  }
}
connect()
setInterval(()=>{
  clock.value=new Date()
  if(Date.now()-lastBeat>11000)ws.close()
},1000)
async function send(action,body={}){
  if(action!=='pair'&&!online.value)return toast('电脑未连接')
  try{
    const res=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(body.key==='delta'?90000:5000)})
    const data=await res.json()
    if(!res.ok)throw Error(data.detail||'操作失败')
    if(action==='pair'){modal.value='';connect()}
    if(action==='launch')toast(data.message||'启动指令已发送')
    if(action==='mode')state.value.gaming=!!body.value
    if(action==='mute')state.value.muted=!state.value.muted
  }catch(e){
    if(action==='launch' && body.key==='delta'){
      launchError.value=e.message
      cue.pause()
      stopGold()
    }else toast(e.message)
  }
}
async function launch(key){
  if(busy.value)return
  if(key==='delta'){
    launchError.value=''
    if(!online.value){
      launchError.value='电脑未连接，请检查中控台服务和网络'
      return
    }
  }
  busy.value=key
  const pending=send('launch',{key})
  try{
    if(key==='delta')startGold()
  }catch{toast('启动特效不可用，已继续请求启动游戏')}
  try{await pending}finally{setTimeout(()=>busy.value='',650)}
}
function toggle(key){
  if(tiles.value.includes(key))tiles.value.splice(tiles.value.indexOf(key),1)
  else if(tiles.value.length<8)tiles.value.push(key)
  else return toast('每页最多 8 个，请先取消一个')
  localStorage.pages=JSON.stringify(pages.value)
}
function sprite(i){
  const x=[545,779,1017][i%3],y=[464,625,781][Math.floor(i/3)]
  return {backgroundPosition:(42-x)/16+'em '+(42-y)/16+'em'}
}
function points(key){
  const list=history.value[key]
  return list.map((v,i)=>[350-(list.length-i-1)*350/30,94-v*.87].join(',')).join(' ')
}
function speed(n){
  return n==null?'—':n>=1048576?(n/1048576).toFixed(1)+' MB/s':Math.round(n/1024)+' KB/s'
}
const pad=n=>String(n).padStart(2,'0')
function duration(n=0,long=false){
  return (long?pad(Math.floor(n/3600))+':':'')+pad(Math.floor(n/60)%(long?60:1000))+':'+pad(Math.floor(n%60))
}
const controls=[['静音',VolumeX],['锁屏',LockKeyhole],['休眠',Moon]]
function confirmAction(){
  send(modal.value==='锁屏'?'lock':'sleep',{confirm:true})
  modal.value=''
}
const canWake=!!navigator.wakeLock, padApp=navigator.userAgent.includes('DesktopHubPad/')
const awake=ref(localStorage.awake!=='off'),held=ref(false)
let lock,pending=false
async function syncScreen(){
  if(padApp||!navigator.wakeLock||pending)return
  if(!awake.value||document.hidden){await lock?.release();return}
  if(lock&&!lock.released)return
  pending=true
  try{
    const current=await navigator.wakeLock.request('screen')
    lock=current
    held.value=true
    current.addEventListener('release',()=>{if(lock===current)held.value=false})
    if(!awake.value||document.hidden)await current.release()
  }catch{held.value=false}
  finally{pending=false}
}
function toggleScreen(){
  awake.value=!awake.value
  localStorage.awake=awake.value?'on':'off'
  syncScreen()
}
document.addEventListener('visibilitychange',syncScreen)
window.addEventListener('pageshow',syncScreen)
syncScreen()
async function fullscreen(){
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else await document.documentElement.requestFullscreen({navigationUI:'hide'})
    modal.value=''
  }catch{toast('浏览器不支持全屏')}
}
async function setVolume(){
  await send('volume',{value:volume.value})
  editing.value=false
}
</script>

<template>
<header>
  <strong><i></i>DESKTOP HUB</strong>
  <nav><button v-for="(tab,i) in tabs" :class="{active:i===page}" @click="page=i">{{tab}}</button></nav>
  <div class="connection"><span :class="{online}"></span>{{online?'电脑已连接':'等待连接'}}<button aria-label="设置" @click="modal='设置'"><Settings/></button></div>
</header>
<main>
  <aside class="panel stats">
    <h2><Activity/>性能监控</h2>
    <article v-for="key in ['cpu','gpu']" :class="key">
      <div class="row"><b>{{key.toUpperCase()}} <em>{{state[key]??'—'}}%</em></b><span>{{state[key+'Temp']??'—'}}°C</span></div>
      <svg class="chart" viewBox="0 0 350 100" preserveAspectRatio="none">
        <defs><linearGradient :id="key" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".44"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
        <template v-if="history[key].length">
          <polygon :points="(350-(history[key].length-1)*350/30)+',100 '+points(key)+' 350,100'" :fill="'url(#'+key+')'"/>
          <polyline :points="points(key)" stroke="currentColor" stroke-linejoin="round" fill="none" stroke-width="3"/>
          <circle cx="350" :cy="94-history[key].at(-1)*.87" r="3" fill="currentColor"/>
        </template>
      </svg>
    </article>
    <section v-for="key in ['ram','vram']" :class="key">
      <div class="row"><b>{{key==='ram'?'内存':'显存'}}</b><span>{{state[key]?(state[key][0]/2**30).toFixed(1)+' / '+Math.round(state[key][1]/2**30)+' GB':'—'}}</span></div>
      <div class="segments"><i v-for="n in 19" :class="{lit:state[key]&&n<=Math.round(state[key][0]*19/state[key][1])}"></i></div>
    </section>
    <div class="network"><ArrowDown/>{{speed(state.down)}}<small></small><ArrowUp/>{{speed(state.up)}}</div>
  </aside>
  <div class="center">
    <section class="panel hero">
      <div class="ink-layer" aria-hidden="true"><canvas ref="gold" :width="box.w" :height="box.h"></canvas></div>
      <h1>三角洲行动</h1><strong>DELTA FORCE</strong>
      <button class="start" @click="launch('delta')" :disabled="busy==='delta'"><Play fill="currentColor"/>{{busy==='delta'?'启动中…':'启动游戏'}}</button>
      <button class="cue" @click="togglePreview()">{{musicOn?'停止音乐':'预览特效'}}</button>
    </section>
    <div class="tiles">
      <button class="panel tile" v-for="key in tiles" :key="key" @click="launch(key)" :class="{pressed:busy===key}">
        <span v-if="names.includes(key)" class="sprite" :style="sprite(names.indexOf(key))"></span><AppWindow v-else/>
        <b>{{key}}</b>
      </button>
      <button class="panel tile add" @click="modal='快捷方式'"><Plus/>添加</button>
    </div>
  </div>
  <aside class="right">
    <div class="panel time">
      <strong>{{pad(clock.getHours())}}:{{pad(clock.getMinutes())}}</strong>
      <b>{{clock.getMonth()+1}}月{{clock.getDate()}}日　星期{{'日一二三四五六'[clock.getDay()]}}</b>
    </div>
    <section class="panel music">
      <div class="track"><span class="sprite"></span><div><b>{{song?.title||'暂无播放'}}</b><span>{{song?.artist||'电脑媒体'}}</span></div></div>
      <div><div class="progress"><i :style="{width:Math.min(100,100*(song?.position||0)/(song?.duration||1))+'%'}"></i></div>
      <div class="row"><small>{{duration(song?.position)}}</small><small>{{duration(song?.duration)}}</small></div></div>
      <div class="transport"><button aria-label="上一首" @click="send('prev')"><SkipBack fill="currentColor"/></button><button aria-label="播放或暂停" @click="send('play')"><component :is="song?.playing?Pause:Play" fill="currentColor"/></button><button aria-label="下一首" @click="send('next')"><SkipForward fill="currentColor"/></button></div>
      <div class="volume"><button aria-label="切换静音" @click="send('mute')"><component :is="state.muted?VolumeX:Volume2"/></button><input aria-label="电脑音量" type="range" min="0" max="100" v-model.number="volume" :style="{'--p':volume+'%'}" :disabled="state.volume==null" @input="editing=true" @change="setVolume" @pointercancel="editing=false"><span>{{state.volume==null?'—':volume+'%'}}</span></div>
    </section>
    <section class="panel quick"><h2>快捷控制</h2><div>
      <button v-for="[label,icon] in controls" :class="{green:label==='静音'&&state.muted}" @click="label==='静音'?send('mute'):modal=label"><component :is="icon"/>{{label}}</button>
    </div></section>
  </aside>
</main>
<footer>运行时间　{{state.uptime?duration(state.uptime,true):'--:--:--'}}<button @click="send('mode',{value:state.gaming?0:1})"><Gamepad2/>游戏模式<span :class="{on:state.gaming}"></span></button></footer>

<div class="shade" v-if="modal" @click.self="modal!=='配对'&&(modal='')">
  <section class="panel dialog" role="dialog" :aria-label="modal">
    <h2>{{modal}}<button v-if="modal!=='配对'" @click="modal=''" aria-label="关闭"><X/></button></h2>
    <form v-if="modal==='配对'" @submit.prevent="send('pair',{key:pin})"><p>输入电脑托盘或启动窗口中的 6 位配对码</p><input v-model="pin" inputmode="numeric" maxlength="6" required pattern="[0-9]{6}"><button class="active">连接电脑</button></form>
    <template v-else-if="modal==='快捷方式'"><p>{{tabs[page]}} · 已选 {{tiles.length}} / 8，点按添加或移除</p><div class="options"><button v-for="key in new Set([...tiles,...(state.apps||[])])" v-show="key!=='delta'" :class="{active:tiles.includes(key)}" @click="toggle(key)">{{key}}</button></div><p>更多应用可在电脑的 shortcuts 目录放入 .lnk 快捷方式。</p></template>
    <template v-else-if="modal==='设置'"><p>{{online?(state.admin?'电脑已连接 · 管理员':'电脑已连接 · 普通权限'):'等待连接'}} · {{state.gaming?'游戏模式，每 5 秒采集':'日常模式，每 2 秒采集'}}</p><p v-if="padApp">已启用沉浸全屏。按平板返回键可更改常亮和电脑地址。</p>
<template v-else>
  <button @click="fullscreen">切换全屏</button>
  <button v-if="canWake" @click="toggleScreen">常亮 · {{held?'已开启':awake?'未生效':'已关闭'}}</button>
  <p v-else>当前浏览器无法保持常亮。平板版支持全屏和前台常亮。</p>
  <a href="/desktop-hub.apk" download>下载安卓版 · 桌面一键进入</a>
</template><button @click="modal='快捷方式'">管理当前页应用</button><button :disabled="checking||!online" @click="diagnose">检测 WeGame（不启动游戏）</button><p role="alert" v-if="diagnosis">{{diagnosis}}</p><p>CPU 温度需要 LibreHardwareMonitor 本地 Web 服务。</p></template>
    <template v-else><p>确定要让电脑{{modal}}吗？{{modal==='休眠'?'休眠后需在电脑上唤醒。':''}}</p><button @click="modal=''">取消</button><button class="active" @click="confirmAction">确认{{modal}}</button></template>
  </section>
</div>
<div v-if="launchError" class="shade" @click.self="launchError=''">
  <section class="panel dialog" role="alertdialog" aria-label="启动失败">
    <h2>三角洲启动请求失败</h2><p>{{launchError}}</p>
    <button class="active" @click="launchError=''">知道了</button>
  </section>
</div>
<div v-if="notice" role="status">{{notice}}</div>
</template>
