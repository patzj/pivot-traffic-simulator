/* Pivot traffic simulator engine, pixel RPG edition. Scenes live in scenes/*.js and register
   themselves on window.PIVOT_SCENES; this file draws the world map, animates the sprites,
   routes packets, replays the steps and runs the operator's dialog box. */
{
const SC=window.PIVOT_SCENES||[];
const $=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg';
const RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const plain=s=>String(s).replace(/<[^>]+>/g,'').replace(/&\w+;/g,'x');

/* ---- Sprites ----
   Any element with data-spr="<component>/<anim>" shows assets/sprites/<component>/<anim>/NN.webp.
   One ticker advances them all. data-still pins frame 00; data-once plays a one-shot animation
   and holds its last frame. With reduced motion the ticker never starts, so everything rests
   on frame 00. */
const SPR='assets/sprites/',TICK=140;
const NF=a=>/\/face_/.test(a)?1:4;
const src=(a,f)=>`${SPR}${a}/${String(f).padStart(2,'0')}.webp`;
const DEV={A:'kali-laptop',P:'linux-pivot',W:'windows-pc'},PKC={tun:'teal',loc:'blue',new:'red',data:'purple',file:'gold'};
// The centre of each device's art inside its 320 px frame: the middle of the box around its opaque pixels,
// taken over every frame of every animation, so the art stays put when the animation changes. Each frame has
// different empty space around its art, so centring the frame would not centre the art. Measured once,
// because a canvas can't read pixels under file://. Measure again if the sprites change.
const ART={A:[160,190],P:[160,170],W:[159.5,212.5]};
let FR=0;
function paint(el,f){const a=el.dataset.spr,u=src(a,f);if(el._u===u)return;el._u=u;
 if(el.tagName==='IMG')el.src=u;else el.setAttribute('href',u)}
function frameOf(el){if(RM||el.hasAttribute('data-still'))return 0;const n=NF(el.dataset.spr);
 return el.dataset.once!=null?Math.min(n-1,FR-(+el.dataset.once)):FR%n}
function setSpr(el,a,once){if(!el||(el.dataset.spr===a&&!once))return;el.dataset.spr=a;
 if(once)el.dataset.once=FR;else delete el.dataset.once;paint(el,frameOf(el))}
function tick(){FR++;document.querySelectorAll('[data-spr]').forEach(el=>paint(el,frameOf(el)))}
const cache=[];
function preload(){
 const anims=[...Object.values(DEV).flatMap(d=>['idle','transmit','receive','disconnected'].map(s=>`${d}/${s}`)),
  ...['face_right','type','connect_cable'].map(s=>`main-character/${s}`),...Object.values(PKC).map(c=>`packets/${c}`)];
 for(const a of anims)for(let f=0;f<(RM?1:NF(a));f++){const im=new Image();im.src=src(a,f);cache.push(im)}}

/* ---- Geometry, in the 1000×480 viewBox ----
   Each host card has vertical lanes between its chips and the cable edges. A path to another
   host leaves a chip from its side, runs along a lane to the cable height, then out through
   the NIC port. Chips on the same host are joined through the gap between them. Either way,
   paths never cut across a chip they don't belong to. */
const CY=264;                          // cable height, in the gap between slots 0 and 1
const CARD={y:88,h:352,hd:92};         // card top, card height, header height
const CH=40,SY=[222,306,390];          // chip height, chip centre per slot (44 units between chips)
// Every card insets its chips by PAD on both sides, so the processes sit centred in their host. An
// inset that faces a cable carries a lane down its middle, and every wire in it runs down that middle; 26
// keeps even the 8-unit tunnel band clear of both the chips' docking squares and the card's outline. The three cards are
// one width, 250, which leaves chips 198 wide: kali's "msfconsole · socks_proxy" needs 196 of that.
// The 100-unit gaps keep the widest tunnel label, "Meterpreter" (84), 8 clear of both cards.
const PAD=26,CW=250,GAPW=100;
const card=(x,w,sides,o)=>({x,w,c0:x+PAD,c1:x+w-PAD,lane:Object.fromEntries(sides.map(s=>[s,s==='L'?x+PAD/2:x+w-PAD/2])),...o});
const HOST={
// Every card reads the same way: the hostname, as in its shell prompt, then "role · OS family", then its NICs.
 A:card(25,CW,['R'],{name:'kali',lines:['attacker · Linux','eth0 203.0.113.10']}),
 P:card(25+CW+GAPW,CW,['L','R'],{name:'jump01',lines:['pivot · Linux','eth0 198.51.100.20','eth1 10.40.10.5']}),
 W:card(25+2*(CW+GAPW),CW,['L'],{name:'ws01',lines:['target · Windows','eth0 10.40.10.30']})};
const right=k=>HOST[k].x+HOST[k].w;
const NIC={Ae:{h:'A',x:right('A'),n:'eth0',s:'R'},Pl:{h:'P',x:HOST.P.x,n:'eth0',s:'L'},Pr:{h:'P',x:right('P'),n:'eth1',s:'R'},We:{h:'W',x:HOST.W.x,n:'eth0',s:'L'}};
// The two zones frame the cards with equal margins; they meet under the middle of the dual-homed pivot.
// The map is centred in the viewBox: 24 units from the zone dashes' outer edge to the top and to the bottom.
// Every height here is even, so the cable and the chip centres sit on the packets' 2-unit grid.
// Cards and zone tags sit 10 units inside the dashes on every side: 2 (half a card outline) + 10 + 2 (half a dash) = 14.
const ZONE={l:HOST.A.x-14,r:right('W')+14,mid:HOST.P.x+HOST.P.w/2,y:26,h:CARD.y+CARD.h+14-26};
const LINKS=[['Ae','Pl'],['Pr','We']],ORD={A:0,P:1,W:2};
// Every connection runs down the middle of its lanes and through the centre of the ports, so no two may
// share a stretch of line: validate() reports it, and the scene must order its steps to keep them apart.
// With no route, the sender's own kernel refuses the packet before it reaches any port (connect() fails
// with "Network is unreachable"). Ak and Wk mark that point: the attempt takes the way a connection
// would, out of its process and along the lane toward the port, and drops at a small X short of the port.
// KSTOP puts the X's centre 18 units from the cable: half the port (6), half its outline (2), a gap of 4
// and half the X (6).
const KERN={Ak:'A',Wk:'W'},KSIDE={A:'R',W:'L'},KSTOP=18;
const KN={tun:'Tunnel',loc:'On kali',new:'Pivot side',file:'File copy'};
const KINDS=['tun','loc','new','data','file'];

/* ---- Scene state ---- */
// A step first removes the processes that exited (cr) and the connections that closed (lr), then adds its own.
function stateAt(sc,n){const s={chips:new Set(),led:new Map(),rl:{}};
 for(let k=0;k<=n;k++){const t=sc.steps[k];(t.cr||[]).forEach(c=>s.chips.delete(c));(t.lr||[]).forEach(id=>s.led.delete(id));
  (t.ca||[]).forEach(c=>s.chips.add(c));(t.la||[]).forEach(l=>s.led.set(l[0],l));
  for(const[q,o]of Object.entries(t.rl||{}))s.rl[q]={...s.rl[q],...o}}
 s.tun=[...s.led.values()].some(r=>r[1]==='tun');return s}
const chipOf=(sc,st,q)=>({...sc.chips[q],...(st&&st.rl[q])});
const isChip=(sc,q)=>typeof q==='string'&&!!sc.chips[q];
const hostOf=(sc,q)=>Array.isArray(q)?null:NIC[q]?NIC[q].h:KERN[q]||(sc.chips[q]||{}).h||null;
const hostAt=(x,y)=>y<CARD.y?null:Object.keys(HOST).find(k=>x>=HOST[k].x&&x<=HOST[k].x+HOST[k].w)||null;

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
 const pts=[];
 const add=p=>{const l=pts[pts.length-1];if(!l||Math.abs(l[0]-p[0])>.01||Math.abs(l[1]-p[1])>.01)pts.push(p)};
 const C=q=>sc.chips[q],H=q=>HOST[C(q).h],cy=q=>SY[C(q).s];
 // A link between two chips of one host runs down the middle of both, so it is centred on the processes it joins.
 const hub=q=>[(H(q).c0+H(q).c1)/2,cy(q)];
 const lx=(q,s)=>H(q).lane[s];
 const pt=q=>Array.isArray(q)?q:NIC[q]?[NIC[q].x,CY]:null;
 for(let j=0;j+1<nodes.length;j++){const a=nodes[j],b=nodes[j+1];
  if(isChip(sc,a)&&isChip(sc,b)){add(hub(a));add(hub(b))}
  else if(isChip(sc,a)&&NIC[b]){const s=NIC[b].s;add(hub(a));add([lx(a,s),cy(a)]);add([lx(a,s),CY]);add(pt(b))}
  else if(isChip(sc,a)&&KERN[b]){const x=H(a).lane[KSIDE[C(a).h]];add(hub(a));add([x,cy(a)]);add([x,cy(a)<CY?CY-KSTOP:CY+KSTOP])}
  else if(NIC[a]&&isChip(sc,b)){const s=NIC[a].s;add(pt(a));add([lx(b,s),CY]);add([lx(b,s),cy(b)]);add(hub(b))}
  else{if(pt(a))add(pt(a));if(pt(b))add(pt(b))}}
 let out=pts;const first=nodes[0],last=nodes[nodes.length-1];
 if(isChip(sc,first))out=trim(out,rectOf(sc,first));
 if(isChip(sc,last))out=trim(out.slice().reverse(),rectOf(sc,last)).reverse();
 const cum=[0];for(let j=1;j<out.length;j++)cum.push(cum[j-1]+Math.hypot(out[j][0]-out[j-1][0],out[j][1]-out[j-1][1]));
 const marks=nodes.slice(1,-1).filter(q=>isChip(sc,q)).map(q=>{const h=hub(q),j=out.findIndex(p=>Math.abs(p[0]-h[0])<.01&&Math.abs(p[1]-h[1])<.01);return{q,d:j<0?Infinity:cum[j]}});
 return{pts:out,marks}}
