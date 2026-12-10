/* Pivot traffic simulator engine. Scenes live in scenes/*.js and register themselves on
   window.PIVOT_SCENES; this file draws the lab, routes packets and replays the steps. */
{
const SC=window.PIVOT_SCENES||[];
const $=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg';
const RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);

/* ---- Geometry, in the 1000×450 viewBox ----
   Each host card has vertical lanes between its chips and the cable edges. A path to another
   host leaves a chip from its side, runs along a lane to the cable height, then out through
   the NIC port. Chips on the same host are joined through the gap between them. Either way,
   paths never cut across a chip they don't belong to. */
const CY=262;                          // cable height
const CARD={y:100,h:310,hd:86};        // card top, card height, header height
const CH=40,SY=[228,292,356];          // chip height, chip centre per slot
const HOST={
 A:{x:30,w:250,c0:42,c1:252,lane:{R:266},icon:'i-lap',name:'Kali',lines:['attack host','eth0 203.0.113.10']},
 P:{x:400,w:230,c0:426,c1:604,lane:{L:413,R:617},icon:'i-srv',name:'jump01',lines:['dual-homed pivot','eth0 198.51.100.20','eth1 10.40.10.5']},
 W:{x:750,w:230,c0:778,c1:968,lane:{L:764},icon:'i-pc',name:'ws01',lines:['Windows target','eth0 10.40.10.30']}};
const NIC={Ae:{h:'A',x:280,n:'eth0',s:'R'},Pl:{h:'P',x:400,n:'eth0',s:'L'},Pr:{h:'P',x:630,n:'eth1',s:'R'},We:{h:'W',x:750,n:'eth0',s:'L'}};
const LINKS=[['Ae','Pl'],['Pr','We']],ORD={A:0,P:1,W:2};
const TOP={At:'A',Wt:'W'};             // lane tops: where a "no route" attempt leaves a host
const LANE_OFF={tun:0,loc:-5,new:5,data:0};    // keeps parallel wires in one lane apart
const HUB_OFF={tun:0,loc:-24,new:24,data:0};   // same for links between chips of one host
const ARC=[[HOST.A.lane.R,CARD.y],[515,10],[HOST.W.lane.L,CARD.y]];
const qb=t=>[0,1].map(d=>(1-t)**2*ARC[0][d]+2*t*(1-t)*ARC[1][d]+t*t*ARC[2][d]);
const ARCP={xA:[.06,.14,.22,.3,.38].map(qb),xW:[.94,.86,.78,.7,.62].map(qb)};
const KN={tun:'Tunnel',loc:'Your host',new:'Pivot side'};
const KINDS=['tun','loc','new','data'];

/* ---- Scene state ---- */
function stateAt(sc,n){const s={chips:new Set(),led:new Map(),blk:false,rl:{}};
 for(let k=0;k<=n;k++){const t=sc.steps[k];(t.ca||[]).forEach(c=>s.chips.add(c));(t.la||[]).forEach(l=>s.led.set(l[0],l));
  if('blk' in t)s.blk=!!t.blk;for(const[q,o]of Object.entries(t.rl||{}))s.rl[q]={...s.rl[q],...o}}
 s.tun=[...s.led.values()].some(r=>r[1]==='tun');return s}
const chipOf=(sc,st,q)=>({...sc.chips[q],...(st&&st.rl[q])});
const isChip=(sc,q)=>typeof q==='string'&&!!sc.chips[q];
const hostOf=(sc,q)=>Array.isArray(q)||ARCP[q]?null:NIC[q]?NIC[q].h:TOP[q]||(sc.chips[q]||{}).h||null;

/* ---- Router ---- */
// Insert the NIC ports a hop must cross when it goes from one host to another.
function expand(sc,anchors){const out=[anchors[0]];
 for(let j=1;j<anchors.length;j++){const a=out[out.length-1],b=anchors[j],ha=hostOf(sc,a),hb=hostOf(sc,b);
  if(ha&&hb&&ha!==hb){const x=ORD[ha],y=ORD[hb],ch=[];
   if(x<y)for(let k=x;k<y;k++)ch.push(...LINKS[k]);else for(let k=x-1;k>=y;k--)ch.push(LINKS[k][1],LINKS[k][0]);
   ch.forEach(n=>{if(n!==a&&n!==b)out.push(n)})}
  out.push(b)}
 return out}
