'use strict';
const app=document.querySelector('#app'), meta=document.querySelector('#meta');
let pendingKick=null,session,stream,s,lastEffect='',busy=false,noticeTimer;
const el=id=>document.getElementById(id);
// Each device remembers its seat per room so a dropped or closed tab can rejoin as the same player.
const store={get(room){try{return JSON.parse(localStorage.getItem('sorimaeul:'+room));}catch{return null;}},
  set(id){try{localStorage.setItem('sorimaeul:'+id.room,JSON.stringify({room:id.room,key:id.key}));localStorage.setItem('sorimaeul:last',id.room);}catch{}},
  drop(room){try{localStorage.removeItem('sorimaeul:'+room);if(localStorage.getItem('sorimaeul:last')===room)localStorage.removeItem('sorimaeul:last');}catch{}},
  last(){try{return this.get(localStorage.getItem('sorimaeul:last'));}catch{return null;}}};
const esc=v=>String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const btn=(label,action,light=false,disabled=false)=>'<button data-act="'+action+'" class="'+(light?'light':'')+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
function notice(msg){el('notice').textContent=msg;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>el('notice').textContent='',4500);}
async function api(action,extra={}){
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...session,action,...extra})});
  const data=await res.json();if(!res.ok)throw Object.assign(new Error(data.error),{status:res.status});return data;
}
function home(invite,forget){
  if(forget&&session)store.drop(session.room);
  stream?.close();stream=null;session=null;s=null;lastEffect='';history.replaceState(null,'',location.pathname);
  document.querySelector('dialog')?.remove();
  meta.textContent='3학년 과학 · 소리의 성질';
  app.innerHTML='<section class="sheet home"><div><div class="counter"><span class="stamp">💌</span><b>소리마을에서 온 편지</b></div><h1>조용한 하루의<br><span class="hl">인생게임</span></h1><p>학교에서 집까지, 소음을 줄이는 선택을 해요. 정답이 없는 생활 선택은 고르는 것마다 이야기가 달라져요!</p></div><form class="entry" id="entry"><label for="roomcode">우리 반 입장 코드</label><input id="roomcode" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="숫자 6자리" autocomplete="off"><button type="submit">학생으로 입장</button><p class="tiny">게임용 동물 별명을 뽑아 드려요.</p><button type="button" class="light" data-act="create">교사 · 새 방 만들기</button></form></section>';
  if(/^\d{6}$/.test(invite))el('roomcode').value=invite;
  const back=store.last();
  if(back && (!invite || invite===back.room))el('entry').insertAdjacentHTML('afterbegin','<button type="button" class="resume" data-act="resume">🔄 방 '+back.room+'에서 이어하기</button>');
}
function connect(id){
  stream?.close();session=id;store.set(id);history.replaceState(null,'','#'+id.room+'.'+id.key);
  stream=new EventSource('/events?'+new URLSearchParams(id));
  stream.onmessage=e=>{s=JSON.parse(e.data);render();};
  stream.addEventListener('closed',()=>{home('',true);notice('방과 점수 기록을 지웠어요.');});
  stream.addEventListener('kicked',()=>{home('',true);notice('선생님이 방에서 내보냈어요. 코드로 다시 들어올 수 있어요.');});
  stream.addEventListener('left',()=>{home('',true);notice('방에서 나왔어요.');});
  stream.onerror=async()=>{try{await api('state');notice('연결을 다시 맺고 있어요.');}catch(e){if(e.status===404 || e.status===403){home('',true);notice(e.message);}else notice('연결을 확인해 주세요. 자동으로 다시 연결해요.');}};
}
function burst(kind){
  const box=el('effects');box.replaceChildren();
  for(let i=0;i<24;i++){
    const n=document.createElement('span'),ang=(Math.PI*2*i)/24,dist=85+Math.random()*210;
    n.className='particle';n.textContent=(kind==='tear'?['💧','🫧']:kind==='mail'?['✉️','✨']:['🎉','✨','🌟','🎊'])[i%(kind==='win'?4:2)];
    n.style.setProperty('--x',Math.cos(ang)*dist+'px');n.style.setProperty('--y',Math.sin(ang)*dist+(kind==='tear'?95:0)+'px');n.style.setProperty('--r',Math.round(Math.random()*120-60)+'deg');box.append(n);
  }setTimeout(()=>{for(const n of [...box.children])if(n.getAnimations().every(a=>a.playState==='finished'))n.remove();},1550);
}
function modal(title,content,buttons=''){
  document.querySelector('dialog')?.remove();const d=document.createElement('dialog');
  d.innerHTML='<h2>'+title+'</h2>'+content+'<div class="actions">'+buttons+btn('닫기','dismiss',true)+'</div>';
  document.body.append(d);d.addEventListener('close',()=>d.remove());d.showModal();
}
function awards(){
  const people=s.awards;
  return '<div class="eyebrow">하루의 마지막 편지</div><h2>🏆 소리마을 시상식</h2><div class="awards">'+[['total','🏆 종합 으뜸상'],['science','🔎 소리 탐정상'],['life','🌈 마을 이야기상']].map(([key,label])=>{
    const top=Math.max(0,...people.map(p=>p[key]));
    return '<div class="award"><strong>'+label+'</strong><p>'+(top?people.filter(p=>p[key]===top).map(p=>p.name).join(', ')+' · '+top+'점':'이번 회차 수상자 없음')+'</p></div>';
  }).join('')+'</div><p>오늘 집이나 학교에서 실천할 한 가지를 짝에게 말해 봐요.</p>';
}
function render(){
  const {teacher:t,phase:p,current:q}=s;
  meta.textContent=(t?'교사 화면':s.name+' · '+s.score+'점')+'　방 '+session.room;
  let out='';
  if(p==='lobby'){
    out='<div class="counter"><span class="stamp">📮</span><b>등교 전 · 대기실</b></div><h2>'+(t?'우리 반 우체국이 열렸어요':s.name+' 님, 반가워요!')+'</h2>';
    if(t)out+='<div class="invite"><button class="qr" data-act="zoom" aria-label="학생 입장 QR 크게 보기"><img src="'+qrSource()+'" alt="학생 입장 QR 코드"></button><div><p>카메라로 찍고 <b>학생으로 입장</b>을 눌러요.</p><div class="code">'+session.room+'</div><p class="tiny">직접 입력할 때　'+(/^(localhost|127\.0\.0\.1)$/.test(location.hostname)?'실행 창에 표시된 네트워크 주소':location.origin)+'</p></div></div>';
    else out+='<p class="note">선생님이 첫 편지를 열 때까지 기다려요.</p>';
    out+='<p class="tiny">편지 '+s.total+'통 · 점수는 50점 단위로, 편지마다 달라요!</p><p class="tiny roster">입장 '+s.count+'명'+(t?'　'+s.names.map(esc).join(' · '):'')+'</p>';
    if(t)out+='<div class="actions">'+btn('첫 문제 공개','next',false,!s.count)+btn('방 삭제','close',true)+'</div>';
  }else if(p==='end'){
    out=awards()+'<div class="actions">'+(t?btn('전체 점수 보기','ranking',true)+btn('방과 기록 삭제','close'):btn('내 점수표 · '+s.score+'점','history'))+'</div>';
  }else{
    out='<progress aria-label="진행" value="'+s.round+'" max="'+s.total+'"></progress><div class="counter"><span class="stamp">'+q.icon+'</span><div><div class="eyebrow">'+s.round+' / '+s.total+'　'+q.scene+'</div><h2>'+q.title+'</h2></div></div>';
    if(p==='question'){
      out+='<p>'+q.prompt+'</p><div class="choices">'+q.options.map((v,i)=>'<button class="choice '+(s.choice===i?'selected':'')+'" data-choice="'+i+'" style="--i:'+i+'" '+(t||s.choice!==undefined?'disabled':'')+'><b>'+['①','②','③'][i]+'</b>'+v+(s.choice===i?'　✓':'')+'</button>').join('')+'</div>';
      if(t)out+='<div class="resultrow"><strong>'+s.submitted+' / '+s.online+'명 선택</strong>'+(s.count>s.online?'<span class="tiny">연결 끊김 '+(s.count-s.online)+'명</span>':'')+btn('선택 마감 · 결과 공개','reveal')+'</div>';
      else out+='<div class="resultrow"><span class="tiny">'+(s.choice===undefined?'한 가지를 골라요.':'선택을 보냈어요. 결과 편지를 기다려요.')+'</span>'+btn('내 점수표','history',true)+'</div>';
    }else{
      if(q.pick){
        const story=i=>'<div class="story'+(s.choice===i?' mine':'')+'" style="--i:'+i+'"><b>'+q.options[i]+'<span class="pts">+'+q.optionPoints[i]+'점</span></b><p>'+q.stories[i]+'</p>'+(t?'<span class="tiny">'+s.distribution[i]+'명 선택</span>':'')+'</div>';
        out+='<p class="score">🎨 고른 것마다 이야기가 달라요</p>';
        if(t)out+='<div class="stories">'+q.options.map((_,i)=>story(i)).join('')+'</div>';
        else out+=s.choice===undefined?'<p class="note">이번에는 선택을 쉬었어요.</p>':'<div class="stories">'+story(s.choice)+'</div><p class="tiny">다른 선택을 한 친구에게는 어떤 일이 생겼는지 물어봐요.</p>';
        out+='<p class="why">🔊 '+q.why+'</p>';
      }else{
        out+='<p class="score">🌱 '+q.options[q.answer]+'</p><p class="why">'+q.why+'</p>';
        if(t)out+='<p class="score">이번 정답 점수 +'+q.roundPoints+'점</p><p class="tiny note">선택한 친구　'+s.distribution.map((n,i)=>['①','②','③'][i]+' '+n+'명').join('　')+'</p>';
        else out+='<p class="note">'+(s.points===undefined?'이번에는 선택을 쉬었어요.':(s.points===0?'💧 다시 생각해 봐요':'🎉 과학 +'+s.points+'점')+'　·　내 선택　'+q.options[s.choice])+'</p>';
      }
      out+='<p class="talk">💬 '+q.talk+'</p><div class="actions">'+(t?((s.round<s.total?btn('다음 편지 공개','next'):'')+btn('시상식 열기','end',s.round<s.total)):btn('내 점수표 · '+s.score+'점','history',true))+'</div>';
    }
  }
  if(t)out='<button class="light people" data-act="people">👥 참여 '+s.online+'명 · QR</button>'+out;
  else if(p!=='end')out='<button class="light people" data-act="leave">방 나가기</button>'+out;
  app.innerHTML='<section class="sheet">'+out+'</section>';
  refreshPeople();
  const tag=p+'-'+s.round;
  if(tag!==lastEffect && (p==='end'||(p==='result' && s.points!==undefined)))burst(s.points===0 && p!=='end'?'tear':'win');
  lastEffect=tag;
}
async function run(action,extra={}){
  if(busy)return;busy=true;
  try{
    const data=await api(action,extra);
    if(action==='create'||action==='join')connect(data);
    if(action==='answer')burst('mail');
  }catch(e){notice(e.message);}finally{busy=false;}
}
document.addEventListener('submit',e=>{if(e.target.id==='entry'){e.preventDefault();run('join',{room:el('roomcode').value.trim()});}});
async function resume(id){
  session=id;
  try{await api('state');connect(id);}catch(e){store.drop(id.room);session=null;home(id.room);notice('이어할 자리가 없어요. 코드로 새로 들어와요.');}
}
function refreshPeople(){
  const box=el('people');if(!box||!s?.roster)return;
  const list=[...s.roster].sort((a,b)=>b.online-a.online);
  box.innerHTML='<p class="tiny">접속 '+s.online+'명　·　전체 '+s.count+'명'+(s.phase==='question'?'　·　이번 문제 선택 '+s.submitted+'명':'')+'</p>'+(list.length?'<ul class="people">'+list.map(x=>'<li class="'+(x.online?'on':'off')+'"><span class="dot"></span><b>'+esc(x.name)+'</b><span class="tiny">'+x.score+'점'+(s.phase==='question'&&x.done?' · 선택 ✓':'')+(x.online?'':' · 연결 끊김')+'</span>'+(pendingKick===x.pid?'<button class="mini warn" data-act="kick-sure" data-pid="'+x.pid+'">한 번 더 누르면 내보내요</button>':'<button class="light mini" data-act="kick" data-pid="'+x.pid+'">내보내기</button>')+'</li>').join('')+'</ul>':'<p>아직 들어온 학생이 없어요.</p>');
}
function qrSource(){
  return '/join-qr.svg?room='+session.room+'&amp;secure='+(location.protocol==='https:'?'1':'0');
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.hasAttribute('data-choice'))return run('answer',{round:s.round,choice:Number(b.dataset.choice)});
  const a=b.dataset.act;if(!a)return;
  if(a==='zoom')return modal('우리 반 입장 · '+session.room,'<img class="bigqr" src="'+qrSource()+'" alt="학생 입장 QR 코드">');
  if(a==='dismiss')return b.closest('dialog').close();
  if(a==='resume'){const back=store.last();if(back)resume(back);return;}
  if(a==='people'){modal('👥 참여 학생 · 방 '+session.room,'<div class="invite small"><img class="qr-in" src="'+qrSource()+'" alt="학생 입장 QR 코드"><div><p>새로 오는 친구, 연결이 끊긴 친구 모두 이 QR로 들어와요. 같은 기기면 점수가 이어져요.</p><div class="code">'+session.room+'</div></div></div><div id="people"></div>');return refreshPeople();}
  if(a==='kick'){pendingKick=b.dataset.pid;return refreshPeople();}
  if(a==='kick-sure'){pendingKick=null;return run('kick',{pid:b.dataset.pid});}
  if(a==='leave')return modal('방에서 나갈까요?','<p>지금까지 받은 점수는 시상식에서 빠져요. 같은 코드로 다시 들어오면 새 별명으로 시작해요.</p>',btn('나가기','leave-sure'));
  if(a==='leave-sure'){b.closest('dialog').close();return run('leave');}
  if(a==='history'){
    return modal('나의 점수표 · '+s.score+'점','<p class="tiny">과학 '+s.history.filter(a=>!a.pick).reduce((n,a)=>n+a.points,0)+'점　생활 선택 '+s.history.filter(a=>a.pick).reduce((n,a)=>n+a.points,0)+'점</p>'+(s.history.length?'<ol>'+s.history.map(a=>'<li><b>'+a.title+'　+'+a.points+'점</b><br>'+a.option+'</li>').join('')+'</ol>':'<p>첫 결과가 공개되면 여기에 기록돼요.</p>'));
  }
  if(a==='ranking')return modal('우리 반 점수표','<ol>'+s.awards.map(x=>'<li>'+x.name+'　'+x.total+'점 (과학 '+x.science+' · 생활 선택 '+x.life+')</li>').join('')+'</ol>');
  if(a==='close')return modal('이번 방을 삭제할까요?','<p>이 방의 별명, 선택, 점수가 모두 사라져요.</p><label>확인하려면 “초기화합니다”를 입력해요.<input id="confirm"></label>',btn('최종 삭제','delete',false,true));
  if(a==='delete'){if(el('confirm')?.value==='초기화합니다')run('close');return;}
  if(a==='end'&&s.round<s.total)return modal('지금 시상식을 열까요?','<p>여기까지 얻은 점수로 상을 받아요. 남은 편지는 열 수 없어요.</p>',btn('시상식 시작','finish'));
  if(a==='reveal' && s.submitted<s.online)return modal('아직 선택 중인 친구가 있어요','<p>'+s.submitted+' / '+s.online+'명이 선택했어요. 지금 마감하면 이번 점수는 제출한 친구만 받아요.</p>',btn('지금 결과 공개','publish'));
  if(a==='finish'||a==='publish')b.closest('dialog').close();
  run(a==='finish'?'end':a==='publish'?'reveal':a,{round:s?.round});
});
document.addEventListener('input',e=>{if(e.target.id==='confirm')document.querySelector('[data-act=delete]').disabled=e.target.value!=='초기화합니다';});
const saved=location.hash.slice(1).match(/^(\d{6})\.([a-f0-9]{48})$/);
const invited=new URLSearchParams(location.search).get('room');
if(saved)connect({room:saved[1],key:saved[2]});
else if(invited && store.get(invited))resume(store.get(invited));
else home(invited);
