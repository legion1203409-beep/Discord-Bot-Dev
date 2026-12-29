if(sc==='staff'){
 /* săbiile se depărtează și se lovesc; coroana sare, se învârte și cade la loc; lumina trece peste scut */
 const HIT=.36,LAND=.6,sw=[-1,1].map(d=>{const w=sword();w.scale.setScalar(1.3);o.add(w);return w});
 const sh=shield(red);sh.position.y=1.26;o.add(sh);add(sh,ext(star5(.42,.18),.05,.03),gold,0,-.02,.18);
 const c=new T.Group();o.add(c);add(c,cyl(.4,.37,.16,48,1),gold);for(let i=0;i<8;i++){const a=i/8*TAU;add(c,new T.ConeGeometry(.105,.36,4),gold,Math.sin(a)*.37,.22,Math.cos(a)*.37,0,a);add(c,ball(.05),std(i%2?'#ff3a2a':'#4ab0ff',.15,.1,.9),Math.sin(a)*.37,.42,Math.cos(a)*.37)}add(c,tor(.4,.03),dgold,0,-.07,0,Math.PI/2);add(c,ball(.3),red,0,.02);
 sparks(90,v3(0,1.5,.3),HIT,.36,{speed:3.9,up:1.1,color:'#ffcf6a'});sparks(26,v3(0,2.26,.1),LAND,.24,{speed:1.6,up:.5,color:'#ffe9a8',size:.8});wave(v3(0,1.4,.3),HIT,.24,'#ffd27a',{r1:1.9});
 const h=halo(v3(0,1.6,-.55),4.4,'#ffc45a');
 anim=t=>{const open=ease(seg(t,.1,.27))*(1-inn(seg(t,.29,HIT))),rec=hit(t,HIT,.16);
  sw.forEach((w,i)=>{const d=i?1:-1;w.rotation.z=-d*(.74-open*1.36+rec*.06);w.position.set(-d*(.96+open*.12),.42+open*.06,i?-.2:-.13)});
  const jump=t<HIT?0:t<LAND?Math.sin(seg(t,HIT,LAND)*Math.PI):Math.abs(Math.sin(seg(t,LAND,LAND+.12)*Math.PI))*.12*(1-seg(t,LAND,LAND+.12));
  c.position.y=2.27+jump*.5;c.rotation.y=.18+ease(seg(t,HIT,LAND))*TAU;c.rotation.z=Math.sin(seg(t,HIT,LAND)*TAU)*.16;
  const land=hit(t,LAND,.12);sh.position.y=1.26-land*.035;sh.position.z=rec*.12;sh.rotation.y=Math.sin(t*TAU)*.1;sh.scale.setScalar(.9+rec*.045);sh.gleam(seg(t,.68,.92));
  h.material.uniforms.k.value=.25+hit(t,HIT,.3)*1.3+land*.35;h.material.uniforms.t.value=t;return hit(t,HIT,.2)+land*.3}}