// Turn anchors into polyline points. Inside a chip the path runs through the chip's hub point;
// wires and trails are drawn under the chips, so only the parts between chips show. The ends are
// trimmed to the chip edges, so packets leave from and dock at the edge of a process.
// Two chips on one host are joined by a short vertical link through the gap between them.
// marks lists the chips a path passes through, with their distance along it, for the arrival flash.
function route(sc,nodes,k){
 const off=LANE_OFF[k]||0,pts=[];
 const add=p=>{const l=pts[pts.length-1];if(!l||Math.abs(l[0]-p[0])>.01||Math.abs(l[1]-p[1])>.01)pts.push(p)};
 const C=q=>sc.chips[q],H=q=>HOST[C(q).h],cy=q=>SY[C(q).s];
 const hub=q=>[(H(q).c0+H(q).c1)/2+(HUB_OFF[k]||0),cy(q)];
 const lx=(q,s)=>H(q).lane[s]+off;
 const outer=q=>C(q).h==='A'?'R':'L';
 const pt=q=>Array.isArray(q)?q:NIC[q]?[NIC[q].x,CY]:null;
 for(let j=0;j+1<nodes.length;j++){const a=nodes[j],b=nodes[j+1];
  if(isChip(sc,a)&&isChip(sc,b)){add(hub(a));add(hub(b))}
  else if(isChip(sc,a)&&NIC[b]){const s=NIC[b].s;add(hub(a));add([lx(a,s),cy(a)]);add([lx(a,s),CY]);add(pt(b))}
  else if(NIC[a]&&isChip(sc,b)){const s=NIC[a].s;add(pt(a));add([lx(b,s),CY]);add([lx(b,s),cy(b)]);add(hub(b))}
  else if(isChip(sc,a)&&(TOP[b]||ARCP[b])){const s=outer(a);add(hub(a));add([lx(a,s),cy(a)]);add([lx(a,s),CARD.y]);if(ARCP[b])ARCP[b].forEach(add)}
  else if(TOP[a]&&ARCP[b])ARCP[b].forEach(add);
  else{if(pt(a))add(pt(a));if(pt(b))add(pt(b))}}
 let out=pts;const first=nodes[0],last=nodes[nodes.length-1];
 if(isChip(sc,first))out=trim(out,rectOf(sc,first));
 if(isChip(sc,last))out=trim(out.slice().reverse(),rectOf(sc,last)).reverse();
 const cum=[0];for(let j=1;j<out.length;j++)cum.push(cum[j-1]+Math.hypot(out[j][0]-out[j-1][0],out[j][1]-out[j-1][1]));
 const marks=nodes.slice(1,-1).filter(q=>isChip(sc,q)).map(q=>{const h=hub(q),j=out.findIndex(p=>Math.abs(p[0]-h[0])<.01&&Math.abs(p[1]-h[1])<.01);return{q,d:j<0?Infinity:cum[j]}});
 return{pts:out,marks}}
const rectOf=(sc,q)=>{const c=sc.chips[q],h=HOST[c.h];return[h.c0,SY[c.s]-CH/2,h.c1,SY[c.s]+CH/2]};
const inRect=(p,r)=>p[0]>=r[0]-.01&&p[0]<=r[2]+.01&&p[1]>=r[1]-.01&&p[1]<=r[3]+.01;
// Drop the leading points that sit inside rect r and start the path where it crosses r's edge.
function trim(pts,r){let j=0;while(j+1<pts.length&&inRect(pts[j+1],r))j++;if(j+1>=pts.length)return pts;
 const a=pts[j],b=pts[j+1],dx=b[0]-a[0],dy=b[1]-a[1];let t=1;
 if(dx>0)t=Math.min(t,(r[2]-a[0])/dx);if(dx<0)t=Math.min(t,(r[0]-a[0])/dx);if(dy>0)t=Math.min(t,(r[3]-a[1])/dy);if(dy<0)t=Math.min(t,(r[1]-a[1])/dy);
 return[[a[0]+dx*t,a[1]+dy*t],...pts.slice(j+1)]}
