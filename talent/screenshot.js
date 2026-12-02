/* 上傳截圖讀取天賦
 * 1. 對齊：把盤面節點座標套上「縮放＋平移」對到截圖，找節點位置亮度總和最高的組合（先在縮小圖粗找，再在原圖細調）
 * 2. 判斷已投：遊戲裡已投的連線是亮金色、未投是暗灰色；每條連線沿線取樣亮度，用 Otsu 分成兩群
 * 3. 從被亮連線碰到的起點開始，沿亮連線走得到的節點＝已投（不經過其他起點）
 * 4. 過路點屬性看節點顏色：紅＝力量、綠＝敏捷、藍＝智力、黃＝幸運
 * 讀取結果先顯示預覽，可以微調對齊後再套用。和主程式共用全域的 board、byId、alloc、picks 等變數。
 */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const MAX_DIM=1600;   // 截圖太大時先縮小，控制計算量
const STAT_PROTO=[['力量',[205,115,115]],['敏捷',[170,200,115]],['智力',[115,160,180]],['幸運',[220,178,128]]];
let SC=null;   // {W,H,rgb,B,url,reg:{a,tx,ty},res}

function loadImg(file){ return new Promise((ok,ng)=>{ const url=URL.createObjectURL(file); const im=new Image();
  im.onload=()=>ok({im,url}); im.onerror=()=>{ URL.revokeObjectURL(url); ng(new Error('無法讀取這張圖片')); }; im.src=url; }); }

function prep(im){
  const k=Math.min(1,MAX_DIM/Math.max(im.naturalWidth,im.naturalHeight));
  const W=Math.max(1,Math.round(im.naturalWidth*k)), H=Math.max(1,Math.round(im.naturalHeight*k));
  const cv=document.createElement('canvas'); cv.width=W; cv.height=H; const cx=cv.getContext('2d',{willReadFrequently:true});
  cx.drawImage(im,0,0,W,H); const rgb=cx.getImageData(0,0,W,H).data;
  const L=new Float32Array(W*H); for(let i=0,j=0;i<L.length;i++,j+=4) L[i]=(rgb[j]+rgb[j+1]+rgb[j+2])/3;
  const B=new Float32Array(W*H);   // 3×3 最大值：節點只有幾個像素大，取樣偏一點也抓得到
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){ let m=0;
    for(let dy=-1;dy<=1;dy++){ const yy=y+dy; if(yy<0||yy>=H) continue; for(let dx=-1;dx<=1;dx++){ const xx=x+dx; if(xx<0||xx>=W) continue; const v=L[yy*W+xx]; if(v>m) m=v; } }
    B[y*W+x]=m; }
  return {W,H,rgb,B};
}

function pts(){ const X=[],Y=[]; for(const n of board.nodes){ X.push(n.x); Y.push(n.y); } return {X,Y}; }
function score(B,W,H,X,Y,a,tx,ty){ let s=0,c=0; const n=X.length;
  for(let i=0;i<n;i++){ const x=Math.round(a*X[i]+tx), y=Math.round(a*Y[i]+ty); if(x<0||y<0||x>=W||y>=H) continue; s+=B[y*W+x]; c++; }
  return c<n*0.5?-1:(s/c)*(c/n); }