if(sc==='partnership'){
 /* scuturile se depărtează, se ciocnesc, iar inelele cad și se prind */
 const HIT=.34,LOCK=.58,a=shield(red),b=shield(blue,steel);a.scale.setScalar(.92);b.scale.setScalar(.92);o.add(a,b);add(a,ext(star5(.36,.15),.05,.03),gold,0,.05,.18);
 add(b,solid((()=>{const m=new T.Shape();m.absarc(0,0,.34,.6,TAU-.6,false);m.absarc(.17,0,.265,TAU-.86,.86,true);return m})(),.05,.02),steel,-.03,.06,.18);
 const r1=add(o,tor(.36,.075),gold),r2=add(o,tor(.36,.075),steel);
 for(const d of[-1,1]){const p=new T.Group();p.position.set(d*1.12,0,-.42);p.rotation.z=-d*.13;add(p,cyl(.04,.04,3.1),wood,0,1.45);add(p,new T.ConeGeometry(.09,.26,12),d<0?gold:steel,0,3.1);o.add(p)}
 sparks(46,v3(0,1.5,.35),HIT,.34,{speed:3.2,up:1,color:'#ff9a4a'});sparks(46,v3(0,1.5,.35),HIT,.34,{speed:3.2,up:1,color:'#6ab4ff'});sparks(30,v3(0,.66,.75),LOCK,.24,{speed:1.8,up:.6,color:'#ffe6a0',size:.85});wave(v3(0,1.5,.4),HIT,.22,'#9cc8ff',{r1:2});wave(v3(0,.66,.8),LOCK,.2,'#ffe0a0',{r1:.95});
 const h=halo(v3(0,1.5,-.6),4.4,'#5aa0ff');
 anim=t=>{const open=ease(seg(t,.08,.24))*(1-inn(seg(t,.26,HIT))),rec=hit(t,HIT,.18);
  a.position.set(-.6-open*.42-rec*.05,1.42+open*.05,-open*.1);b.position.set(.6+open*.42+rec*.05,1.42+open*.05,-open*.1);a.rotation.set(0,.3+open*.35+Math.sin(t*TAU)*.03,open*.13);b.rotation.set(0,-.3-open*.35-Math.sin(t*TAU)*.03,-open*.13);
  a.gleam(seg(t,.68,.86));b.gleam(seg(t,.76,.96));
  const up=ease(seg(t,.06,.24)),fall=inn(seg(t,.42,LOCK)),fly=up*(1-fall),bounce=Math.abs(Math.sin(seg(t,LOCK,LOCK+.14)*Math.PI))*.05*(1-seg(t,LOCK,LOCK+.14));
  r1.position.set(-.2-fly*.26,.66+fly*1.62+bounce,.62);r2.position.set(.22+fly*.26,.66+fly*1.62+bounce,.62);const sp=ease(seg(t,.06,LOCK))*TAU;r1.rotation.set(0,.5+sp,0);r2.rotation.set(0,-.75-sp,0);
  const lock=hit(t,LOCK,.16);h.material.uniforms.k.value=.22+hit(t,HIT,.3)*1.4+lock*.4;h.material.uniforms.t.value=t;return hit(t,HIT,.22)+lock*.25}}
if(sc==='help_report'){
 /* flacăra scade, apoi izbucnește; licurici urcă în spirală; scrisorile tresar */
 const HIT=.4,g=new T.Group();g.position.y=BIG?2.6:2.32;g.scale.setScalar(BIG?1.12:.98);o.add(g);const L=new T.Group();L.position.y=-1.24;g.add(L);
 add(L,cyl(.52,.6,.16,6),dgold,0,-.86);add(L,cyl(.47,.47,.08,6),gold,0,-.74);for(let i=0;i<6;i++){const a=i/6*TAU+Math.PI/6;add(L,cyl(.035,.035,1.12,8),gold,Math.sin(a)*.44,-.16,Math.cos(a)*.44)}
 const glass=add(L,cyl(.44,.44,1.08,6),new T.MeshPhysicalMaterial({color:'#ffe9c0',transparent:true,opacity:.09,roughness:.08,envMap:env,side:2,depthWrite:false}),0,-.16);glass.castShadow=false;
 add(L,new T.ConeGeometry(.66,.44,6),dgold,0,.62);add(L,cyl(.52,.52,.07,6),gold,0,.42);add(L,ball(.1),gold,0,.88);add(L,tor(.24,.03),gold,0,1.1);
 const fl=flame([[.2,.8,'#ff4a0c',.85],[.13,.56,'#ff9a2a',.8],[.065,.34,'#ffe69a',.9]],22);fl.forEach(m=>{m.position.y=-.68;L.add(m)});const l=new T.PointLight('#ffb050',12,7,1.6);l.position.set(0,1.3,.1);o.add(l);
 const mails=[[-.98,.35,.25,.8],[1.02,.4,-.3,.72]].map(([x,z,r,sc2])=>{const q=new T.Group();q.position.set(x,.34,z);q.scale.setScalar(sc2);q.rotation.set(-.12,r,0);add(q,box(.9,.62,.1),paper);add(q,ext([[-.45,.31],[0,-.06],[.45,.31],[-.45,.31]],.02,.008),std('#d9bd85',.85),0,0,.065);add(q,cyl(.11,.11,.05,20),wax,0,-.03,.1,Math.PI/2);q.userData={y:.34,r};o.add(q);return q});
 /* licuricii */
 const N=54,fly=Array.from({length:N},(_,i)=>({p:i/N,n:1,a:rnd(0,TAU),r:rnd(.75,1.25),k:rnd(.012,.026),g:i%3===0})),mk=c=>{const im=new T.InstancedMesh(ball(1,8),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(2.6)}),N);im.frustumCulled=false;o.add(im);return im},f1=mk('#ffd27a'),f2=mk('#6affb8'),M=new T.Matrix4();
 effects.push(t=>fly.forEach((e,i)=>{const p=(e.p+t*e.n)%1,an=e.a+p*TAU*1.5,w=e.r*(1-.25*p)*(1+hit(t,HIT,.35)*.3),k=Math.sin(p*Math.PI)*e.k*(1+hit(t,HIT,.35)*.8);M.makeScale(k,k,k).setPosition(Math.cos(an)*w,.1+p*2.9,Math.sin(an)*w*.8);const Z=new T.Matrix4().makeScale(0,0,0);f1.setMatrixAt(i,e.g?Z:M);f2.setMatrixAt(i,e.g?M:Z);f1.instanceMatrix.needsUpdate=f2.instanceMatrix.needsUpdate=true}));
 sparks(44,v3(0,1.5,.3),HIT,.36,{speed:2.4,up:1.6,color:'#ffc45a'});wave(v3(0,1.25,.5),HIT,.26,'#7affc4',{r1:1.8});const h=halo(v3(0,1.25,-.6),4.4,'#ffc86a');
 anim=t=>{const low=ease(seg(t,.14,.32))*(1-out(seg(t,.36,.46))),up=hit(t,.38,.42);
  g.rotation.z=Math.sin(t*TAU)*.075;g.rotation.y=Math.sin(t*TAU+.8)*.16;
  fl.forEach((m,i)=>m.scale.set((1-low*.45)*(1+up*.35)*(1+Math.sin(t*TAU*3+i)*.05),(1-low*.6)*(1+up*.55)*(1+Math.sin(t*TAU*4+i*2)*.08),(1-low*.45)*(1+up*.35)));
  l.intensity=(12+Math.sin(t*TAU*4)*1.5)*(1-low*.7)*(1+up*2.2);mails.forEach((q,i)=>{const j=Math.sin(seg(t,HIT+i*.03,HIT+.2+i*.03)*Math.PI);q.position.y=q.userData.y+j*.2;q.rotation.z=(i?-1:1)*j*.16});
  h.material.uniforms.k.value=(.42-low*.3)+hit(t,HIT,.42)*1.1;h.material.uniforms.t.value=t;return hit(t,HIT,.26)*.75-low*.12}}