const lens=pts=>{const seg=[];let L=0;for(let j=1;j<pts.length;j++){const d=Math.hypot(pts[j][0]-pts[j-1][0],pts[j][1]-pts[j-1][1]);seg.push(d);L+=d}return{seg,L}};

/* ---- Checks: run once on load; any problem shows up as a console error ---- */
function validate(){
 const err=m=>console.error('[scene check] '+m),seen=new Set();
 for(const sc of SC){
  if(seen.has(sc.id))err(`duplicate scene id "${sc.id}"`);seen.add(sc.id);
  for(const f of['id','g','tab','title','key','tl','app','chips','steps','cmp'])if(!(f in sc))err(`${sc.id}: missing field "${f}"`);
  for(const[q,c]of Object.entries(sc.chips||{})){if(!HOST[c.h])err(`${sc.id}: chip ${q} has unknown host "${c.h}"`);if(!(c.s>=0&&c.s<SY.length))err(`${sc.id}: chip ${q} has bad slot ${c.s}`);if(!c.t)err(`${sc.id}: chip ${q} has no process name`)}
  (sc.steps||[]).forEach((t,n)=>{
   const st=stateAt(sc,n),at=`${sc.id} step ${n+1}`;
   const chk=(q,what)=>{if(Array.isArray(q)||NIC[q]||TOP[q]||ARCP[q])return;
    if(!sc.chips[q])err(`${at}: ${what} names unknown chip "${q}"`);else if(!st.chips.has(q))err(`${at}: ${what} uses chip "${q}" before it is added`)};
   (t.f||[]).forEach((f,j)=>{f.p.forEach(q=>chk(q,`flight ${j+1}`));if(!KINDS.includes(f.k))err(`${at}: flight ${j+1} has unknown kind "${f.k}"`);if(f.p.length<2)err(`${at}: flight ${j+1} needs two anchors`)});
   (t.hl||[]).forEach(q=>chk(q,'hl'));Object.keys(t.rl||{}).forEach(q=>chk(q,'rl'));
   for(const r of st.led.values()){if(!KN[r[1]])err(`${at}: connection ${r[0]} has unknown kind "${r[1]}"`);
    if(!Array.isArray(r[5])||r[5].length!==2)err(`${at}: connection ${r[0]} needs [fromChip, toChip]`);else r[5].forEach(q=>chk(q,`connection ${r[0]}`))}
   const used={};for(const q of st.chips){const c=sc.chips[q];if(!c)continue;const key=c.h+c.s;if(used[key])err(`${at}: chips ${used[key]} and ${q} share slot ${key}`);used[key]=q}
   // A link between two chips of one host runs straight through the gap, so no chip may sit between them.
   const paths=[...(t.f||[]).map(f=>f.p),...[...st.led.values()].map(r=>r[5]).filter(Array.isArray)];
   for(const p of paths)if(p.every(q=>!isChip(sc,q)||st.chips.has(q)))expand(sc,p).forEach((a,j,ns)=>{const b=ns[j+1];
    if(!isChip(sc,a)||!isChip(sc,b))return;const ca=sc.chips[a],cb=sc.chips[b];
    for(let s=Math.min(ca.s,cb.s)+1;s<Math.max(ca.s,cb.s);s++)if(used[ca.h+s])err(`${at}: the link ${a} → ${b} would cross chip ${used[ca.h+s]}`)})});
 }}