async function register(sc){
  const {X,Y}=pts(); const n=X.length;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity; for(let i=0;i<n;i++){ x0=Math.min(x0,X[i]); x1=Math.max(x1,X[i]); y0=Math.min(y0,Y[i]); y1=Math.max(y1,Y[i]); }
  const xc=(x0+x1)/2, yc=(y0+y1)/2, a0=Math.min(sc.W/(x1-x0),sc.H/(y1-y0));
  // 粗找：縮到寬約 160px，節點取約 250 個
  const f=Math.max(1,Math.round(Math.max(sc.W,sc.H)/160)), w=Math.ceil(sc.W/f), h=Math.ceil(sc.H/f);
  const Bd=new Float32Array(w*h);
  for(let y=0;y<sc.H;y++) for(let x=0;x<sc.W;x++){ const j=((y/f)|0)*w+((x/f)|0), v=sc.B[y*sc.W+x]; if(v>Bd[j]) Bd[j]=v; }
  const st=Math.max(1,Math.floor(n/250)), Xs=[],Ys=[]; for(let i=0;i<n;i+=st){ Xs.push(X[i]); Ys.push(Y[i]); }
  let best={s:-1};
  for(let k=0;k<=40;k++){ const a=a0*(0.55+k*0.025)/f;
    for(let cy=0;cy<h;cy++) for(let cx=0;cx<w;cx++){ const tx=cx-a*xc, ty=cy-a*yc; const s=score(Bd,w,h,Xs,Ys,a,tx,ty); if(s>best.s) best={s,a:a*f,tx:tx*f,ty:ty*f}; }
    if(k%8===7) await new Promise(r=>setTimeout(r,0)); }
  // 細調：原圖、全部節點
  let r=Math.max(2,f);
  for(let it=0;it<4;it++){ const b=best;
    for(let i=-6;i<=6;i++){ const a=b.a*(1+i*0.004*(4-it)/4+0);
      for(let dy=-6;dy<=6;dy++) for(let dx=-6;dx<=6;dx++){ const tx=b.tx+dx*r/6, ty=b.ty+dy*r/6; const s=score(sc.B,sc.W,sc.H,X,Y,a,tx,ty); if(s>best.s) best={s,a,tx,ty}; } }
    r=Math.max(0.5,r/2); await new Promise(r2=>setTimeout(r2,0)); }
  return {a:best.a,tx:best.tx,ty:best.ty};
}

// 三群 Otsu：遊戲的連線有三種亮度——未投（暗灰）、可投（暗金，接在已投節點旁）、已投（亮金）；取上面那條分界
function otsu3(vals){ const hist=new Array(256).fill(0); for(const v of vals) hist[Math.max(0,Math.min(255,Math.round(v)))]++;
  const P=new Float64Array(257), S=new Float64Array(257); for(let i=0;i<256;i++){ P[i+1]=P[i]+hist[i]; S[i+1]=S[i]+i*hist[i]; }
  const cls=(a,b)=>{ const w=P[b]-P[a]; if(!w) return 0; const m=(S[b]-S[a])/w; return w*m*m; };   // 區間 [a,b)
  let best=-1,t1=85,t2=110;
  for(let i=1;i<255;i++) for(let j=i+1;j<256;j++){ const v=cls(0,i)+cls(i,j)+cls(j,256); if(v>best){best=v;t1=i;t2=j;} }
  // 已投和可投的亮度常常很接近：在兩條分界附近找直方圖（±5 平滑）最稀疏的位置當門檻
  const dens=t=>{ let c=0; for(let k=Math.max(0,t-5);k<=Math.min(255,t+5);k++) c+=hist[k]; return c; };
  let tv=t2, dv=Infinity; for(let t=Math.max(t1+5,t2-20);t<=Math.min(250,t2+10);t++){ const d=dens(t); if(d<dv||(d===dv&&Math.abs(t-(t1+t2)/2)<Math.abs(tv-(t1+t2)/2))){dv=d;tv=t;} }
  return [t1,tv]; }

