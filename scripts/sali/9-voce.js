/* ---------- camera de voce: microfonul de studio, coloanele care joacă după sunet și undele ---------- */
if(sc==='camera'){
 const HIT=[.12,.37,.62,.87],pulse=t=>HIT.reduce((n,h)=>Math.max(n,hit(t,h,.17),hit(t+1,h,.17)),0),M0=new T.Group();M0.position.set(0,.05,0);o.add(M0);
 rimK=.9;key.intensity=100;side.intensity=16;side.color.set('#8fd4ff');
 /* piciorul */
 add(M0,cyl(.44,.5,.1,48),gold,0,.05);add(M0,cyl(.36,.42,.08,48),iron,0,.13);add(M0,cyl(.055,.07,.62,24),gold,0,.46);add(M0,ball(.1),dgold,0,.78);
 const U=[-1,1].map(d=>add(M0,cyl(.035,.035,1.02,16),gold,d*.5,1.3));add(M0,new T.TorusGeometry(.5,.035,14,48,Math.PI),gold,0,.79,0,0,0,Math.PI);
 /* microfonul: grilă rotundă, brâu de aur, corp închis */
 const mic=new T.Group();mic.position.set(0,1.5,0);M0.add(mic);const mesh=canvasTex(512,512,(c,w,h)=>{c.fillStyle='#b9c2d6';c.fillRect(0,0,w,h);c.strokeStyle='#3a4260';c.lineWidth=5;for(let i=-w;i<w*2;i+=17){c.beginPath();c.moveTo(i,0);c.lineTo(i+h,h);c.stroke();c.beginPath();c.moveTo(i,0);c.lineTo(i-h,h);c.stroke()}});mesh.wrapS=mesh.wrapT=T.RepeatWrapping;mesh.repeat.set(3,2);
 const grid=new T.MeshStandardMaterial({map:mesh,roughness:.32,metalness:.85,envMap:env,envMapIntensity:.9}),coreM=std('#8f6bff',.4,0,1.2),body=std('#2a1d55',.35,.6);
 const cap=add(mic,new T.CapsuleGeometry(.36,.52,16,56),grid,0,.3);cap.scale.z=.92;add(mic,cyl(.385,.385,.1,56),gold,0,.02);add(mic,cyl(.37,.3,.42,56),body,0,-.22);add(mic,tor(.33,.025),gold,0,-.36,0,Math.PI/2);add(mic,cyl(.3,.2,.1,48),gold,0,-.46);
 for(const y of[.24,.42])add(mic,tor(.365,.014),dgold,0,y,0,Math.PI/2);const led=add(mic,ball(.05,16),coreM,0,-.2,.35);const em=add(mic,ext(star5(.09,.04),.02,.008),gold,0,.02,.39);em.scale.setScalar(.7);for(const d of[-1,1])add(mic,cyl(.045,.045,.14,16),gold,d*.44,.0,0,0,0,Math.PI/2);
 /* coloanele de cristal, în cerc */
 const cols=['#6a5cff','#8f6bff','#b07aff','#4fb0ff'],bars=[...Array(30)].map((_,i)=>{const a=(i+.5)/30*TAU+Math.sin((i+.5)/30*TAU*2)*.24,c=new T.Color(cols[i%4]),m=new T.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:.45,roughness:.2,metalness:.1,envMap:env}),b=new T.Mesh(new RoundedBoxGeometry(.13,1,.13,2,.03),m);b.position.set(Math.cos(a)*1.62,0,Math.sin(a)*.95-.35);b.castShadow=true;o.add(b);return{b,m,p:rnd(0,TAU),k:rnd(.6,1)*(Math.sin(a)>.25?.45:1.25),n:1+(i*7)%3}});
 /* undele și notele */
 for(const h of HIT)for(const d of[-1,1])ring(v3(d*.45,1.85,.1),v3(d,.12,.35),h,.2,d<0?'#8f7bff':'#5ac4ff',.18,.78,1.05);
 const note=()=>{const g=new T.Group(),m=std('#ffd36a',.25,.8,.35);const h=add(g,ball(.1),m,-.02,0);h.scale.set(1.15,.82,.6);h.rotation.z=.35;add(g,cyl(.02,.02,.42,10),m,.075,.22);add(g,ext([[0,0],[.18,-.08,.16,-.24],[.1,-.13,0,-.13],[0,0]],.03,.008),m,.08,.43);return g},notes=[...Array(4)].map((_,i)=>{const g=note();o.add(g);return{g,d:i%2?1:-1,p:i/4}});
 const h=halo(v3(0,1.75,-.9),4.6,'#6a4cff'),lamp=new T.PointLight('#8f7bff',9,6,1.5);lamp.position.set(cx,1.7,1.7);s.add(lamp);for(const t0 of HIT)sparks(16,v3(0,2.1,.3),t0,.2,{speed:1.9,up:.7,color:'#b8a8ff',size:.8});
 anim=t=>{const p=pulse(t),a=t*TAU;mic.position.y=1.5+Math.sin(a*2)*.02;mic.scale.setScalar(1+p*.045);mic.rotation.set(.04,Math.sin(a)*.32,Math.sin(a*2)*.03);coreM.emissiveIntensity=.8+p*1.6;
  bars.forEach(({b,m,p:q,k,n})=>{const l=(.2+.34*(.5+.5*Math.sin(a*n*2+q))+p*.72)*k+.1;b.scale.y=l;b.position.y=-.38+l/2;m.emissiveIntensity=.3+p*.5});
  notes.forEach(({g,d,p:q},i)=>{const u=(t+q)%1,f=Math.min(1,u*6)*Math.min(1,(1-u)*4);g.position.set(d*(.75+u*.75)+Math.sin(u*9+i)*.08,1.35+u*1.5,.35);g.scale.setScalar(Math.max(.001,f*.8));g.rotation.set(0,Math.sin(u*6+i)*.5,Math.sin(u*8+i)*.25)});
  h.material.uniforms.k.value=.42+p*.4;h.material.uniforms.t.value=t;return p*.35}}