/* ---- Static lab: host cards, cables, ports ---- */
function drawLab(){
 let h='',l='';
 for(const[k,H]of Object.entries(HOST)){const{x,w}=H,y=CARD.y;
  h+=`<g class="dev" id="dev${k}"><rect x="${x}" y="${y}" width="${w}" height="${CARD.h}" rx="12"/><path class="hd" d="M${x} ${y+12}a12 12 0 0 1 12-12h${w-24}a12 12 0 0 1 12 12v${CARD.hd-12}H${x}z"/>`+
   `<use href="#${H.icon}" x="${H.c0}" y="${y+12}" width="62" height="46"/><text class="hn" x="${H.c0+72}" y="${y+32}">${H.name}</text>`+
   H.lines.map((t,j)=>`<text class="ip" x="${H.c0+72}" y="${y+50+j*14}">${t}</text>`).join('')+'</g>'}
 for(const[a,b]of LINKS){const xa=NIC[a].x,xb=NIC[b].x;
  h+=`<line class="cable" x1="${xa}" y1="${CY}" x2="${xb}" y2="${CY}"/>`;
  l+=`<path class="led" d="M${xa+12} ${CY-6}l8 6-8 6z"/><path class="led" d="M${xb-12} ${CY-6}l-8 6 8 6z"/>`+
   `<text class="ip" x="${xa+8}" y="${CY+22}">${NIC[a].n}</text><text class="ip" x="${xb-8}" y="${CY+22}" text-anchor="end">${NIC[b].n}</text>`}
 for(const n of Object.values(NIC))l+=`<rect class="port" x="${n.x-7}" y="${CY-7}" width="14" height="14" rx="3"/>`;
 $('hosts').innerHTML=h;$('links').innerHTML=l;
 $('blk').innerHTML=`<path d="M${ARC[0]} Q${ARC[1]} ${ARC[2]}"/><text x="515" y="30" text-anchor="middle">no route</text>`;
}

/* ---- Per-step drawing: chips and connection wires ---- */
function drawChips(sc,st,step){
 const hl=step.hl||[];
 $('chips').innerHTML=Object.keys(sc.chips).filter(q=>st.chips.has(q)).map(q=>{
  const c=chipOf(sc,st,q),H=HOST[c.h],x=H.c0,w=H.c1-H.c0,cy=SY[c.s],tx=x+21;
  let s=`<g class="chip${c.l?' lis':''}${hl.includes(q)?' hl':''}" data-c="${q}"><rect x="${x}" y="${cy-CH/2}" width="${w}" height="${CH}" rx="8"/><circle class="pd" cx="${x+11}" cy="${cy}" r="3.5"/>`;
  if(c.sk){s+=`<text class="cn" x="${tx}" y="${cy-4}">${esc(c.t)}</text>`;
   s+=c.l?`<text class="tag" x="${tx}" y="${cy+12}">LISTEN</text><text class="ct" x="${tx+41}" y="${cy+12}">${esc(c.sk)}</text>`:`<text class="ct" x="${tx}" y="${cy+12}">${esc(c.sk)}</text>`}
  else s+=`<text class="cn" x="${tx}" y="${cy+4}">${esc(c.t)}</text>`;
  if(c.n)s+=`<text class="cnote" x="${x+4}" y="${cy+CH/2+15}">${esc(c.n)}</text>`;
  return s+'</g>'}).join('');
}
function drawWires(sc,st){
 let h='';
 [...st.led.values()].forEach((r,j)=>{const[id,k,a,b,note,ends]=r;if(!Array.isArray(ends))return;
  const{pts}=route(sc,expand(sc,ends),k),P=pts.map(p=>p.join(',')).join(' ');
  let best=0,bi=1;for(let i=1;i<pts.length;i++){const d=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);if(d>best){best=d;bi=i}}
  const m=[(pts[bi-1][0]+pts[bi][0])/2,(pts[bi-1][1]+pts[bi][1])/2];
  h+=`<g class="k-${k}" data-w="${esc(id)}"><title>#${j+1} ${esc(note)}: ${esc(a)} → ${esc(b)}</title>`;
  if(k==='tun'){const cab=pts.filter(p=>p[1]===CY&&Object.values(NIC).some(n=>n.x===p[0])),xs=cab.map(p=>p[0]);
   if(xs.length>1){const x1=Math.min(...xs),x2=Math.max(...xs);h+=`<line class="tp" x1="${x1+4}" y1="${CY}" x2="${x2-4}" y2="${CY}" filter="url(#glow)"/><text class="tunl" x="${(x1+x2)/2}" y="${CY-16}" text-anchor="middle">${esc(sc.tl)}</text>`}
   h+=`<polyline class="tf" points="${P}"/>`}
  else h+=`<polyline class="wire" points="${P}"/>`;
  h+=`<g class="wn"><circle cx="${m[0]}" cy="${m[1]}" r="7.5"/><text x="${m[0]}" y="${m[1]+3.3}" text-anchor="middle">${j+1}</text></g></g>`});
 $('wires').innerHTML=h;
}