function classify(sc){
  const {a,tx,ty}=sc.reg, W=sc.W, H=sc.H, P=n=>[a*n.x+tx,a*n.y+ty];
  // 沿連線取樣（避開兩端的圖示：遊戲圖示比盤面圓點大約 1.5 倍；連線太短取不到樣時退回較小的避開範圍）
  const samp=(x1,y1,x2,y2,c,s1,s2)=>{ const L=Math.hypot(x2-x1,y2-y1), N=Math.max(4,Math.ceil(L)), v=[];
    for(let i=0;i<=N;i++){ const t=i/N; let x,y;
      if(c){ const u=1-t; x=u*u*x1+2*u*t*c[0]+t*t*x2; y=u*u*y1+2*u*t*c[1]+t*t*y2; } else { x=x1+(x2-x1)*t; y=y1+(y2-y1)*t; }
      if(Math.hypot(x-x1,y-y1)<s1||Math.hypot(x-x2,y-y2)<s2) continue;
      const xi=Math.round(x), yi=Math.round(y); if(xi<0||yi<0||xi>=W||yi>=H) continue; v.push(sc.B[yi*W+xi]); }
    return v; };
  const ed=board.edges.map(e=>{ const A=byId.get(e.from), Bn=byId.get(e.to); if(!A||!Bn) return null;
    const [x1,y1]=P(A),[x2,y2]=P(Bn), c=e.ctrl?[a*e.ctrl[0]+tx,a*e.ctrl[1]+ty]:null;
    let v=samp(x1,y1,x2,y2,c,Math.max(3,a*radius(A)*1.5+1),Math.max(3,a*radius(Bn)*1.5+1));
    if(v.length<3) v=samp(x1,y1,x2,y2,c,Math.max(2,a*radius(A)+1),Math.max(2,a*radius(Bn)+1));
    if(v.length<2){ const L=Math.hypot(x2-x1,y2-y1); v=samp(x1,y1,x2,y2,c,L*0.3,L*0.3); }   // 很短的連線：取中間 40%
    // 已投的連線整條都亮；只有一部分亮（旁邊剛好有別條亮線經過）的不算：取偏低的 30% 分位數
    if(v.length<2) return null; v.sort((p,q)=>p-q); return {e,m:v[Math.floor((v.length-1)*0.3)]}; }).filter(Boolean);
  const [t1,tv]=otsu3(ed.map(x=>x.m)), T=Math.max(80,tv+(sc.tAdj||0)), Tw=Math.max(70,Math.min(T-4,(t1+T)/2));
  // 雙門檻：亮連線（≥T）一定算；稍暗的連線（≥Tw）只有在把另一群亮連線接回起點時才算（避免一段被圖示蓋到就整條斷掉）
  const strong=new Map(), weak=[];
  const link=(m,u,v)=>{ if(!m.has(u)) m.set(u,new Set()); m.get(u).add(v); };
  for(const {e,m} of ed){ if(m>=T){ link(strong,e.from,e.to); link(strong,e.to,e.from); } else if(m>=Tw) weak.push(e); }
  const grow=(seen,q)=>{ while(q.length){ const u=q.pop(); for(const v of strong.get(u)||[]) if(!seen.has(v)&&!isStart(v)){ seen.add(v); q.push(v); } } };
  // 起點：被亮連線碰到、連得最多節點的那個
  let best=null;
  for(const s0 of board.startIds){ if(!strong.has(s0)) continue; const seen=new Set([s0]); grow(seen,[s0]);
    for(let changed=true;changed;){ changed=false;
      for(const e of weak){ const ia=seen.has(e.from), ib=seen.has(e.to); if(ia===ib) continue; const o=ia?e.to:e.from;
        if(isStart(o)||!strong.has(o)) continue;
        const add=new Set([o]); grow(add,[o]); for(const x of seen) add.delete(x);
        if(add.size>=2){ for(const x of add) seen.add(x); changed=true; } } }
    if(!best||seen.size>best.seen.size) best={s:s0,seen}; }
  const adjOn=strong;
  const res={T,start:best?best.s:null,alloc:best?best.seen:new Set(),picks:new Map(),stats:{},stray:0,unsure:0};
  if(best) for(const id of adjOn.keys()) if(!best.seen.has(id)&&!isStart(id)) res.stray++;
  // 過路點（擇一節點）屬性：取節點中心 3×3 平均色，比對四種屬性的顏色（只看色相，不看亮度）
  for(const id of res.alloc){ const n=byId.get(id), c=C(n); if(!c.choice||!c.choice.options.length) continue;
    const [x,y]=P(n), xi=Math.round(x), yi=Math.round(y); let r=0,g=0,b=0,k=0;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ const xx=xi+dx, yy=yi+dy; if(xx<0||yy<0||xx>=W||yy>=H) continue; const j=(yy*W+xx)*4; r+=sc.rgb[j]; g+=sc.rgb[j+1]; b+=sc.rgb[j+2]; k++; }
    if(!k) continue; r/=k; g/=k; b/=k; const s0=r+g+b||1, cn=[r/s0,g/s0,b/s0];
    const d=STAT_PROTO.map(([nm,p])=>{ const s1=p[0]+p[1]+p[2]; return [nm,Math.hypot(cn[0]-p[0]/s1,cn[1]-p[1]/s1,cn[2]-p[2]/s1)]; }).sort((p,q)=>p[1]-q[1]);
    if(d[1][1]-d[0][1]<0.02) res.unsure++;
    const idx=c.choice.options.findIndex(o=>(o.label||'')===d[0][0]||(o.modifiers||[]).some(m=>m.stat===d[0][0]));
    if(idx>=0){ res.picks.set(id,idx); res.stats[d[0][0]]=(res.stats[d[0][0]]||0)+1; } }
  return res;
}