/* ---------- ghidul staff-ului: cartea mare se deschide, paginile se întorc, iar din ea ies treptele gradelor ---------- */
if(sc==='ghid'){
 const FLIP=[.1,.34,.58,.8],B=new T.Group();B.position.set(0,.72,.12);B.rotation.x=.62;o.add(B);rimK=.5;key.intensity=62;side.intensity=5;rayMat.uniforms.a.value.multiplyScalar(.55);
 /* pupitrul */
 add(o,cyl(.12,.2,.62,24),wood,0,.28,-.02);add(o,tor(.17,.03),gold,0,.12,-.02,Math.PI/2);add(B,box(1.6,.05,1.12),wood,0,-.075,0);add(B,box(1.64,.03,.05),gold,0,-.05,.57);
 /* coperta și paginile, cu arcul lor */
 const leather=std('#7c1218',.55,.05);for(const d of[-1,1]){const c=add(B,new RoundedBoxGeometry(.86,.05,1.1,3,.02),leather,d*.44,-.01,0,0,0,d*.05);for(const z of[-.47,.47])add(c,new T.OctahedronGeometry(.055),gold,d*.36,.02,z)}add(B,cyl(.05,.05,1.1,20),leather,0,-.01,0,Math.PI/2);
 const runes=canvasTex(512,640,(c,w,h)=>{c.fillStyle='#d9bd86';c.fillRect(0,0,w,h);const g=c.createLinearGradient(0,0,w,0);g.addColorStop(0,'rgba(120,70,20,.34)');g.addColorStop(.16,'rgba(120,70,20,0)');c.fillStyle=g;c.fillRect(0,0,w,h);c.fillStyle='#a01b1e';c.fillRect(70,60,240,26);c.fillStyle='rgba(74,42,20,.62)';for(let i=0;i<11;i++)c.fillRect(70,120+i*42,[370,340,360,250][i%4],13);c.strokeStyle='#b8862e';c.lineWidth=7;c.strokeRect(34,30,w-68,h-60)});
 const paperM=new T.MeshStandardMaterial({map:runes,roughness:.85,side:2}),edge=std('#d8c08c',.9),leaf=(bend=.16)=>{const g=new T.PlaneGeometry(.78,1.02,18,1);g.rotateX(-Math.PI/2);g.translate(.39,0,0);const p=g.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i)/.78;p.setY(i,Math.sin(x*Math.PI*.85)*bend*(1-x*.35))}g.computeVertexNormals();return g};
 for(const d of[-1,1]){const st=new T.Group();B.add(st);for(let i=0;i<5;i++){const m=add(st,leaf(.085+i*.018),i===4?paperM:edge,d*.01,.012+i*.012,0);if(d<0)m.scale.x=-1}}
 const pages=FLIP.map(()=>{const m=new T.Mesh(leaf(.17),paperM);m.castShadow=true;B.add(m);return m});const rib=add(B,box(.05,.012,.62),red,.2,.13,.44);rib.rotation.x=.1;
 /* deasupra: scutul cu săbii și cele patru insigne ale gradelor */
 const top=new T.Group();top.position.set(0,2.3,-.35);o.add(top);for(const d of[-1,1]){const w=sword();w.scale.setScalar(.66);w.rotation.z=d*2.35;w.position.set(-d*.46,.46,-.05);top.add(w)}const sh=shield(red);sh.scale.setScalar(.5);top.add(sh);const cr=crownOf();cr.scale.setScalar(.36);cr.position.set(0,.66,0);top.add(cr);const st0=add(top,ext(star5(.2,.085),.05,.02),gold,0,.02,.14);
 const medal=(c,i)=>{const g=new T.Group();add(g,cyl(.17,.17,.05,40),gold,0,0,0,Math.PI/2);add(g,cyl(.142,.142,.07,40),std(c,.45,.05,.35),0,0,0,Math.PI/2);for(let k=0;k<=i;k++)add(g,ext(star5(.05,.021),.02,.006),std('#fff0c0',.3,.4,.6),(k-i/2)*.075,i>1&&k%2?.035:-.005,.05);return g},medals=['#2fb37a','#3f8ce0','#c23a2a','#e08a24'].map((c,i)=>{const g=medal(c,i);o.add(g);return g});
 const beam=beamOf('#ffcf7a',2.6,1.05);beam.rotation.z=Math.PI;beam.position.set(0,.8,-.05);beam.scale.z=.5;o.add(beam);const h=halo(v3(0,2.1,-1),4.4,'#ff9a30'),lamp=new T.PointLight('#ffc878',2.2,5,1.5);lamp.position.set(cx,1.6,1.4);s.add(lamp);
 FLIP.forEach((t0,i)=>{sparks(26,v3(0,1.05,.2),t0+.05,.24,{speed:1.6,up:1.9,color:'#ffd98a',size:.85});glint(o,v3([-1.15,-.42,.42,1.15][i],1.52,.6),t0+.12,.12,.9,'#fff0c0')});
 anim=t=>{const a=t*TAU,p=Math.max(...FLIP.map(f=>hit(t,f+.05,.18)));pages.forEach((m,i)=>{const u=ease(seg(t,FLIP[i],FLIP[i]+.15));m.visible=u>0&&u<1;m.rotation.z=u*Math.PI;m.position.y=.075+Math.sin(u*Math.PI)*.02});
  top.position.y=2.3+Math.sin(a*2)*.04;top.rotation.y=Math.sin(a)*.35;st0.rotation.z=0;sh.gleam(seg(t,.42,.7));
  medals.forEach((g,i)=>{const b=hit(t,FLIP[i]+.1,.2);g.position.set([-1.15,-.42,.42,1.15][i],1.5+Math.sin(a*2+i*1.4)*.05+b*.1,.4-Math.abs(i-1.5)*.12);g.scale.setScalar(1.25+b*.35);g.rotation.y=Math.sin(a+i)*.4});
  beam.material.uniforms.k.value=.24+p*.3;h.material.uniforms.k.value=.14+p*.16;h.material.uniforms.t.value=t;return p*.12}}