/* ---- Event-list labels ---- */
function dev(sc,st,q){if(Array.isArray(q)||ARCP[q])return'—';if(NIC[q])return HOST[NIC[q].h].name+' · '+NIC[q].n;if(TOP[q])return HOST[TOP[q]].name;
 const c=chipOf(sc,st,q);return HOST[c.h].name+' · '+c.t}
function ty(f,sc){if(f.y)return f.y;const t=f.t;if(/ICMP|echo/.test(t))return'ICMP';if(/SOCKS|granted/.test(t))return'SOCKS';if(/^bind|lookup|new client|→ socks_proxy/.test(t))return'Local';
 if(f.k==='tun')return sc.tl.startsWith('SSH')?'SSH':'TLV';if(f.k==='data')return sc.app;return'TCP'}

/* ---- Animation ---- */
let si=0,i=0,raf=0,auto=false,timer=0;
function flash(q,k){const g=$('chips').querySelector(`[data-c="${q}"]`);if(!g||RM)return;
 g.setAttribute('class',g.getAttribute('class').replace(/\s*(k-\w+|rx)/g,'')+' k-'+k);void g.getBoundingClientRect();g.classList.add('rx')}
function play(fl){
 cancelAnimationFrame(raf);clearTimeout(timer);const g=$('pk'),trl=$('trails');g.textContent='';trl.textContent='';const sc=SC[si],st=stateAt(sc,i);
 const ev=$('ev'),EH=heads('evt');ev.innerHTML='<tr><td colspan="5" class="empty">No events in this step</td></tr>';let evn=0;
 let t=0,ps=0;const SP=230,GAP=220,n=(fl||[]).length;
 const it=(fl||[]).map((f,idx)=>{
  const nodes=expand(sc,f.p),{pts,marks}=route(sc,nodes,f.k),{seg,L}=lens(pts);
  const dur=Math.max(750,L/SP*1000),start=f.par?ps:t;ps=start;t=Math.max(t,start+dur+GAP);
  const tr=document.createElementNS(NS,'polyline');tr.setAttribute('points',pts.join(' '));tr.setAttribute('class','tr k-'+f.k);
  tr.style.strokeDasharray=L;tr.style.strokeDashoffset=L;tr.style.opacity=0;trl.appendChild(tr);
  const up=f.par||(RM&&idx%2),pk=document.createElementNS(NS,'g');pk.setAttribute('class','pk k-'+f.k);
  pk.innerHTML=`<rect class="pill" y="${up?-33:14}" height="19" rx="9.5"/><text y="${up?-19.5:27.5}" text-anchor="middle"></text><rect class="env" x="-14" y="-10" width="28" height="20" rx="3"/><path class="flap" d="M-12 -8L0 2L12 -8"/>`;
  const tx=pk.querySelector('text');tx.textContent=f.t;pk.style.opacity=0;g.appendChild(pk);
  const w=(tx.getComputedTextLength()||f.t.length*6.4)+18,pill=pk.querySelector('.pill');pill.setAttribute('x',-w/2);pill.setAttribute('width',w);
  const rmP=n===1?.5:.25+.5*idx/n;
  return{pts,seg,L,dur,st:start,f,tr,pk,marks,ev:false,ar:false,rmP,
   from:dev(sc,st,nodes[0]),to:f.x?'dropped':dev(sc,st,nodes[nodes.length-1]),ty:ty(f,sc)}});
 const total=t,t0=performance.now();
 const at=(o,p)=>{let d=p*o.L;for(let j=0;j<o.seg.length;j++){if(d<=o.seg[j]||j===o.seg.length-1){const r=o.seg[j]?Math.min(1,d/o.seg[j]):1,a=o.pts[j],b=o.pts[j+1];return[a[0]+(b[0]-a[0])*r,a[1]+(b[1]-a[1])*r]}d-=o.seg[j]}return o.pts[0]};
 const ease=p=>p<.5?2*p*p:1-((-2*p+2)**2)/2;
 const addEv=o=>{if(!evn)ev.innerHTML='';evn++;const r=document.createElement('tr');
  r.innerHTML=`<td data-l="${EH[0]}"><span class="sq k-${o.f.k}"></span></td><td class="num" data-l="${EH[1]}">${(o.st/1000).toFixed(3)}</td><td data-l="${EH[2]}"></td><td data-l="${EH[3]}"></td><td data-l="${EH[4]}"><span class="ty k-${o.f.k}"></span></td>`;
  r.cells[2].textContent=o.from;r.cells[3].textContent=o.to;r.querySelector('.ty').textContent=o.ty;ev.appendChild(r)};
 const arrive=o=>{const[ex,ey]=o.pts[o.pts.length-1];
  if(o.f.x){const c=document.createElementNS(NS,'path');c.setAttribute('class','xx');c.setAttribute('d',`M${ex-9},${ey-9}l18,18m0,-18l-18,18`);g.appendChild(c);
   if(o.f.xt){const tx=document.createElementNS(NS,'text');tx.setAttribute('class','xt');tx.setAttribute('x',ex);tx.setAttribute('y',ey+28);tx.setAttribute('text-anchor','middle');tx.textContent=o.f.xt;g.appendChild(tx)}}
  else{const q=o.f.p[o.f.p.length-1];if(isChip(sc,q))flash(q,o.f.k);
   if(!RM){const c=document.createElementNS(NS,'circle');c.setAttribute('class','pulse k-'+o.f.k);c.setAttribute('cx',ex);c.setAttribute('cy',ey);c.setAttribute('r',12);g.appendChild(c)}}};
 const tick=now=>{const e=RM?1e9:now-t0;$('clock').textContent='Sim time '+(Math.min(e,total)/1000).toFixed(3)+' s';
  for(const o of it){const p0=(e-o.st)/o.dur;if(p0<0)continue;if(!o.ev){o.ev=true;addEv(o)}const p=Math.min(1,p0),pe=RM?o.rmP:ease(p);
   const[x,y]=at(o,pe);o.pk.setAttribute('transform',`translate(${x},${y})`);
   const after=e-o.st-o.dur;
   o.tr.style.opacity=RM||after<=0?1:Math.max(0,1-after/900);o.tr.style.strokeDashoffset=o.L*(1-p);
   o.pk.style.opacity=RM?(o.f.x?0:1):(after<=0?1:Math.max(0,1-after/650));
   for(const m of o.marks)if(!m.done&&pe*o.L>=m.d-.5){m.done=1;flash(m.q,o.f.k)}
   if(p===1&&!o.ar){o.ar=true;arrive(o)}}
  if(!RM&&e<total+900)raf=requestAnimationFrame(tick);else done()};
 raf=requestAnimationFrame(tick);
}
function done(){if(!auto)return;timer=setTimeout(()=>{if(i<SC[si].steps.length-1){i++;render()}else{auto=false;sync()}},2600)}
function sync(){$('auto').lastChild.textContent=auto?'Pause':'Play';$('auto').setAttribute('aria-label',auto?'Pause':'Play all steps');$('auto').classList.toggle('on',auto)}