/* ---------- 預覽視窗 ---------- */
function ensureDlg(){
  if($('scDlg')) return;
  const d=document.createElement('div'); d.className='picker confirm sc-dlg'; d.id='scDlg'; d.hidden=true;
  d.setAttribute('role','dialog'); d.setAttribute('aria-modal','true'); d.setAttribute('aria-labelledby','scTitle');
  d.innerHTML=`<div class="pk-title" id="scTitle">從截圖讀取天賦</div>
    <div class="sc-wrap"><canvas id="scCv"></canvas></div>
    <div class="cf-msg" id="scMsg"></div>
    <div class="sc-adj"><span>微調對齊</span>
      <button data-m="l" aria-label="左移">←</button><button data-m="r" aria-label="右移">→</button><button data-m="u" aria-label="上移">↑</button><button data-m="d" aria-label="下移">↓</button>
      <button data-m="in" aria-label="放大">＋</button><button data-m="out" aria-label="縮小">－</button><button data-m="auto">重新自動對齊</button></div>
    <div class="sc-adj"><span>亮度門檻</span><button data-m="tlo" title="讀到的天賦太少時用">放寬</button><button data-m="thi" title="讀到多餘的天賦時用">收緊</button><span id="scT"></span></div>
    <div class="row" style="justify-content:center;margin-top:10px"><button class="primary" id="scApply">套用</button><button id="scNo">取消</button></div>`;
  $('stage').appendChild(d);
  d.querySelector('.sc-adj').addEventListener('click',async e=>{ const b=e.target.closest('button[data-m]'); if(!b||!SC) return; const m=b.dataset.m, r=SC.reg, step=Math.max(1,SC.W/400);
    if(m==='auto'){ b.disabled=true; $('scMsg').textContent='重新對齊中…'; SC.reg=await register(SC); b.disabled=false; }
    else if(m==='tlo') SC.tAdj=(SC.tAdj||0)-5; else if(m==='thi') SC.tAdj=(SC.tAdj||0)+5;
    else if(m==='l') r.tx-=step; else if(m==='r') r.tx+=step; else if(m==='u') r.ty-=step; else if(m==='d') r.ty+=step;
    else { const k=m==='in'?1.01:1/1.01, cx=SC.W/2, cy=SC.H/2; r.tx=cx-(cx-r.tx)*k; r.ty=cy-(cy-r.ty)*k; r.a*=k; }
    refresh(); });
  $('scNo').onclick=closeDlg;
  $('scApply').onclick=apply;
  d.addEventListener('keydown',e=>{ if(e.key==='Escape'){ e.stopPropagation(); closeDlg(); } });
}
function closeDlg(){ const d=$('scDlg'); if(d) d.hidden=true; if(SC&&SC.url) URL.revokeObjectURL(SC.url); SC=null; }