if(sc==='appeal'){
 /* balanța se înclină într-o parte și în alta, se oprește dreaptă, iar ciocanul lovește */
 const HIT=.66;add(o,cyl(.5,.62,.13,40),dgold,0,.13);add(o,cyl(.36,.46,.1,40),gold,0,.24);const post=[[0.0,0],[.15,0],[.09,.2],[.07,.9],[.12,1],[.06,1.12],[.055,2],[.12,2.1],[.05,2.2],[0,2.26]].map(p=>new T.Vector2(...p));add(o,new T.LatheGeometry(post,32),gold,0,.28);
 const starM=std(K[0],.25,.2,1.2),st=add(o,ext(star5(.2,.09),.05,.02),starM,0,2.74,0);
 const beam=new T.Group();beam.position.y=2.3;o.add(beam);add(beam,ext([[-1.12,.02],[-.5,.14,0,.02],[.5,.14,1.12,.02],[1.12,-.04],[.5,.04,0,-.08],[-.5,.04,-1.12,-.04],[-1.12,.02]],.06,.02),gold);add(beam,cyl(.13,.13,.16,24),dgold,0,.02,0,Math.PI/2);
 const pans=[-1,1].map(d=>{const p=new T.Group();o.add(p);for(let i=0;i<3;i++){const a=i/3*TAU+.4,x=Math.sin(a)*.4,z=Math.cos(a)*.4;const c=add(p,cyl(.012,.012,Math.hypot(1.02,.4),6),dgold,x/2,-.51,z/2);c.quaternion.setFromUnitVectors(v3(0,1,0),v3(-x,1.02,-z).normalize())}add(p,new T.SphereGeometry(.44,32,14,0,TAU,Math.PI*.62,Math.PI*.38).scale(1,.75,1),std('#d89a3c',.3,1),0,-.82).material.side=2;add(p,tor(.41,.022),gold,0,-1.02,0,Math.PI/2);return p});
 add(pans[0],box(.4,.28,.05),paper,0,-.92,0,-.5,.3);add(pans[0],cyl(.07,.07,.04,16),wax,.01,-.89,.06,1.07);const gem=add(pans[1],new T.OctahedronGeometry(.19),std(K[0],.15,.1,1.1),0,-.9);
 const gv=new T.Group();gv.position.set(1.3,-.3,.95);gv.scale.setScalar(1.08);o.add(gv);add(gv,cyl(.26,.3,.12,28),wood,0,.02,0);add(gv,cyl(.262,.262,.03,28),gold,0,.06,0);const arm=new T.Group();arm.position.set(.72,.2,.42);gv.add(arm);const head=new T.Group();head.position.set(-.72,.03,-.42);arm.add(head);const ax=Math.atan2(.42,.72);
 const hd=new T.Group();hd.rotation.y=ax;head.add(hd);add(hd,cyl(.15,.15,.46,24),wood,0,0,0,Math.PI/2);for(const z of[-.2,.2])add(hd,cyl(.162,.162,.05,24),gold,0,0,z,Math.PI/2);const hl=add(arm,cyl(.036,.046,.84,12),wood,-.36,.02,-.21);hl.quaternion.setFromUnitVectors(v3(0,1,0),v3(-.72,.0,-.42).normalize());
 sparks(48,v3(1.3,-.12,.95),HIT,.26,{speed:2.6,up:1.1,color:'#ffd27a'});wave(v3(1.3,-.2,.95),HIT,.2,'#ffdca0',{r1:1.15,rx:-Math.PI/2});wave(v3(0,2.74,.1),HIT+.02,.26,'#c8a0ff',{r1:1.5});sparks(40,v3(0,2.74,.1),HIT+.02,.3,{speed:2,up:.5,color:'#c89aff',size:.9});
 const h=halo(v3(0,2.5,-.6),4.2,'#a86aff'),axis=v3(-.42,0,.72).normalize();
 anim=t=>{const sway=ease(seg(t,.04,.16))*(1-ease(seg(t,.2,.36)))*.27-ease(seg(t,.2,.36))*(1-ease(seg(t,.4,.5)))*.27+Math.sin(seg(t,.42,.66)*TAU*1.5)*.055*(1-seg(t,.42,.66));
  beam.rotation.z=sway;pans.forEach((p,i)=>{const d=i?1:-1;p.position.set(Math.cos(sway)*1.1*d,2.3+Math.sin(sway)*1.1*d,0);p.rotation.z=-sway*.4});gem.rotation.y=t*TAU;
  const lift=ease(seg(t,.42,.58))*(1-inn(seg(t,.6,HIT)))+Math.sin(seg(t,HIT,HIT+.1)*Math.PI)*.08;arm.quaternion.setFromAxisAngle(axis,-lift*1.05);
  const b=hit(t,HIT,.3);st.scale.setScalar(1+b*.55);st.rotation.y=ease(seg(t,HIT,.96))*TAU;starM.emissiveIntensity=.9+b*4;h.material.uniforms.k.value=.22+b*1.35;h.material.uniforms.t.value=t;return hit(t,HIT,.22)*.85}}
