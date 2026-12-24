const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {randomInt, randomBytes} = require('node:crypto');
const rounds = require('./questions');
const qrcode = require('./vendor/qrcode');
const rooms = new Map();
const token = () => randomBytes(24).toString('hex');
const idleLimit = 2 * 60 * 60 * 1000;
const colors = ['노란','초록','분홍','하늘','보라','하얀','주황','파란','은빛','금빛'];
const animals = ['다람쥐','토끼','여우','고래','물개','수달','판다','나비','참새','펭귄'];
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function fail(message, status=400){throw Object.assign(new Error(message),{status});}
function state(r, key){
  const teacher = key===r.host;
  const me = r.players.get(key);
  const q = rounds[r.index];
  const shown = ['result','end'].includes(r.phase);
  const current = q && {scene:q.scene,icon:q.icon,title:q.title,prompt:q.prompt,options:q.options,pick:!!q.pick,
    ...(shown && {answer:q.answer,why:q.why,talk:q.talk,stories:q.stories,roundPoints:r.roundPoints,optionPoints:r.optionPoints})};
  const players = [...r.players.values()];
  const record = me?.log[r.index];
  const history = me && Object.entries(me.log).filter(([i])=>shown || Number(i)<r.index).map(([i,a])=>({title:rounds[i].title,option:rounds[i].options[a.choice],points:a.points,pick:!!rounds[i].pick,story:rounds[i].stories?.[a.choice]}));
  return {teacher,phase:r.phase,round:r.index+1,total:rounds.length,current,count:players.length,submitted:players.filter(p=>p.log[r.index]).length,
    ...(me && {name:me.name,choice:record?.choice,points:shown?record?.points:undefined,history,score:history.reduce((s,a)=>s+a.points,0)}),
    ...(teacher && {names:players.map(p=>p.name),online:players.filter(p=>isOnline(r,p.key)).length,
      roster:players.map(p=>({pid:p.pid,name:p.name,online:isOnline(r,p.key),done:!!p.log[r.index],score:p.science+p.life})),
      distribution:q?.options.map((_,i)=>players.filter(p=>p.log[r.index]?.choice===i).length)}),
    ...(r.phase==='end' && {awards:players.map(p=>({name:p.name,science:p.science,life:p.life,total:p.science+p.life})).sort((a,b)=>b.total-a.total)})};
}
function isOnline(r,key){for(const k of r.streams.values())if(k===key)return true;return false;}
function dropPlayer(r,key,event){
  for(const [res,k] of r.streams)if(k===key){res.end('event: '+event+'\ndata: {}\n\n');r.streams.delete(res);}
  r.players.delete(key);
}
function broadcast(r, participant){
  for(const [res,key] of r.streams){
    if(!participant || key===participant || key===r.host)res.write('data: '+JSON.stringify(state(r,key))+'\n\n');
  }
}
function closeRoom(code,r){
  for(const res of r.streams.keys())res.end('event: closed\ndata: {}\n\n');
  rooms.delete(code);
}
setInterval(()=>{for(const [code,r] of rooms){
  if(Date.now()-r.active>idleLimit)closeRoom(code,r);
  else for(const res of r.streams.keys())res.write(': ping\n\n');
}},25000).unref();
const assets={'/':['index.html','text/html; charset=utf-8'],'/ui.js':['ui.js','application/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
const server=http.createServer(async(req,res)=>{
  const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try{
    const url=new URL(req.url,'http://localhost');
    if(req.method==='GET' && url.pathname==='/join-qr.svg'){
      const room=url.searchParams.get('room');
      if(!rooms.has(room))fail('종료된 방이에요.',404);
      const join=new URL((url.searchParams.get('secure')==='1'?'https://':'http://')+req.headers.host);
      if(['localhost','127.0.0.1','[::1]'].includes(join.hostname)){
        const lan=Object.values(os.networkInterfaces()).flat().find(n=>n && n.family==='IPv4' && !n.internal);
        if(!lan)fail('네트워크에 연결한 뒤 다시 열어 주세요.');
        join.hostname=lan.address;
      }
      join.searchParams.set('room',room);
      const qr=qrcode(0,'M');qr.addData(join.href);qr.make();
      res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'private, max-age=300'});
      return res.end(qr.createSvgTag(6));
    }
    if(req.method==='GET' && Object.hasOwn(assets,url.pathname)){
      const [file,mime]=assets[url.pathname];
      res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache','Referrer-Policy':'no-referrer'});
      return res.end(fs.readFileSync(path.join(__dirname,'public',file)));
    }
    if(url.pathname!='/api' && url.pathname!='/events')fail('주소를 확인해 주세요.',404);
    if(req.method==='GET' && url.pathname==='/events'){
      const r=rooms.get(url.searchParams.get('room')), key=url.searchParams.get('key');
      if(!r || !(key===r.host || r.players.has(key)))fail('종료된 방이에요.',404);
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
      r.streams.set(res,key);res.write('data: '+JSON.stringify(state(r,key))+'\n\n');
      if(key!==r.host)broadcast(r,key);
      res.on('close',()=>{if(r.streams.delete(res) && key!==r.host && rooms.get(url.searchParams.get('room'))===r)broadcast(r,key);});return;
    }
    if(req.method!=='POST'||url.pathname!=='/api')fail('지원하지 않는 요청이에요.',405);
    if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)fail('접속 주소를 확인하세요.',403);
    let body='';for await(const chunk of req){body+=chunk;if(body.length>2048)fail('요청이 너무 길어요.');}
    const {action,room,key,round,choice,pid}=JSON.parse(body);
    if(action==='create'){
      if(rooms.size>=300)fail('방이 가득 찼어요. 잠시 뒤 다시 시도해요.');
      let code;do{code=String(randomInt(100000,1000000));}while(rooms.has(code));
      const host=token();rooms.set(code,{host,players:new Map(),streams:new Map(),index:-1,phase:'lobby',active:Date.now()});
      return send(200,{room:code,key:host});
    }
    const r=rooms.get(room);if(!r)fail('방이 종료되었거나 코드가 달라요.',404);
    if(action==='join'){
      if(r.phase==='end'||r.players.size>=100)fail('지금은 입장할 수 없어요.');
      const used=new Set([...r.players.values()].map(p=>p.name));
      const names=colors.flatMap(c=>animals.map(a=>c+a)).filter(n=>!used.has(n));
      const id=token();r.players.set(id,{key:id,pid:randomBytes(6).toString('hex'),name:names[randomInt(names.length)],science:0,life:0,log:{}});
      broadcast(r);return send(200,{room,key:id});
    }
    if(key!==r.host && !r.players.has(key))fail('다시 입장해 주세요.',403);
    if(action==='state')return send(200,state(r,key));
    if(action==='leave'){
      if(!r.players.has(key))fail('선생님 화면에서는 방 삭제를 이용해요.');
      dropPlayer(r,key,'left');r.active=Date.now();broadcast(r);return send(200,{});
    }
    if(action==='answer'){
      const p=r.players.get(key), q=rounds[r.index];
      if(!p||r.phase!=='question'||round!==r.index+1||!Number.isInteger(choice)||!q.options[choice])fail('이미 마감된 선택이에요.');
      if(!p.log[r.index]){
        const points=q.pick?r.optionPoints[choice]:choice===q.answer?r.roundPoints:0;
        p.log[r.index]={choice,points};p[q.pick?'life':'science']+=points;
      }
    }else{
      if(key!==r.host)fail('선생님만 진행할 수 있어요.',403);
      if(action==='close'){closeRoom(room,r);return send(200,{});}
      if(action==='kick'){
        const p=[...r.players.values()].find(p=>p.pid===pid);
        if(!p)fail('이미 나간 학생이에요.');
        dropPlayer(r,p.key,'kicked');r.active=Date.now();broadcast(r);return send(200,{});
      }
      if(round!==r.index+1)fail('화면이 바뀌었어요.');
      if(action==='next' && ['lobby','result'].includes(r.phase) && r.players.size && r.index+1<rounds.length){
        r.index++;
        const q=rounds[r.index];
        // Every score is a multiple of 50. Science: 100–300 for the right answer.
        // Life choices: each option draws a different value from 50–250.
        r.roundPoints=q.pick?null:randomInt(2,7)*50;
        r.optionPoints=q.pick?shuffle([50,100,150,200,250]).slice(0,q.options.length):null;
        r.phase='question';
      }
      else if(action==='reveal' && r.phase==='question')r.phase='result';
      else if(action==='end' && r.phase==='result')r.phase='end';
      else fail('지금은 이 단계를 열 수 없어요.');
    }
    r.active=Date.now();broadcast(r,action==='answer'?key:undefined);send(200,{});
  }catch(e){send(e.status||400,{error:e.status?e.message:'요청을 확인해 주세요.'});}
});
const port=Number(process.env.PORT||8080);
server.listen(port,'0.0.0.0',()=>{
  console.log('교사와 학생이 같은 주소를 여세요.');
  for(const n of Object.values(os.networkInterfaces()).flat())if(n && n.family==='IPv4'&&!n.internal) console.log('http://'+n.address+':'+server.address().port);
  console.log('이 컴퓨터에서 열기: http://localhost:'+server.address().port);
  if(process.argv.includes('--open') && process.platform==='win32'){
    require('node:child_process').spawn('rundll32.exe',['url.dll,FileProtocolHandler','http://localhost:'+server.address().port],{windowsHide:true}).unref();
  }
});