/* ---------- avansarea în grad: lumina coboară, mantia se schimbă, coroana i se așază pe glugă ---------- */
if(sc==='grad'){
 const CROWN=.3,OFF=.9,S=1.06,C=['#ffcf4a','#ff5a3a','#fff0c8','#ffb84a','#e0402a'],P=personOf({packed:false,cloak:'#5a5560',inner:'#2a0a0e'}),from=new T.Color('#5a5560'),to=new T.Color('#b0121c');P.g.position.set(0,.05,-.05);o.add(P.g);
 key.position.set(cx-2.6,6,7.4);key.intensity=78;side.position.set(cx+2.2,2.4,3.6);side.intensity=8;rimK=.5;rayMat.uniforms.a.value.multiplyScalar(.6);
 const beam=beamOf('#ffd98a',6.4,1.3);beam.position.set(0,5.6,-.2);o.add(beam);const h=halo(v3(0,1.7,-.95),5.2,'#ff9a30'),lamp=new T.PointLight('#ffc870',0,8,1.4);s.add(lamp);
 const crown=crownOf();crown.scale.setScalar(.78);o.add(crown);
 /* aripile de aur din spate și inelul care îl înconjoară la schimbare */
 const wings=[-1,1].map(d=>{const g=new T.Group();g.position.set(d*.3,1.15,-.42);o.add(g);for(let i=0;i<6;i++){const f=add(g,ext([[0,0],[.1,.35,.03,.95-i*.09],[-.1,.4,0,0]],.02,.012),gold,d*i*.03,0,-i*.015,0,0,-d*(.42+i*.27));f.scale.x=1.25}return g});
 const swirl=[...Array(18)].map((_,i)=>{const m=new T.Mesh(new T.OctahedronGeometry(.045),new T.MeshBasicMaterial({color:new T.Color('#ffd36a').multiplyScalar(1.6)}));o.add(m);return{m,a:i/18*TAU}});
 wave(v3(0,1.5,.4),CROWN,.26,'#ffe0a0',{r0:.3,r1:2.5});wave(v3(0,.08,.1),CROWN+.01,.24,'#ffb84a',{r1:2.5,rx:-Math.PI/2});sparks(90,v3(0,2.3,.2),CROWN,.32,{speed:4,up:1.2,color:'#ffd98a',flat:.9,size:1.1});dust(v3(0,.08,.2),CROWN,{n:14,size:.45,out:1.3,k:.35,color:'#ffd8a0'});
 for(const d of[-1,1]){confetti(60,v3(d*1.9,-.1,.5),v3(-d*.32,1,-.05),CROWN,C,{speed:13.5,spread:.32,size:1,life:.46});confetti(26,v3(d*1.9,-.1,.5),v3(-d*.44,1,-.05),CROWN+.1,C,{speed:11,spread:.36,size:.95})}
 for(const[x,y,t0]of[[-.3,2.75,.36],[.34,2.6,.5],[-.05,2.9,.64],[.42,2.3,.77]])glint(o,v3(x,y,.9),t0,.12,1.1,'#fff0c0');
 anim=t=>{const boom=hit(t,CROWN,.24),fall=inn(seg(t,.12,CROWN)),lit=ease(seg(t,.04,.2))*(1-ease(seg(t,OFF,.985))),full=ease(seg(t,CROWN-.06,CROWN+.04))*(1-ease(seg(t,OFF,.985))),party=seg(t,CROWN+.05,CROWN+.1)*(1-seg(t,OFF-.05,OFF)),beat=(t-CROWN)*TAU*7,j=party*Math.max(0,Math.sin(beat)),dip=hit(t,CROWN,.08),up=ease(seg(t,CROWN,CROWN+.07))*(1-ease(seg(t,OFF-.03,OFF+.05)));
  P.cm.color.copy(from).lerp(to,full);P.g.position.y=.05+j*.13;P.b.scale.set(S*(1+dip*.08-j*.02),S*(1-dip*.12+j*.04+Math.sin(t*TAU*6)*.006),S*(1+dip*.08-j*.02));P.g.rotation.y=-.22+Math.sin(t*TAU)*.1;P.b.rotation.z=Math.sin(beat*.5)*.035*party;P.head.rotation.set(-.26*ease(seg(t,.08,.16))*(1-ease(seg(t,CROWN-.02,CROWN+.03)))-.03,Math.sin(t*TAU*2)*.06*party,Math.sin(beat*.5+.5)*.05*party);
  P.legs.forEach((l,i)=>{l.rotation.x=(i?1:-1)*j*.35;l.position.y=.3+j*.03});P.arms.forEach((a,k)=>{const e=k?1:-1,w=Math.sin(beat*.5+k);a.rotation.set(-.1,0,e*mix(.42,1.95+w*.1,up));a.el.rotation.set(0,0,e*mix(.14,.6+w*.2,up))});
  /* coroana coboară din lumină și rămâne pe glugă cât sare */
  const lift=inn(seg(t,OFF,.985))*3.4,on=t>=CROWN&&t<OFF,Y=.05+S*(.93+.47+.52);crown.visible=t>.1&&t<.985;crown.position.set(0,(on?Y+j*.13-dip*.2+j*.06:mix(5,Y,fall)+lift),mix(.05,-.08,fall));crown.rotation.set(on?.05:.05,t*TAU*(on?0:1)+(on?0:0),on?P.b.rotation.z*1.4:0);
  wings.forEach((g,i)=>{const d=i?1:-1;g.visible=full>.02;g.scale.setScalar(Math.max(.001,back(full,1.4)*1.12));g.rotation.z=-d*(.02+Math.sin(beat*.5)*.05*party);g.rotation.y=d*(.25+Math.sin(beat)*.07*party);g.position.y=1.15+j*.13});
  swirl.forEach(({m,a},i)=>{const u=seg(t,.12,CROWN+.08),q=a+u*TAU*1.5,k=Math.sin(u*Math.PI);m.visible=k>.02;m.position.set(Math.cos(q)*mix(1.5,.75,u),.2+((i/18+u*1.4)%1)*2.2,Math.sin(q)*mix(1.1,.6,u));m.scale.setScalar(Math.max(.001,k));m.rotation.set(q,q,0)});
  beam.material.uniforms.k.value=lit*(.5-.26*full)+boom*.35;beam.visible=lit>.01;h.material.uniforms.k.value=lit*.1+full*.12+boom*.35;h.material.uniforms.t.value=0;lamp.position.set(cx,2.4,1.4);lamp.intensity=lit*3+boom*14;return boom*.4}}