if(sc==='general'){
 /* biletul de aur intră în plic, clapa se închide, sigiliul bate, apoi plicul se deschide iar */
 const SEAL=.36,POP=.62,g=new T.Group();o.add(g);const fold=std('#d6b87e',.85),fold2=std('#e4c88e',.85),inside=std('#8a3a22',.9);
 add(g,box(2.05,1.36,.04),paper,0,0,-.09);add(g,box(1.98,1.28,.01),inside,0,0,-.062);
 add(g,ext([[-1.02,-.68],[-.02,.02],[-1.02,.68],[-1.02,-.68]],.02,.01),fold,0,0,.07);add(g,ext([[1.02,-.68],[.02,.02],[1.02,.68],[1.02,-.68]],.02,.01),fold,0,0,.07);add(g,ext([[-1.02,-.68],[0,.12],[1.02,-.68],[-1.02,-.68]],.02,.01),fold2,0,0,.1);
 const flap=new T.Group();flap.position.set(0,.67,.09);g.add(flap);add(flap,ext([[-1.02,0],[0,-.86],[1.02,0],[-1.02,0]],.03,.014),fold2,0,0,.05);
 const w=new T.Group();w.position.set(0,-.8,.11);flap.add(w);const b=[];for(let i=0;i<=26;i++){const a=i/26*TAU,r=.285+(i%26?Math.sin(i*2.3)*.022:0);b.push([Math.cos(a)*r,Math.sin(a)*r])}add(w,ext(b,.05,.03),wax);add(w,tor(.2,.022),std('#d8343a',.3),0,0,.06);add(w,ext(star5(.15,.065),.02,.014),std('#e2474a',.3),0,0,.07);
 /* biletul */
 const tk=new T.Group();g.add(tk);const sh=(W2,H2,R)=>{const q=new T.Shape(),x=W2/2,y=H2/2;q.moveTo(-x,-y);q.lineTo(x,-y);q.lineTo(x,-R);q.absarc(x,0,R,-Math.PI/2,Math.PI/2,true);q.lineTo(x,y);q.lineTo(-x,y);q.lineTo(-x,R);q.absarc(-x,0,R,Math.PI/2,-Math.PI/2,true);q.lineTo(-x,-y);return q};
 add(tk,solid(sh(1.62,.94,.13),.03,.014),gold);add(tk,solid(sh(1.46,.78,.11),.02,.004),std('#e6c98c',.7),0,0,.022);add(tk,ext(star5(.23,.1),.03,.014),gold,0,.05,.045);for(const[x,y,l]of[[0,-.26,.62],[-.5,.05,.2],[.5,.05,.2],[-.5,-.05,.2],[.5,-.05,.2]])add(tk,box(l,.035,.02),dgold,x,y,.04);const shine=gleam(sh(1.62,.94,.13),tk,.075);
 for(const[x,y,z,r]of[[-1.3,.18,.35,.5],[1.34,.2,.3,-.45]]){const q=new T.Group();q.position.set(x,y,z);q.rotation.set(0,r,0);add(q,cyl(.16,.16,.86,24),paper,0,0,0,0,0,Math.PI/2);for(const d of[-.43,.43])add(q,cyl(.18,.18,.05,24),gold,d,0,0,0,0,Math.PI/2);add(q,cyl(.168,.168,.12,24),wax,0,0,0,0,0,Math.PI/2);o.add(q)}
 sparks(34,v3(0,1.15,.45),SEAL,.22,{speed:2,up:.4,color:'#ff7a4a'});sparks(30,v3(0,1.2,.45),POP,.3,{speed:2.4,up:.6,color:'#ff3a2a',size:1.3});sparks(74,v3(0,1.8,.3),POP,.36,{speed:3.1,up:1.7,color:'#ffd27a'});wave(v3(0,1.7,.4),POP,.24,'#ffcf8a',{r1:1.95});
 const h=halo(v3(0,2.05,-.5),4.6,'#ffb85a');
 anim=t=>{const inz=ease(seg(t,.08,.22)),shut=ease(seg(t,.22,SEAL-.04)),open=out(seg(t,POP,POP+.12)),rise=back(seg(t,POP+.06,POP+.26),1.7);
  const flapOpen=t<SEAL?1-shut:open,up=t<POP?1-inz:rise,shake=Math.sin(seg(t,.44,POP)*TAU*4)*seg(t,.44,POP)*(t<POP?1:0);
  g.position.y=(BIG?1.32:1.2)+Math.sin(t*TAU)*.03+hit(t,POP,.12)*.06;g.rotation.set(-.05,Math.sin(t*TAU)*.13,shake*.05);g.scale.setScalar(1+Math.abs(shake)*.03-hit(t,SEAL,.1)*.03);
  flap.rotation.x=-flapOpen*Math.PI*1.07;flap.position.z=mix(.09,-.03,flapOpen);w.visible=t>SEAL-.07&&t<POP;const st=inn(seg(t,SEAL-.07,SEAL));w.position.z=mix(1.5,.11,st);w.scale.setScalar(mix(1.7,1,st));tk.position.set(0,mix(-.12,1,up),.0);tk.rotation.z=Math.sin(t*TAU)*.03*up;tk.rotation.y=Math.sin(t*TAU+1)*.12*up;shine(seg(t,.885,.995));
  const leak=seg(t,.46,POP)*(t<POP?1:0);h.material.uniforms.k.value=.1+up*.3+leak*.35+hit(t,POP,.3)*1.2;h.material.uniforms.t.value=t;return hit(t,POP,.24)+hit(t,SEAL,.1)*.2}}