// A data flight rides the connections it crosses: each hop takes the offsets of the Links row that
// joins its two chips, and a hop with no row (two roles of one process) runs down the middle. The
// pieces meet under the chip they pass through, which flashes when the packet docks there.
function routeFlight(sc,st,f){const nodes=expand(sc,f.p);if(f.k!=='data')return{nodes,...route(sc,nodes,f.k)};
 const kindOf=(a,b)=>{for(const r of st.led.values()){const e=r[5];if(Array.isArray(e)&&(e[0]===a&&e[1]===b||e[0]===b&&e[1]===a))return r[1]}return'data'};
 const pts=[],marks=[];
 for(let j=1;j<f.p.length;j++){const a=f.p[j-1],b=f.p[j],r=route(sc,expand(sc,[a,b]),kindOf(a,b));
  if(pts.length&&isChip(sc,a))marks.push({q:a,d:lens(pts).L});
  for(const q of r.pts){const l=pts[pts.length-1];if(!l||Math.abs(l[0]-q[0])>.01||Math.abs(l[1]-q[1])>.01)pts.push(q)}}
 return{nodes,pts,marks}}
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
  if(plain(sc.key||'').length>140)err(`${sc.id}: key is over 140 characters; keep it to one short line`);
  // The quest log's font is monospaced, so a label's width is its length. 15 characters leave 22 px before the tick in the sidebar.
  if((sc.tab||'').length>15)err(`${sc.id}: tab "${sc.tab}" is over 15 characters; it would crowd its tick in the quest log`);
  for(const[q,c]of Object.entries(sc.chips||{})){if(!HOST[c.h])err(`${sc.id}: chip ${q} has unknown host "${c.h}"`);if(!(c.s>=0&&c.s<SY.length))err(`${sc.id}: chip ${q} has bad slot ${c.s}`);if(!c.t)err(`${sc.id}: chip ${q} has no process name`)}
  (sc.steps||[]).forEach((t,n)=>{
   const st=stateAt(sc,n),at=`${sc.id} step ${n+1}`;
   if(plain(t.x||'').length>240)err(`${at}: explanation is over 240 characters; it must fit the dialog box`);
   if(t.cmd)t.cmd.split('\n').forEach((l,j)=>{if(!PROMPTS.some(p=>l.startsWith(p+' ')))err(`${at}: command line ${j+1} must start with a prompt: ${PROMPTS.join(', ')}`)});
   // A step's commands all run on one host; msfconsole's prompts are typed on kali.
   if(t.cmd){const hs=new Set(t.cmd.split('\n').map(l=>l.startsWith('jump01$')?'jump01':l.startsWith('PS C:\\>')?'ws01':'kali'));
    if(hs.size>1)err(`${at}: commands run on ${[...hs].join(' and ')}; give each host its own step`)}
   const chk=(q,what)=>{if(Array.isArray(q)||NIC[q]||KERN[q])return;
    if(!sc.chips[q])err(`${at}: ${what} names unknown chip "${q}"`);else if(!st.chips.has(q))err(`${at}: ${what} uses chip "${q}" while it is not on the map`)};
   const pv=n?stateAt(sc,n-1):{chips:new Set(),led:new Map()};
   (t.cr||[]).forEach(q=>{if(!pv.chips.has(q))err(`${at}: cr removes chip "${q}", which is not on the map`)});
   (t.lr||[]).forEach(id=>{if(!pv.led.has(id))err(`${at}: lr removes connection "${id}", which is not in the table`)});
   (t.f||[]).forEach((f,j)=>{f.p.forEach(q=>chk(q,`flight ${j+1}`));if(!KINDS.includes(f.k))err(`${at}: flight ${j+1} has unknown kind "${f.k}"`);if(f.p.length<2)err(`${at}: flight ${j+1} needs two anchors`)});
   (t.hl||[]).forEach(q=>chk(q,'hl'));Object.keys(t.rl||{}).forEach(q=>chk(q,'rl'));
   for(const r of st.led.values()){if(!KN[r[1]])err(`${at}: connection ${r[0]} has unknown kind "${r[1]}"`);
    if(!Array.isArray(r[5])||r[5].length!==2)err(`${at}: connection ${r[0]} needs [fromChip, toChip]`);else r[5].forEach(q=>chk(q,`connection ${r[0]}`))}
   const used={};for(const q of st.chips){const c=sc.chips[q];if(!c)continue;const key=c.h+c.s;if(used[key])err(`${at}: chips ${used[key]} and ${q} share slot ${key}`);used[key]=q}
   // A link between two chips of one host runs straight through the gap, so no chip may sit between them.
   const paths=[...(t.f||[]).map(f=>f.p),...[...st.led.values()].map(r=>r[5]).filter(Array.isArray)];
   for(const p of paths)if(p.every(q=>!isChip(sc,q)||st.chips.has(q)))expand(sc,p).forEach((a,j,ns)=>{const b=ns[j+1];
    if(!isChip(sc,a)||!isChip(sc,b))return;const ca=sc.chips[a],cb=sc.chips[b];
    for(let s=Math.min(ca.s,cb.s)+1;s<Math.max(ca.s,cb.s);s++)if(used[ca.h+s])err(`${at}: the link ${a} → ${b} would cross chip ${used[ca.h+s]}`)});
   // Those links share the middle of their host, so two connections on one host must not span the same gap.
   const span=[...st.led.values()].filter(r=>Array.isArray(r[5])&&r[5].every(q=>sc.chips[q])&&sc.chips[r[5][0]].h===sc.chips[r[5][1]].h)
    .map(r=>{const[a,b]=r[5].map(q=>sc.chips[q]);return{id:r[0],h:a.h,lo:Math.min(a.s,b.s),hi:Math.max(a.s,b.s)}});
   span.forEach((x,j)=>span.slice(j+1).forEach(y=>{if(x.h===y.h&&x.lo<y.hi&&y.lo<x.hi)err(`${at}: connections ${x.id} and ${y.id} would overlap in the middle of host ${x.h}`)}));
   // Every wire runs down the middle of its lanes and through the centre of the ports, so two may not share a stretch.
   const segs=[...st.led.values()].filter(r=>Array.isArray(r[5])&&r[5].every(q=>st.chips.has(q))).map(r=>{const p=route(sc,expand(sc,r[5]),r[1]).pts;
    return{id:r[0],s:p.slice(1).map((b,i)=>[p[i],b])}});
   const along=(u,v)=>{const[[a,b],[c,d]]=[u,v];if(Math.abs(a[0]-b[0])<.01&&Math.abs(c[0]-d[0])<.01&&Math.abs(a[0]-c[0])<.01)return Math.min(Math.max(a[1],b[1]),Math.max(c[1],d[1]))-Math.max(Math.min(a[1],b[1]),Math.min(c[1],d[1]));
    if(Math.abs(a[1]-b[1])<.01&&Math.abs(c[1]-d[1])<.01&&Math.abs(a[1]-c[1])<.01)return Math.min(Math.max(a[0],b[0]),Math.max(c[0],d[0]))-Math.max(Math.min(a[0],b[0]),Math.min(c[0],d[0]));return 0};
   segs.forEach((x,j)=>segs.slice(j+1).forEach(y=>{if(x.s.some(u=>y.s.some(v=>along(u,v)>.5)))err(`${at}: connections ${x.id} and ${y.id} share a stretch of line; order the steps so each has its own path`)}))});
 }}