function refresh(){
  SC.res=classify(SC); draw(); const r=SC.res;
  const st=r.start?byId.get(r.start):null, pts=[...r.alloc].filter(x=>!isStart(x)).length;
  // 每句話放在自己的元素裡，英韓翻譯（逐個文字節點比對）才對得到
  const ln=(t,cls)=>`<div${cls?` class="${cls}"`:''}>${esc(t)}</div>`; let h='';
  if(!st) h=ln('找不到已投的天賦。','sc-warn')+ln('請確認截圖是完整的天賦盤（遊戲中打開天賦書、縮小到看得到整個盤面），或用下方按鈕微調對齊。');
  else { const ss=Object.entries(r.stats).map(([k,v])=>`${k} ${v}`).join('、');
    h=ln(`起點「${dispName(st)||st.id}」，共 ${pts} 點`,'sc-main')+(ss?ln(`過路點：${ss}`):'');
    if(r.stray) h+=ln(`有 ${r.stray} 個亮起的節點連不到起點，已略過`,'sc-warn sc-s');
    if(r.unsure) h+=ln(`有 ${r.unsure} 個過路點的顏色不好判斷，套用後請檢查`,'sc-warn sc-s'); }
  if(MANIFEST&&!isLatest(board.version)) h+=ln(`目前顯示的天賦版本是 ${board.version||''}，截圖應為遊戲目前的版本；版本不同時請先到右側切換。`,'sc-s');
  h+=ln('預覽：青色＝讀到的已投天賦。對不準時用「微調對齊」修正。','sc-s');
  $('scMsg').innerHTML=h; $('scApply').disabled=!st; $('scT').textContent=String(Math.round(r.T));
}
function draw(){
  const cv=$('scCv'), wrap=cv.parentElement, maxW=Math.min(560,wrap.clientWidth||560), k=Math.min(maxW/SC.W,420/SC.H);
  cv.width=Math.round(SC.W*k); cv.height=Math.round(SC.H*k); const cx=cv.getContext('2d');
  cx.drawImage(SC.img,0,0,cv.width,cv.height);
  const {a,tx,ty}=SC.reg, P=n=>[(a*n.x+tx)*k,(a*n.y+ty)*k], on=SC.res.alloc;
  cx.lineWidth=2; cx.strokeStyle='rgba(80,230,255,.95)'; cx.beginPath();
  for(const e of board.edges){ if(!on.has(e.from)||!on.has(e.to)) continue; const [x1,y1]=P(byId.get(e.from)),[x2,y2]=P(byId.get(e.to)); cx.moveTo(x1,y1); cx.lineTo(x2,y2); }
  cx.stroke();
  for(const n of board.nodes){ const [x,y]=P(n), o=on.has(n.id);
    cx.beginPath(); cx.arc(x,y,o?2.6:1.2,0,Math.PI*2); cx.fillStyle=o?'rgba(80,230,255,1)':'rgba(255,255,255,.35)'; cx.fill(); }
}
function apply(){
  const r=SC&&SC.res; if(!r||!r.start) return;
  pushPlay();
  alloc=new Set([r.start,...r.alloc]); picks=new Map(r.picks);
  pickQueue=[]; pendingBatch=null; $('picker').hidden=true; preview=null; hoverKey=''; sel=null;
  render(); scheduleSave();
  const n=spent(); closeDlg();
  toast(`已從截圖讀取 ${n} 點天賦（可用 ↶ 復原）`);
}

async function readShot(file){
  if(!file||!/^image\//.test(file.type)){ toast('請選擇圖片檔（PNG、JPG…）'); return; }
  if(mode!=='play'){ toast('請在投點模式使用'); return; }
  ensureDlg(); closeDlg(); ensureDlg();
  const d=$('scDlg'); $('scMsg').textContent='讀取截圖中…'; $('scApply').disabled=true; d.hidden=false;
  const cv=$('scCv'); cv.width=1; cv.height=1;
  try{
    const {im,url}=await loadImg(file); const p=prep(im);
    SC={...p,img:im,url}; $('scMsg').textContent='對齊天賦盤中…';
    await new Promise(r=>setTimeout(r,0));
    SC.reg=await register(SC); refresh();
  }catch(e){ $('scMsg').innerHTML=`<div class="sc-warn">${esc(e.message||String(e))}</div>`; }
}

/* ---------- 入口：按鈕、貼上、拖放 ---------- */
const fi=$('scFile'); if(fi){ $('scOpen').onclick=()=>fi.click(); fi.onchange=()=>{ const f=fi.files[0]; fi.value=''; if(f) readShot(f); }; }
document.addEventListener('paste',e=>{ const it=[...(e.clipboardData?.items||[])].find(x=>x.kind==='file'&&/^image\//.test(x.type)); if(!it) return;
  const t=document.activeElement?.tagName; if((t==='INPUT'||t==='TEXTAREA')&&document.activeElement.id!=='shIn') return;
  e.preventDefault(); readShot(it.getAsFile()); });
const stg=$('stage');
stg.addEventListener('dragover',e=>{ if([...(e.dataTransfer?.items||[])].some(x=>x.kind==='file')){ e.preventDefault(); stg.classList.add('sc-drop'); } });
stg.addEventListener('dragleave',e=>{ if(e.target===stg) stg.classList.remove('sc-drop'); });
stg.addEventListener('drop',e=>{ stg.classList.remove('sc-drop'); const f=[...(e.dataTransfer?.files||[])].find(x=>/^image\//.test(x.type)); if(!f) return; e.preventDefault(); readShot(f); });
window.LOOTANIA_SHOT={readShot,register,classify,prep,last:()=>SC};   // 測試用
})();