/* ---- Page ---- */
const heads=id=>[...document.querySelectorAll(`#${id} th`)].map(th=>esc(th.textContent));
const nw=s=>esc(s).replace(/(^|\s)(-\S+)/g,'$1<span style="white-space:nowrap">$2</span>');
function render(){
 const sc=SC[si],step=sc.steps[i],st=stateAt(sc,i),n=sc.steps.length;
 $('stitle').innerHTML=nw(sc.title);$('skey').textContent=sc.key;
 drawChips(sc,st,step);drawWires(sc,st);$('blk').style.display=st.blk?'':'none';$('devW').classList.toggle('dim',!!sc.dimW);
 $('sh').textContent=step.h;$('sx').innerHTML=step.x;$('cmd').hidden=!step.cmd;$('cmdt').textContent=step.cmd||'';$('cp').textContent='Copy';
 $('pos').textContent=`Step ${i+1} of ${n}`;$('prev').disabled=i===0;$('next').disabled=i===n-1;
 $('dots').innerHTML=sc.steps.map((_,k)=>`<button class="${k===i?'on':''}" data-k="${k}" aria-label="Step ${k+1}"${k===i?' aria-current="step"':''}>${k+1}</button>`).join('');
 document.querySelectorAll('#tabs button').forEach(b=>b.setAttribute('aria-selected',+b.dataset.s===si));
 const led=[...st.led.values()],LH=heads('ledt');
 $('led').innerHTML=led.length?led.map(([,k,a,b,nt],j)=>`<tr><td data-l="${LH[0]}"><span class="wnum k-${k}">${j+1}</span></td><td data-l="${LH[1]}"><span class="sq k-${k}"></span>${KN[k]}</td><td data-l="${LH[2]}"><code>${esc(a)}</code></td><td data-l="${LH[3]}"><code>${esc(b)}</code></td><td data-l="${LH[4]}">${esc(nt)}</td></tr>`).join(''):'<tr><td colspan="5" class="empty">No connections yet</td></tr>';
 play(step.f);
}
function go(s){si=s;i=0;auto=false;sync();try{history.replaceState(null,'','#'+SC[s].id)}catch(e){}render()}