/* ---- Tags and badges: the box is fitted to the text's ink, once the pixel fonts are in ----
   The space is the same on every side, measured to the ink's edges and, down the box, to the capitals,
   so a descender hangs into the bottom space. Each glyph has its own side bearings, and Press Start 2P's
   capitals stop above the baseline, so a fixed padding can't centre the ink. Outline metrics come from a
   1000 px canvas: at the real size canvas rounds them to whole pixels. */
const CTX=document.createElement('canvas').getContext('2d');
// One glyph drawn on a canvas at its real size and scale, from a pen on a whole device pixel. The browser hints HTML
// text, so a letter's side bearings can be off from the outline by most of a pixel; these pixels match what the page
// paints at scales 1 and 2. l, r: the ink's left and right edges from the pen; top, bot: its top and bottom above the baseline.
const RC=document.createElement('canvas'),RX=RC.getContext('2d',{willReadFrequently:true}),GLYPH=new Map();
function glyphInk(font,fs,ch){const d=devicePixelRatio||1,key=`${font}|${ch}|${d}`;if(GLYPH.has(key))return GLYPH.get(key);
 const o=4*Math.ceil(fs/4)+4;RC.width=Math.ceil(4*o*d);RC.height=Math.ceil(3*o*d);RX.setTransform(d,0,0,d,0,0);RX.font=font;RX.fillText(ch,o,2*o);
 const D=RX.getImageData(0,0,RC.width,RC.height).data,W=RC.width,col=new Float64Array(W),row=new Float64Array(RC.height);
 for(let j=0;j<D.length/4;j++){const a=D[4*j+3]/255;if(a){const x=j%W,y=(j-x)/W;if(a>col[x])col[x]=a;if(a>row[y])row[y]=a}}
 const lo=v=>v.findIndex(a=>a>0),hi=v=>{let i=v.length-1;while(i>0&&!v[i])i--;return i};
 // an edge pixel only partly covered counts for its coverage
 const x0=lo(col),x1=hi(col),y0=lo(row),y1=hi(row);
 const g={l:(x0+1-col[x0])/d-o,r:(x1+col[x1])/d-o,top:2*o-(y0+1-row[y0])/d,bot:2*o-(y1+row[y1])/d};GLYPH.set(key,g);return g}
// A label's ink. l, r: its left and right edges from the text's start; w: the text's advance; top, bot: the capitals'
// top and bottom above the baseline, from the outline. SVG text is drawn with geometricPrecision, unhinted, so its
// outline metrics hold sideways too. HTML text is measured sideways from its first and last letters as painted,
// with the advances taken from layout.
function inkOf(el){const cs=getComputedStyle(el),fs=parseFloat(cs.fontSize),f=fs/1000;let s=el.textContent;
 if(cs.textTransform==='uppercase')s=s.toUpperCase();
 CTX.font=`1000px ${cs.fontFamily}`;CTX.letterSpacing=cs.letterSpacing==='normal'?'0px':parseFloat(cs.letterSpacing)/f+'px';
 const m=CTX.measureText(s),H=CTX.measureText('H'),top=H.actualBoundingBoxAscent*f,bot=-H.actualBoundingBoxDescent*f;
 if(el instanceof SVGElement)return{l:-m.actualBoundingBoxLeft*f,r:m.actualBoundingBoxRight*f,w:m.width*f,top,bot};
 const font=`${cs.fontSize} ${cs.fontFamily}`,a=glyphInk(font,fs,s[0]),z=glyphInk(font,fs,s.at(-1)),n=el.firstChild,rg=document.createRange();
 rg.selectNodeContents(el);let w=rg.getBoundingClientRect().width,last;
 if(w){rg.setStart(n,n.length-1);rg.setEnd(n,n.length);last=rg.getBoundingClientRect().width}
 else{w=m.width*f;CTX.letterSpacing='0px';last=CTX.measureText(s.at(-1)).width*f+(parseFloat(cs.letterSpacing)||0)}   // not shown: unhinted advances
 return{l:a.l,r:w-(last-z.r),w,top,bot}}
// HTML text starts on a whole device pixel, so the space beside it is set in whole device pixels: pl and pr add up to
// about 2p less the two side bearings, and differ by the bearings' difference, rounded. What is left is under half a pixel.
const onDev=v=>{const q=devicePixelRatio||1;return Math.round(v*q)/q};
function sides(k,p){const q=devicePixelRatio||1,lb=k.l*q,rb=(k.w-k.r)*q,d=Math.round(rb-lb),t=2*p*q-lb-rb;let s=Math.round(t);if((s-d)%2)s+=s>t?-1:1;return[(s+d)/2/q,(s-d)/2/q]}
// A button's label: margins cancel the first and last letters' side bearings, so the padding is the space to the ink.
// Beside an icon only the outer side meets the padding: it is set to the device pixel, and the side next to the icon
// takes the rest, so the button keeps a whole width.
function trimSides(sp){const k=inkOf(sp),lb=k.l,rb=k.w-k.r;let l,r;
 if(sp.parentNode.children.length<2)[l,r]=sides(k,0);
 else if(sp.previousElementSibling){r=-onDev(rb);l=Math.round(-lb+r)-r}else{l=-onDev(lb);r=Math.round(-rb+l)-l}
 sp.style.margin=`0 ${r}px 0 ${l}px`}
// A badge inside a table cell starts wherever the columns put it: move it onto the pixel grid, or its text would snap.
function snapX(el){el.style.marginLeft='0';const x=el.getBoundingClientRect().left;el.style.marginLeft=onDev(x)-x+'px'}
// Every fitted HTML label, again: at start, and on resize, which is also when the page is zoomed and the scale changes.
// Name tags get 8 px of space round the ink on a panel's outline, 6 px inline beside the Operator's portrait.
// Only what is rendered can be measured: a hidden element (the quest menu while closed, the Quests button
// beside the sidebar) is skipped, and fitted when it shows: menu() fits the menu, a resize fits the rest.
const shown=el=>el.getClientRects().length>0,fitTags=r=>r.querySelectorAll('.nametag').forEach(el=>{if(shown(el))padInk(el,{p:el.closest('.dialog')?6:8})});
function fitInk(){fitTags(document);
 document.querySelectorAll('button span').forEach(el=>{if(shown(el))trimSides(el)});document.querySelectorAll('#ev .ty').forEach(el=>{if(shown(el)){padInk(el,{p:6});snapX(el)}});
 document.querySelectorAll('#led .wnum').forEach(el=>{if(shown(el)){padInk(el,{w:24,h:24});snapX(el)}})}
function label(b,t){b.firstElementChild.textContent=t;trimSides(b.firstElementChild)}
// An SVG tag: a <g> holding a <rect> and a <text>. o.x and o.y place the box (o.a: start, middle or end of
// it at o.x; its top at o.y). o.p is the space on every side; o.w and o.h fix the box instead and centre
// the ink in it. o.lead keeps a strip at the left for a colour bar.
// The baseline goes on a whole unit: the browser snaps text to the pixel grid, and the box must not
// move with it, or the space above and below the capitals comes out uneven.
function fitTag(g,o){const t=g.querySelector('text'),r=g.querySelector('rect'),k=inkOf(t),iw=k.r-k.l,ih=k.top-k.bot,lead=o.lead||0;
 const w=o.w||Math.round(iw+2*o.p)+lead,h=o.h||Math.round(ih+2*o.p),x=o.a==='middle'?Math.round(o.x-w/2):o.a==='end'?o.x-w:o.x;
 r.setAttribute('x',x);r.setAttribute('y',o.y);r.setAttribute('width',w);r.setAttribute('height',h);
 t.setAttribute('text-anchor','start');t.setAttribute('x',x+lead+(w-lead-iw)/2-k.l);t.setAttribute('y',o.y+Math.round((h+ih)/2+k.bot));
 return{x,w,h}}
// An HTML badge on one line, with a set line-height: padding that leaves o.p on every side of the ink, or
// centres the ink in a box of o.w by o.h. A probe of no height reads where the line puts the baseline;
// the box gets a whole height and the baseline a whole offset in it, as in fitTag.
function padInk(el,o){el.style.padding='0';const k=inkOf(el),lh=parseFloat(getComputedStyle(el).lineHeight),iw=k.r-k.l,ih=k.top-k.bot;
 const q=document.createElement('i');q.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
 el.append(q);const base=q.getBoundingClientRect().top-el.getBoundingClientRect().top-(parseFloat(getComputedStyle(el).borderTopWidth)||0);q.remove();
 // The browser paints text with its baseline rounded to a whole pixel, so the baseline is rounded here.
 const px=o.w?(o.w-iw)/2:o.p,H=o.h||Math.round(ih+2*o.p),bl=Math.round((H+ih)/2+k.bot),pt=bl-base;
 // In a box of fixed width only the left padding moves the text.
 const[pl,pr]=o.w?[onDev((o.w-k.r-k.l)/2),0]:sides(k,px);el.style.padding=`${pt}px ${pr}px ${H-lh-pt}px ${pl}px`}

/* ---- Static world: zones, host cards, cables (the physical links), ports ---- */
// A zone's outline is drawn as 4-unit pixel dashes, not an SVG dash pattern: a pattern runs on around the
// corners, so each side ends wherever it happens to fall. Here every corner is a solid L with 12-unit arms,
// and each side spreads whole dashes evenly between its corners. The two zones' facing sides have the same
// length, so their dashes line up across the boundary.
const DASH=12,DGAP=8;
// Dashes along one side, from outer corner a to outer corner b. cut trims the corner square off the
// first and last dash, for the sides whose corners the other two sides already draw.
function dashes(a,b,cut=0){const L=b-a,n=Math.max(2,Math.round((L+DGAP)/(DASH+DGAP))),step=(L-DASH)/(n-1);
 return Array.from({length:n},(_,j)=>{const s=j===n-1?b-DASH:Math.round(a+j*step);return[j?s:s+cut,j===n-1?b-cut:s+DASH]})}
function zoneOutline(x0,y0,x1,y1,c){let r='';
 for(const y of[y0,y1])for(const[s,e]of dashes(x0-2,x1+2))r+=`<rect x="${s}" y="${y-2}" width="${e-s}" height="4"/>`;
 for(const x of[x0,x1])for(const[s,e]of dashes(y0-2,y1+2,4))r+=`<rect x="${x-2}" y="${s}" width="4" height="${e-s}"/>`;
 return`<g class="zd ${c}">${r}</g>`}
// Every tag on the map (zone names, the tunnel label, packet labels) is 17 px text with TAGP units of
// space on every side, so they share one plate height.
const TAGP=5;
function drawLab(){
 let h='',l='';
 const Z=ZONE;
 $('zones').innerHTML=[[Z.l,Z.mid-3,'z1'],[Z.mid+3,Z.r,'z2']].map(([x0,x1,c])=>
  `<rect class="zone ${c}" x="${x0}" y="${Z.y}" width="${x1-x0}" height="${Z.h}"/>`+zoneOutline(x0,Z.y,x1,Z.y+Z.h,c)).join('')+
  [['start','Reachable from you'],['end','Internal 10.40.8.0/22']].map(([a,t])=>`<g class="zp" data-a="${a}"><rect/><text>${t.toUpperCase()}</text></g>`).join('');
 // Each zone's name sits 10 units inside the dashes, down and across alike, as the cards do.
 $('zones').querySelectorAll('.zp').forEach(g=>{const a=g.dataset.a;fitTag(g,{p:TAGP,x:a==='start'?Z.l+12:Z.r-12,y:Z.y+12,a})});
 for(const[k,H]of Object.entries(HOST)){const{x,w}=H,y=CARD.y,tx=x+94;
  // The art is centred in the icon box: the header's inside (below the card's outline, above its
  // divider), left of the text.
  const IS=86,sc=IS/320,ix=Math.round(x+(2+tx-x)/2-ART[k][0]*sc),iy=Math.round(y+(CARD.hd+1)/2-ART[k][1]*sc);
  // The text block, from the name's capitals to the last line's baseline, is centred in the header too.
  // VT323's capitals are 9/16 em tall; the name is 26 px, the lines 20 and then 16 apart.
  const blk=26*9/16+20+16*(H.lines.length-1),b0=Math.round(y+(CARD.hd+1)/2-blk/2+26*9/16);
  h+=`<g class="dev" id="dev${k}"><rect class="card" x="${x}" y="${y}" width="${w}" height="${CARD.h}"/><rect class="hd" x="${x+2}" y="${y+2}" width="${w-4}" height="${CARD.hd-2}"/><rect class="hdl" x="${x}" y="${y+CARD.hd-1}" width="${w}" height="4"/>`+
   `<image id="spr${k}" data-spr="${DEV[k]}/idle" href="${src(DEV[k]+'/idle',0)}" x="${ix}" y="${iy}" width="${IS}" height="${IS}"/>`+
   `<text class="hn" x="${tx}" y="${b0}">${H.name}</text>`+H.lines.map((t,j)=>`<text class="ip" x="${tx}" y="${b0+20+j*16}">${t}</text>`).join('')+'</g>'}
 // Cables are the physical links, drawn quiet; the connections on top of them carry the colour.
 LINKS.forEach(([a,b],li)=>{const xa=NIC[a].x,xb=NIC[b].x;
  h+=`<rect class="cab" data-link="${li}" x="${xa}" y="${CY-2}" width="${xb-xa}" height="4"/>`;
  l+=`<text class="nic" x="${xa+10}" y="${CY+24}">${NIC[a].n}</text><text class="nic" x="${xb-10}" y="${CY+24}" text-anchor="end">${NIC[b].n}</text>`});
 for(const n of Object.values(NIC))l+=`<rect class="port" x="${n.x-6}" y="${CY-6}" width="12" height="12"/>`;
 $('hosts').innerHTML=h;$('links').innerHTML=l;
}
// Device sprites follow the traffic: receive, transmit, idle, or disconnected when the scene greys the host out.
function devStates(sc,ds){for(const k of Object.keys(HOST))setSpr($('spr'+k),`${DEV[k]}/${sc.dimW&&k==='W'?'disconnected':ds[k]}`)}