/* ---- Theme: Auto follows the OS; Light and Dark pin data-theme and are remembered ---- */
const TK='pivot-sim-theme';
function setTheme(t,save){const r=document.documentElement;if(t==='light'||t==='dark')r.dataset.theme=t;else{delete r.dataset.theme;t='auto'}
 document.querySelectorAll('#theme button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.t===t));
 if(save)try{t==='auto'?localStorage.removeItem(TK):localStorage.setItem(TK,t)}catch(e){}}
$('theme').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setTheme(b.dataset.t,true)});
setTheme(document.documentElement.dataset.theme||'auto');

/* ---- Wire up ---- */
validate();drawLab();
let lastG='';
$('tabs').innerHTML=SC.map((s,k)=>{const h=s.g!==lastG?`<span class="grp">${esc(s.g)}</span>`:'';lastG=s.g;return h+`<button role="tab" data-s="${k}">${esc(s.tab)}</button>`}).join('');
const CMH=heads('cmpt');
$('cmpb').innerHTML=SC.map(s=>'<tr>'+(s.cmp||[]).map((c,j)=>`<td data-l="${CMH[j]}">${esc(c)}</td>`).join('')+'</tr>').join('');
$('tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)go(+b.dataset.s)});
$('dots').addEventListener('click',e=>{const b=e.target.closest('button');if(b){i=+b.dataset.k;render()}});
$('prev').onclick=()=>{if(i>0){i--;render()}};$('next').onclick=()=>{if(i<SC[si].steps.length-1){i++;render()}};
$('rep').onclick=()=>play(SC[si].steps[i].f);
$('auto').onclick=()=>{auto=!auto;sync();if(auto){if(i===SC[si].steps.length-1)i=0;render()}else clearTimeout(timer)};
$('cp').onclick=()=>{navigator.clipboard.writeText($('cmdt').textContent).then(()=>{$('cp').textContent='Copied'},()=>{$('cp').textContent='Select & copy'})};
addEventListener('keydown',e=>{if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,textarea'))return;
 if(e.key==='ArrowRight')$('next').click();if(e.key==='ArrowLeft')$('prev').click()});
const fromHash=()=>{const k=SC.findIndex(s=>'#'+s.id===location.hash);return k<0?0:k};
addEventListener('hashchange',()=>{const k=fromHash();if(k!==si)go(k)});
if(SC.length)go(fromHash());else console.error('[scene check] no scenes loaded');
}