/* ---- Per-step drawing: chips and connection wires ---- */
function drawChips(sc,st,step){
 const hl=step.hl||[];
 $('chips').innerHTML=Object.keys(sc.chips).filter(q=>st.chips.has(q)).map(q=>{
  const c=chipOf(sc,st,q),H=HOST[c.h],x=H.c0,w=H.c1-H.c0,cy=SY[c.s],y=cy-CH/2,tx=x+21,on=hl.includes(q);
  let s=`<g class="chip${c.l?' lis':''}${on?' hl':''}" data-c="${q}"><rect class="slot" x="${x}" y="${y}" width="${w}" height="${CH}"/>`;
  // A highlighted chip gets the blinking menu cursor in place of its status pixel.
  s+=on?`<path class="cur" d="M${x+7} ${cy-5}h2v10h-2zM${x+9} ${cy-4}h2v8h-2zM${x+11} ${cy-3}h2v6h-2zM${x+13} ${cy-1}h2v2h-2z"/>`:`<rect class="pd" x="${x+8}" y="${cy-3}" width="6" height="6"/>`;
  if(c.sk){s+=`<text class="cn" x="${tx}" y="${cy-4}">${esc(c.t)}</text>`;
   s+=c.l?`<g class="tag" data-x="${tx}" data-y="${cy+2}"><rect/><text>LISTEN</text></g><text class="ct" y="${cy+13}">${esc(c.sk)}</text>`:`<text class="ct" x="${tx}" y="${cy+13}">${esc(c.sk)}</text>`}
  else s+=`<text class="cn" x="${tx}" y="${cy+5}">${esc(c.t)}</text>`;
  // A note under a chip starts at the chip's outer edge.
  if(c.n)s+=`<text class="cnote" x="${x-2}" y="${cy+CH/2+16}">${esc(c.n)}</text>`;
  return s+'</g>'}).join('');
 // A LISTEN tag is fitted to its text once it is in the page, and the socket follows it.
 $('chips').querySelectorAll('.tag').forEach(g=>{const f=fitTag(g,{p:3,x:+g.dataset.x,y:+g.dataset.y});g.nextElementSibling.setAttribute('x',f.x+f.w+6)});
}
// A wire's number sits in the middle of its longest stretch that keeps the 18-unit square off every
// process and off the numbers already placed; if none does, it takes the longest stretch.
// The wire numbers go on top of all the wires.
function drawWires(sc,st){
 let e='',rows='',nums='';const live=new Set(),taken=[...st.chips].map(q=>rectOf(sc,q));
 const hit=(m,r)=>m[0]+9>r[0]&&m[0]-9<r[2]&&m[1]+9>r[1]&&m[1]-9<r[3];
 [...st.led.values()].forEach((r,j)=>{const[id,k,a,b,note,ends]=r;if(!Array.isArray(ends))return;
  const{pts}=route(sc,expand(sc,ends),k),P=pts.map(p=>p.join(',')).join(' ');
  const segs=pts.slice(1).map((p,i)=>({d:Math.hypot(p[0]-pts[i][0],p[1]-pts[i][1]),m:[Math.round((p[0]+pts[i][0])/2),Math.round((p[1]+pts[i][1])/2)]})).sort((x,y)=>y.d-x.d);
  const m=(segs.find(s=>!taken.some(r=>hit(s.m,r)))||segs[0]).m;taken.push([m[0]-9,m[1]-9,m[0]+9,m[1]+9]);
  let h='';h+=`<g class="k-${k}" data-w="${esc(id)}"><title>#${j+1} ${esc(note)}: ${esc(a)} → ${esc(b)}</title>`;
  if(k==='tun'){const xs=pts.filter(p=>p[1]===CY).map(p=>p[0]);
   // The tunnel is labelled above each cable it rides.
   LINKS.forEach(([na,nb],li)=>{if(!xs.includes(NIC[na].x)||!xs.includes(NIC[nb].x))return;live.add(li);
    h+=`<g class="tunl" data-gap="${NIC[na].x},${NIC[nb].x}"><rect/><text>${esc(sc.tl)}</text></g>`});
   h+=`<polyline class="tb" points="${P}"/><polyline class="tf" points="${P}"/>`}
  else h+=`<polyline class="wire" points="${P}"/>`;
  for(const p of[pts[0],pts[pts.length-1]])e+=`<rect class="k-${k}" x="${Math.round(p[0]-4)}" y="${Math.round(p[1]-4)}" width="8" height="8"/>`;
  nums+=`<g class="wn k-${k}" data-x="${m[0]}" data-y="${Math.round(m[1])-9}"><rect/><text>${j+1}</text></g>`;
  rows+=h+'</g>'});
 $('wires').innerHTML=rows+nums;$('ends').innerHTML=e;
 $('wires').querySelectorAll('.tunl').forEach(g=>{const[a,b]=g.dataset.gap.split(',').map(Number),f=fitTag(g,{p:TAGP,x:(a+b)/2,y:CY-44,a:'middle'});
  // The label must keep 8 units clear of both cards (the left card's shadow takes 8).
  if(f.x<a+8||f.x+f.w>b-8)console.error(`${sc.id}: tunnel label "${sc.tl}" is ${f.w} wide; it must keep 8 clear of the cards in the ${b-a} gap`)});
 // A wire's number sits on a square of 18, even like the wire (4) and its end squares (8), so all three share one centre.
 $('wires').querySelectorAll('.wn').forEach(g=>fitTag(g,{x:+g.dataset.x,y:+g.dataset.y,a:'middle',w:18,h:18}));
 document.querySelectorAll('#hosts .cab').forEach(el=>el.classList.toggle('live',live.has(+el.dataset.link)));
}

/* ---- Event-list labels ---- */
function dev(sc,st,q){if(Array.isArray(q))return'—';if(NIC[q])return HOST[NIC[q].h].name+' · '+NIC[q].n;if(KERN[q])return HOST[KERN[q]].name+' · kernel';
 const c=chipOf(sc,st,q);return HOST[c.h].name+' · '+c.t}
function ty(f,sc){if(f.y)return f.y;const t=f.t;if(/ICMP|echo/.test(t))return'ICMP';if(/SOCKS|granted/.test(t))return'SOCKS';if(/^bind|lookup|new client|→ socks_proxy/.test(t))return'Local';
 if(f.k==='file')return'SCP';if(f.k==='tun')return sc.tl.startsWith('SSH')?'SSH':'TLV';if(f.k==='data')return sc.app;return'TCP'}

/* ---- Animation ---- */
let si=0,i=0,raf=0,auto=false,timer=0;
const sn=v=>Math.round(v/2)*2;         // packets move on a 2-unit grid, for chunkier motion
// A packet's envelope is drawn PKS units square; its art fills the middle 86% of the width and 64% of
// the height, and the label sits 3 units under the art or 9 above it.
const PKS=34;
const TRAIL=.4;                         // a trail fades to this and stays until the step changes; a refused one stays whole
const SHAKE=[-4,4,-4,4],SHK=280;        // a refused packet shakes against the bar, one offset per 70 ms, then bursts and fades
function flash(q,k){const g=$('chips').querySelector(`[data-c="${q}"]`);if(!g||RM)return;
 g.setAttribute('class',g.getAttribute('class').replace(/\s*(k-\w+|rx)/g,'')+' k-'+k);void g.getBoundingClientRect();g.classList.add('rx')}
const idle={A:'idle',P:'idle',W:'idle'};
// A step's packets wait for its text: until then the map, the clock and the event list are reset.
function clear(){cancelAnimationFrame(raf);clearTimeout(timer);$('pk').textContent='';$('trails').textContent='';$('clock').textContent='0.000 s';
 $('ev').innerHTML='<tr><td colspan="5" class="empty">No events yet</td></tr>';devStates(SC[si],idle)}
// On a narrow screen the map scrolls sideways inside its frame, so it follows the moving packet: each frame
// eases the scroll toward the packet that started last. Touching, dragging or scrolling the map yourself
// stops the following until the next step. With reduced motion it jumps to the step's first packet.
let tracking=true;
function follow(x,now){const w=$('figw'),max=w.scrollWidth-w.clientWidth;if(max<=0||!tracking)return;
 const m=$('fig').getScreenCTM(),r=w.getBoundingClientRect(),t=Math.max(0,Math.min(max,w.scrollLeft+m.a*x+m.e-r.left-w.clientWidth/2)),d=t-w.scrollLeft;
 w.scrollLeft=now||Math.abs(d)<=1?t:w.scrollLeft+Math.sign(d)*Math.max(1,Math.round(Math.abs(d)*.12))}
function play(fl){
 clear();tracking=true;const g=$('pk'),trl=$('trails'),sc=SC[si],st=stateAt(sc,i);
 const ev=$('ev'),EH=heads('evt');ev.innerHTML='<tr><td colspan="5" class="empty">No events in this step</td></tr>';let evn=0,last='';
 let t=0,ps=0;const SP=230,GAP=220,n=(fl||[]).length;
 const it=(fl||[]).map((f,idx)=>{
  const{nodes,pts,marks}=routeFlight(sc,st,f),{seg,L}=lens(pts);
  const dur=Math.max(750,L/SP*1000),start=f.par?ps:t;ps=start;t=Math.max(t,start+dur+GAP);
  const tr=document.createElementNS(NS,'polyline');tr.setAttribute('points',pts.join(' '));tr.setAttribute('class','tr k-'+f.k);
  tr.style.strokeDasharray=L;tr.style.strokeDashoffset=L;tr.style.opacity=0;trl.appendChild(tr);
  const up=f.par||(RM&&idx%2),ly=up?-40:14,pk=document.createElementNS(NS,'g'),c=PKC[f.k];pk.setAttribute('class','pk k-'+f.k);
  pk.innerHTML=`<g class="lbl"><rect/><rect class="kb" width="4"/><text></text></g>`+
   `<image data-spr="packets/${c}" href="${src('packets/'+c,0)}" x="${-PKS/2}" y="${-PKS/2}" width="${PKS}" height="${PKS}"/>`;
  const tx=pk.querySelector('text');tx.textContent=f.t;pk.style.opacity=0;g.appendChild(pk);
  // The label's text is centred in the space after its colour bar.
  const lb=fitTag(pk.querySelector('.lbl'),{p:TAGP,x:0,y:ly,a:'middle',lead:4}),kb=pk.querySelector('.kb');
  kb.setAttribute('x',lb.x);kb.setAttribute('y',ly);kb.setAttribute('height',lb.h);
  const rmP=n===1?.5:.25+.5*idx/n;
  return{pts,seg,L,dur,st:start,f,tr,pk,marks,ev:false,ar:false,rmP,cx:0,cy:0,dh:f.x?null:hostOf(sc,nodes[nodes.length-1]),
   from:dev(sc,st,nodes[0]),to:f.x?'dropped':dev(sc,st,nodes[nodes.length-1]),ty:ty(f,sc)}});
 // The clock starts on the first frame drawn while the page is visible, so a background tab doesn't play the step unseen.
 const total=t;let t0=null;
 const at=(o,p)=>{let d=p*o.L;for(let j=0;j<o.seg.length;j++){if(d<=o.seg[j]||j===o.seg.length-1){const r=o.seg[j]?Math.min(1,d/o.seg[j]):1,a=o.pts[j],b=o.pts[j+1];return[a[0]+(b[0]-a[0])*r,a[1]+(b[1]-a[1])*r]}d-=o.seg[j]}return o.pts[0]};
 const ease=p=>p<.5?2*p*p:1-((-2*p+2)**2)/2;
 const addEv=o=>{if(!evn)ev.innerHTML='';evn++;const r=document.createElement('tr');
  r.innerHTML=`<td data-l="${EH[0]}"><span class="sq k-${o.f.k}"></span></td><td class="num" data-l="${EH[1]}">${(o.st/1000).toFixed(3)}</td><td data-l="${EH[2]}"></td><td data-l="${EH[3]}"></td><td data-l="${EH[4]}"><span class="ty k-${o.f.k}"></span></td>`;
  r.cells[2].textContent=o.from;r.cells[3].textContent=o.to;const b=r.querySelector('.ty');b.textContent=o.ty;ev.appendChild(r);padInk(b,{p:6});snapX(b)};
 // Four squares in the packet's colour fly from where it ends; styles.css sends each to a corner.
 const burst=(x,y,k)=>{const b=document.createElementNS(NS,'g');b.setAttribute('class','burst k-'+k);b.setAttribute('transform',`translate(${x},${y})`);
  b.innerHTML='<rect x="-3" y="-3" width="6" height="6"/>'.repeat(4);g.appendChild(b)};
 const arrive=o=>{const[ex,ey]=o.pts[o.pts.length-1].map(Math.round);
  // A dropped packet ends at a small X: four 4-unit corners and a centre, 12 units across.
  if(o.f.x){const x=document.createElementNS(NS,'path');x.setAttribute('class','xx');
   x.setAttribute('d',`M${ex-6} ${ey-6}h4v4h-4zM${ex+2} ${ey-6}h4v4h-4zM${ex-2} ${ey-2}h4v4h-4zM${ex-6} ${ey+2}h4v4h-4zM${ex+2} ${ey+2}h4v4h-4z`);trl.appendChild(x);
   // A drop the kernel refuses has its text under its process, lined up with the chip's edge by the X;
   // anywhere else the text sits under the X.
   if(o.f.xt){const tx=document.createElementNS(NS,'text'),c=KERN[o.f.p[o.f.p.length-1]]&&sc.chips[o.f.p[0]],H=c&&HOST[c.h];
    const[tX,tY,ta]=c?[KSIDE[c.h]==='R'?H.c1:H.c0,SY[c.s]+CH/2+18,KSIDE[c.h]==='R'?'end':'start']:[ex,ey+28,'middle'];
    tx.setAttribute('class','xt');tx.setAttribute('x',tX);tx.setAttribute('y',tY);tx.setAttribute('text-anchor',ta);tx.textContent=o.f.xt;g.appendChild(tx)}}
  else{const q=o.f.p[o.f.p.length-1];if(isChip(sc,q))flash(q,o.f.k);
   if(!RM)burst(ex,ey,o.f.k)}};
 const loop=now=>{if(document.hidden){raf=requestAnimationFrame(loop);return}t0??=now;const e=RM?1e9:now-t0;$('clock').textContent=(Math.min(e,total)/1000).toFixed(3)+' s';
  const ds={...idle};
  for(const o of it){const p0=(e-o.st)/o.dur;if(p0<0)continue;if(!o.ev){o.ev=true;addEv(o)}const p=Math.min(1,p0),pe=RM?o.rmP:ease(p);
   const[x,y]=at(o,pe);o.cx=x;o.cy=y;
   const after=e-o.st-o.dur,shk=o.f.x&&!RM&&after>0&&after<SHK;
   o.pk.setAttribute('transform',`translate(${sn(x)+(shk?SHAKE[Math.floor(after/70)]:0)},${sn(y)})`);
   o.tr.style.opacity=RM||after<=0||o.f.x?1:Math.max(TRAIL,1-after/900);o.tr.style.strokeDashoffset=o.L*(1-(RM?1:pe)); // the line's head stays under the packet
   const hold=o.f.x?SHK:0;o.pk.style.opacity=RM?(o.f.x?0:1):(after<=hold?1:Math.max(0,1-(after-hold)/650));
   for(const m of o.marks)if(!m.done&&pe*o.L>=m.d-.5){m.done=1;flash(m.q,o.f.k)}
   if(p===1&&!o.ar){o.ar=true;arrive(o)}
   // A refused packet bursts at its X once it has shaken.
   if(o.f.x&&!RM&&!o.bx&&after>=SHK){o.bx=true;const[ex,ey]=o.pts[o.pts.length-1].map(Math.round);burst(ex,ey,o.f.k)}
   // The host holding the packet's destination receives; any other host it is inside transmits.
   if(!RM){if(after<=0){const h=hostAt(x,y);if(h)ds[h]=h===o.dh||ds[h]==='receive'?'receive':'transmit'}else if(o.dh&&after<600)ds[o.dh]='receive'}}
  {let o=RM?it[0]:null;if(!RM)for(const q of it){const p0=(e-q.st)/q.dur;if(p0>=0&&p0<1)o=q}if(o)follow(o.cx,RM)}
  const key=Object.values(ds).join();if(key!==last){last=key;devStates(sc,ds)}
  if(!RM&&e<total+900)raf=requestAnimationFrame(loop);else done()};
 raf=requestAnimationFrame(loop);
}
function done(){if(!auto)return;timer=setTimeout(()=>{if(i<SC[si].steps.length-1){i++;render()}else{auto=false;sync()}},2600)}
// Autoplay is a toggle: it latches down and shows a pause icon while it runs; its label never changes.
function sync(){$('auto').setAttribute('aria-pressed',auto);$('auto').classList.toggle('on',auto)}

/* ---- The operator's dialog box ---- */
// The portrait plugs in a cable on the step that brings the tunnel up, types on steps with a
// command, and otherwise faces the text.
function portrait(sc,st,step){const was=i>0&&stateAt(sc,i-1).tun,a=st.tun&&!was?'connect_cable':step.cmd?'type':'face_right';
 setSpr($('por'),'main-character/'+a,a==='connect_cable')}
// Typewriter: #sx holds the full text (transparent while typing, so the box keeps its size and
// screen readers get it whole); #sxt types a copy over it. A click, or the ▼ button, finishes it.
// When the text is done, after() runs: the step's packets play once you have read what they do.
// Typing starts on the first frame drawn while the page is visible.
const CPS=70;let tw=0,typing=null;
function say(html,after){cancelAnimationFrame(tw);const g=$('sx'),t=$('sxt'),d=$('dlg');g.innerHTML=html;t.textContent='';d.classList.remove('ready');
 const fin=()=>{cancelAnimationFrame(tw);typing=null;g.classList.remove('ghost');t.textContent='';d.classList.add('ready');more();if(after)after()};
 if(RM)return fin();
 g.classList.add('ghost');t.innerHTML=html;const nodes=[],w=document.createTreeWalker(t,NodeFilter.SHOW_TEXT);while(w.nextNode())nodes.push([w.currentNode,w.currentNode.data]);
 const total=nodes.reduce((s,[,x])=>s+x.length,0);let t0=null;nodes.forEach(([nd])=>{nd.data=''});
 const step=now=>{if(document.hidden){tw=requestAnimationFrame(step);return}t0??=now;let c=Math.floor((now-t0)*CPS/1000);if(c>=total)return fin();
  for(const[nd,x]of nodes){const k=Math.min(c,x.length);if(nd.data.length!==k)nd.data=x.slice(0,k);c-=k}tw=requestAnimationFrame(step)};
 typing=fin;more();tw=requestAnimationFrame(step)}
// The text block keeps the height of its quest's longest text, so the terminal under it always starts at
// the same place; the terminal is as tall as its command. The dialog keeps the height of the quest's
// largest step, so the controls never move. Each step is laid in and measured (layout only, nothing
// paints), then the current step goes back.
function fitDialog(){const sc=SC[si],cur=sc&&sc.steps[i];if(!cur)return;
 const D=$('dlg'),L=$('lead'),fill=st=>{$('sh').innerHTML=st.h;$('sx').innerHTML=st.x;showCmd(st.cmd)};
 $('pos').textContent=`Step ${i+1} of ${sc.steps.length}`;D.style.minHeight=L.style.minHeight='0';let hl=0;
 const hgt=e=>Math.ceil(e.getBoundingClientRect().height);for(const st of sc.steps){fill(st);hl=Math.max(hl,hgt(L))}
 L.style.minHeight=hl+'px';let hd=0;for(const st of sc.steps){fill(st);hd=Math.max(hd,hgt(D))}
 // An even height: the map is centred in the same row, and an odd leftover would put it half a pixel off the grid.
 fill(cur);D.style.minHeight=hd+hd%2+'px'}
// The control bar is one row when it all fits. When it doesn't, it is two: Previous, Autoplay and Next with
// the clock and Replay step on the right, then the step buttons on their own row. Checked on every quest
// change and resize, since the number of steps sets its width.
function fitSim(){const s=document.querySelector('.sim'),k=[...s.children];s.classList.remove('two');
 const c=e=>{const r=e.getBoundingClientRect();return r.top+r.height/2},c0=c(k[0]);
 if(k.some(e=>Math.abs(c(e)-c0)>4)||new Set([...$('dots').children].map(e=>Math.round(e.getBoundingClientRect().top))).size>1)s.classList.add('two')}
function more(){const b=$('more');b.disabled=!typing&&i===SC[si].steps.length-1;b.setAttribute('aria-label',typing?'Show the whole text':'Next step')}

/* ---- Commands: every line starts with the prompt of the shell it is typed into ---- */
const PROMPTS=['meterpreter >','msf >','kali$','jump01$','PS C:\\>'];
const cmdLines=c=>(c||'').split('\n').map(l=>{const p=PROMPTS.find(p=>l.startsWith(p+' '));return{p:p||'',c:p?l.slice(p.length+1):l}});
// Each token is one unbreakable box, so a long line wraps only at spaces, never inside a flag or an address.
const tokens=t=>t.split(/(\s+)/).map(w=>/^\s*$/.test(w)?w:`<span class="tk">${esc(w)}</span>`).join('');
// The terminal is always there, docked under the text; a step without a command says so.
function showCmd(c){$('cmd').classList.toggle('none',!c);$('cp').disabled=!c;
 $('cmdt').innerHTML=c?cmdLines(c).map(({p,c})=>{const m=c.match(/^(.*?)(\s+#.*)?$/);
  return`<span class="pr">${esc(p)}</span><span class="ln">${tokens(m[1])}${m[2]?` <span class="tk cmt">${esc(m[2].trim())}</span>`:''}</span>`}).join('')
  :'<span class="pr"></span><span class="ln nil">No command in this step. Watch the packets.</span>'}

/* ---- Page ---- */
const heads=id=>[...document.querySelectorAll(`#${id} th`)].map(th=>esc(th.textContent));
const nw=s=>esc(s).replace(/(^|\s)(-\S+)/g,'$1<span class="nw">$2</span>');
// A quest title reads "what it is: the commands". Each command after the colon is marked as code.
const ttl=s=>{const k=s.indexOf(': ');return k<0?nw(s):nw(s.slice(0,k+2))+s.slice(k+2).split(' + ').map(c=>`<code>${nw(c)}</code>`).join(' + ')};
function render(){
 const sc=SC[si],step=sc.steps[i],st=stateAt(sc,i),n=sc.steps.length;
 $('stitle').innerHTML=ttl(sc.title);$('skey').textContent=sc.key;
 drawChips(sc,st,step);drawWires(sc,st);$('devW').classList.toggle('dim',!!sc.dimW);
 $('pos').textContent=`Step ${i+1} of ${n}`;$('sh').innerHTML=step.h;
 showCmd(step.cmd);label($('cp'),'Copy');portrait(sc,st,step);
 $('prev').disabled=i===0;$('next').disabled=i===n-1;
 $('dots').innerHTML=sc.steps.map((_,k)=>`<button class="${k===i?'on':k<i?'past':''}" data-k="${k}" aria-label="Step ${k+1}"${k===i?' aria-current="step"':''}><span>${k+1}</span></button>`).join('');$('dots').querySelectorAll('span').forEach(trimSides);
 questLog();
 const led=[...st.led.values()],LH=heads('ledt');
 $('led').innerHTML=led.length?led.map(([,k,a,b,nt],j)=>`<tr><td data-l="${LH[0]}"><span class="wnum k-${k}">${j+1}</span></td><td data-l="${LH[1]}"><span class="sq k-${k}"></span>${KN[k]}</td><td data-l="${LH[2]}"><code>${esc(a)}</code></td><td data-l="${LH[3]}"><code>${esc(b)}</code></td><td data-l="${LH[4]}">${esc(nt)}</td></tr>`).join(''):'<tr><td colspan="5" class="empty">No connections yet</td></tr>';
 $('led').querySelectorAll('.wnum').forEach(el=>{padInk(el,{w:24,h:24});snapX(el)});
 clear();say(step.x,()=>play(step.f));
}
function go(s){si=s;i=0;auto=false;sync();try{history.replaceState(null,'','#'+SC[s].id)}catch(e){}fitDialog();render();fitSim()}

/* ---- Quest log ----
   One chapter per scene group, in scene order. Each quest is a link to its hash, so the back
   button walks between quests. The count is the furthest step seen in this visit; a quest seen
   to its last step is cleared. From 1760 px the log is a sidebar; below that it is a menu that
   opens under the Quests button in the title bar. */
const seen=[];
function questLog(){seen[si]=Math.max(seen[si]||0,i+1);
 document.querySelectorAll('#tabs a').forEach(a=>{const k=+a.dataset.s,n=SC[k].steps.length,v=seen[k]||0,on=k===si;
  if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');a.classList.toggle('done',v===n);
  a.querySelector('.qp').textContent=`${on?i+1:v}/${n}`;a.title=v===n?'Cleared':''})}
const DOCK=matchMedia('(min-width:1760px)');
const isOpen=()=>$('layout').classList.contains('open');
// The menu hangs under the Quests button, low enough that its name tag (which rises 19 px above the
// outline) clears the title bar's bottom divider.
function placeMenu(){const L=$('layout'),r=$('qbtn').getBoundingClientRect(),o=L.getBoundingClientRect(),bar=$('qbtn').closest('.wbar').getBoundingClientRect();
 L.style.setProperty('--qt',Math.round(bar.bottom-o.top+24)+'px');L.style.setProperty('--ql',Math.round(Math.max(12,r.left-o.left))+'px')}
function menu(open){if(DOCK.matches)open=false;if(open)placeMenu();
 $('layout').classList.toggle('open',open);$('qbtn').setAttribute('aria-expanded',open);
 if(open)fitTags($('qlog'));
 if(open)($('tabs').querySelector('[aria-current]')||$('tabs').querySelector('a')).focus()}

/* ---- Wire up ---- */
validate();preload();if(!RM)setInterval(tick,TICK);
function start(){
 drawLab();
 fitInk();
 // The quest log: one chapter per scene group, in scene order.
 const rows=[];SC.forEach((s,k)=>{let r=rows[rows.length-1];if(!r||r.g!==s.g)rows.push(r={g:s.g,b:[]});
  r.b.push(`<li><a href="#${esc(s.id)}" data-s="${k}"><span class="qn">${esc(s.tab)}</span><span class="qp"></span></a></li>`)});
 $('tabs').innerHTML=rows.map(r=>`<div class="chap"><h3 class="grp">${esc(r.g)}</h3><ul>${r.b.join('')}</ul></div>`).join('');
 const CMH=heads('cmpt');
 $('cmpb').innerHTML=SC.map(s=>'<tr>'+(s.cmp||[]).map((c,j)=>`<td data-l="${CMH[j]}">${esc(c)}</td>`).join('')+'</tr>').join('');
 // A quest link changes the hash, and hashchange loads the quest. The menu closes and hands focus back.
 $('tabs').addEventListener('click',e=>{if(e.target.closest('a')&&isOpen()){menu(false);$('qbtn').focus()}});
 $('qbtn').onclick=()=>menu(!isOpen());
 document.addEventListener('click',e=>{if(isOpen()&&!e.target.closest('#qlog,#qbtn'))menu(false)});
 DOCK.addEventListener('change',()=>menu(false));
 for(const ev of['pointerdown','wheel','touchstart'])$('figw').addEventListener(ev,()=>{tracking=false},{passive:true});
 $('dots').addEventListener('click',e=>{const b=e.target.closest('button');if(b){i=+b.dataset.k;render()}});
 $('prev').onclick=()=>{if(i>0){i--;render()}};$('next').onclick=()=>{if(i<SC[si].steps.length-1){i++;render()}};
 $('more').onclick=()=>{if(typing)typing();else $('next').click()};
 $('say').addEventListener('click',()=>{if(typing)typing()});
 // While the text types, Replay step finishes it, which plays the packets.
 $('rep').onclick=()=>{if(typing)return typing();const sc=SC[si];portrait(sc,stateAt(sc,i),sc.steps[i]);play(sc.steps[i].f)};
 $('auto').onclick=()=>{auto=!auto;sync();if(auto){if(i===SC[si].steps.length-1)i=0;render()}else clearTimeout(timer)};
 $('cp').onclick=()=>{if(!SC[si].steps[i].cmd)return;navigator.clipboard.writeText(cmdLines(SC[si].steps[i].cmd).map(l=>l.c.replace(/\s+#.*$/,'')).join('\n')).then(()=>label($('cp'),'Copied'),()=>label($('cp'),'Select & copy'))};
 addEventListener('keydown',e=>{if(e.key==='Escape'&&isOpen()){menu(false);$('qbtn').focus();return}
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,textarea'))return;
  if(e.key==='ArrowRight')$('next').click();if(e.key==='ArrowLeft')$('prev').click()});
 const hashIdx=()=>SC.findIndex(s=>'#'+s.id===location.hash),fromHash=()=>Math.max(0,hashIdx());
 let rz;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(()=>{fitDialog();fitSim();if(isOpen())placeMenu();fitInk()},150)});
 // Only a quest's own hash switches quests; any other hash leaves the current one alone.
 addEventListener('hashchange',()=>{const k=hashIdx();if(k>=0&&k!==si)go(k)});
 if(SC.length)go(fromHash());else console.error('[scene check] no scenes loaded');
}
// SVG labels are measured, so wait for the pixel fonts (or give up after 2.5 s and use fallbacks).
const fonts=document.fonts?Promise.all(['16px VT323','12px "Press Start 2P"'].map(f=>document.fonts.load(f))).catch(()=>{}):Promise.resolve();
Promise.race([fonts,new Promise(r=>setTimeout(r,2500))]).then(start);
}
