if(sc==='invite'){
 /* poarta castelului se ridică, prietenii vin pe rând cu un bilet de aur, iar biletul fiecăruia se face stea */
 const OPEN=.03,ENTER=[.31,.48,.65],GO=.29,FIN=.78,C=new T.Group();C.position.set(0,.05,-.1);o.add(C);
 const brick=(w,h,cols,rows)=>{const x=canvasTex(w,h,(c,W2,H2)=>{c.fillStyle='#745c42';c.fillRect(0,0,W2,H2);const bw=W2/cols,bh=H2/rows;for(let r=0;r<rows;r++)for(let k=-1;k<=cols;k++){const q=rnd(0,1);c.fillStyle=['#c2a67c','#b5986c','#cbb089','#a98c62'][q*4|0];c.fillRect((k+(r%2)/2)*bw+2,r*bh+2,bw-4,bh-4)}});x.wrapS=x.wrapT=T.RepeatWrapping;return x};
 const wallT=brick(512,512,6,12),towT=brick(1024,512,14,12);wallT.repeat.set(.8,.8);const stoneM=new T.MeshStandardMaterial({map:wallT,roughness:.88}),towM=new T.MeshStandardMaterial({map:towT,roughness:.88}),plain=std('#c0a478',.85),roof=std('#b8232a',.5,.05),lit=std('#ffc860',.4,0,1.15);
 /* zidul cu arcadă */
 const W3=.62,wall=shapeOf([[-W3,0],[W3,0],[W3,1.32],[-W3,1.32],[-W3,0]]),hole=new T.Path();hole.moveTo(-.38,0);hole.lineTo(-.38,.64);hole.absarc(0,.64,.38,Math.PI,0,true);hole.lineTo(.38,0);hole.lineTo(-.38,0);wall.holes.push(hole);
 add(C,solid(wall,.42,.012),stoneM,0,0,-.12);
 for(let i=0;i<=8;i++){const a=i/8*Math.PI;add(C,box(.13,.15,.08),plain,Math.cos(a)*.45,.64+Math.sin(a)*.45,.12,0,0,a)}for(const x of[-.45,.45])for(let i=0;i<4;i++)add(C,box(.13,.135,.08),plain,x,.08+i*.15,.12);add(C,ext(star5(.1,.045),.04,.012),std('#ffb52e',.35,.6,.35),0,1.17,.13);
 add(C,box(1.3,.07,.5),gold,0,1.34,-.12);for(let i=0;i<5;i++)add(C,box(.15,.19,.46),plain,-.46+i*.23,1.46,-.12);
 /* turnurile, cu acoperiș și steag */
 const pennants=[];for(const d of[-1,1]){const g=new T.Group();g.position.set(d*.86,0,-.06);C.add(g);add(g,cyl(.33,.37,1.72,40),towM,0,.86);add(g,cyl(.36,.42,.12,40),plain,0,.06);add(g,cyl(.43,.33,.14,40),plain,0,1.74);add(g,tor(.425,.022),gold,0,1.8,0,Math.PI/2);for(let i=0;i<10;i++){const a=i/10*TAU;add(g,box(.13,.17,.09),plain,Math.sin(a)*.38,1.89,Math.cos(a)*.38,0,a)}
  add(g,new T.ConeGeometry(.4,.78,40),roof,0,2.27);add(g,tor(.395,.022),gold,0,1.9,0,Math.PI/2);add(g,ball(.05),gold,0,2.68);add(g,cyl(.012,.012,.34,8),dgold,0,2.82);const p=add(g,ext([[0,0],[.34,-.09],[0,-.18],[0,0]],.008,.004),std(d<0?'#ffb52e':'#35c6da',.5),0,2.98,0);pennants.push(p);
  for(const y of[1.28,.62]){const w=add(g,ext([[-.06,0],[.06,0],[.06,.15],[0,.24,-.06,.15],[-.06,0]],.03,.006),lit,0,y,d<0?.35:.35);w.castShadow=false}}
 /* lumina din poartă și grilajul; ridicat, stă ascuns în zid */
 gl.localClippingEnabled=true;rim.position.set(cx,3.3,-1.9);const barM=dgold.clone();barM.clippingPlanes=[new T.Plane(v3(0,-1,0),1.36)];
 const glow=new T.Mesh(new T.PlaneGeometry(.9,1.15),new T.MeshBasicMaterial({color:'#ffd98a'}));glow.position.set(0,.55,-.36);C.add(glow);const gate=new T.Group();gate.position.z=-.1;C.add(gate);for(let i=0;i<6;i++){add(gate,cyl(.022,.022,1.08,8),barM,-.325+i*.13,.54);add(gate,new T.ConeGeometry(.035,.09,8),barM,-.325+i*.13,-.02,0,Math.PI)}for(let i=0;i<5;i++)add(gate,box(.8,.035,.03),barM,0,.16+i*.2,.012);
 const gl3=new T.PointLight('#ffcf7a',0,4.5,1.6);gl3.position.set(0,.6,.55);C.add(gl3);
 /* covorul din fața porții */
 add(C,box(.62,.012,.62),red,0,.005,.52);for(const x of[-.3,.3])add(C,box(.03,.018,.62),gold,x,.006,.52);
 /* prietenii: mantie, cap, glugă și biletul ținut sus */
 const skin=std('#f2c49a',.6),tkS=(()=>{const q=new T.Shape(),x=.21,y=.125,R=.035;q.moveTo(-x,-y);q.lineTo(x,-y);q.lineTo(x,-R);q.absarc(x,0,R,-Math.PI/2,Math.PI/2,true);q.lineTo(x,y);q.lineTo(-x,y);q.lineTo(-x,R);q.absarc(-x,0,R,Math.PI/2,-Math.PI/2,true);q.lineTo(-x,-y);return q})();
 const friends=[['#2f7de0',-1],['#e2388a',1],['#58c810',-1]].map(([c,d])=>{const g=new T.Group(),cl2=std(c,.5,.05);o.add(g);const b=new T.Group();g.add(b);const pr=[[0,0],[.235,0],[.225,.05],[.165,.28],[.1,.42],[0,.44]].map(p=>new T.Vector2(...p));add(b,new T.LatheGeometry(pr,30),cl2);add(b,tor(.225,.016),gold,0,.035,0,Math.PI/2);add(b,ball(.135),skin,0,.54,.02);
  add(b,new T.SphereGeometry(.165,28,18,0,TAU,0,Math.PI*.56),cl2,0,.555,-.022).rotation.x=-.32;add(b,new T.ConeGeometry(.085,.2,20),cl2,0,.73,-.08,-.5);add(b,tor(.1,.02),gold,0,.425,0,Math.PI/2);for(const x of[-.048,.048])add(b,ball(.019,8),std('#1c1014',.4),x,.55,.148);
  for(const x of[-1,1]){const a=add(b,cyl(.035,.045,.34,10),cl2,x*.17,.56,.05,0,0,-x*.25);a.position.y=.55;add(b,ball(.04,12),skin,x*.205,.73,.05)}
  const tk=new T.Group();tk.position.set(0,.86,.05);b.add(tk);add(tk,solid(tkS,.03,.012),std('#ffc24a',.25,.9,.35));add(tk,ext(star5(.07,.03),.02,.006),std('#fff0c0',.3,.2,.8),0,0,.03);return{g,b,tk,d}});
 /* stelele */
 const slot=[[-.44,1.98],[0,2.34],[.44,1.98]],starM=std('#ffbe34',.3,.7,.45),stars=slot.map(([x,y],i)=>{const g=new T.Group();o.add(g);add(g,ext(star5(i===1?.29:.235,i===1?.128:.104),.07,.03),starM);return{g,x,y}});
 ENTER.forEach((t0,i)=>{sparks(26,v3(0,.75,.35),t0,.2,{speed:1.7,up:1.1,color:'#ffd98a',size:.9});sparks(24,v3(slot[i][0],slot[i][1],.5),t0+.115,.2,{speed:1.7,up:.4,color:'#ffe08a',size:.9});wave(v3(slot[i][0],slot[i][1],.45),t0+.115,.16,'#ffdf9a',{r0:.1,r1:.6});glint(o,v3(slot[i][0]+.06,slot[i][1]+.08,.75),t0+.13,.12,.75)});
 for(const[x,y,c,t0]of[[-1.5,2.45,'#ff6ab0',FIN],[1.5,2.5,'#5ae0f0',FIN+.035],[0,2.8,'#ffd05a',FIN+.015]])sparks(58,v3(x,y,.1),t0,.24,{speed:2.1,up:.5,color:c,size:1.05,flat:.8});wave(v3(0,1.6,.6),FIN,.24,'#a8f0ff',{r1:2.1});
 const h=halo(v3(0,1.75,-.7),5,'#6adcea'),h2=halo(v3(0,2.05,.05),2.6,'#ffd070'),hop=(x,k)=>4*k*x*(1-x);
 anim=t=>{const open=out(seg(t,OPEN,OPEN+.1))*(1-inn(seg(t,.9,.975))),clang=hit(t,.975,.025),fin=hit(t,FIN,.22);
  C.scale.setScalar(1+fin*.025);C.rotation.y=Math.sin(t*TAU)*.035;gate.position.y=open*1.02;glow.material.color.set('#ffd98a').multiplyScalar(.1+open*1.05+ENTER.reduce((q,e)=>q+hit(t,e-.02,.12),0)*.5);gl3.intensity=open*1.5+ENTER.reduce((q,e)=>q+hit(t,e-.02,.14),0)*1.6;
  pennants.forEach((p,i)=>{p.rotation.y=Math.sin(t*TAU*3+i)*.35+(i?Math.PI-.3:.25);p.scale.x=1+Math.sin(t*TAU*4+i)*.06});
  friends.forEach(({g,b,tk,d},i)=>{const u=(t-(ENTER[i]-GO))/GO;g.visible=u>0&&u<1;if(!g.visible)return;
   const P=[[1.98,-.37,.62],[1.36,-.37,.86],[.62,.06,.84],[0,.06,.72]],k=u<.78?Math.min(2,Math.floor(u/.26)):3,q=k<3?cl((u-k*.26)/.26):cl((u-.78)/.22);let x,y,z,turn;
   if(k<3){const e=ease(q);x=mix(P[k][0],P[k+1][0],e)*d;z=mix(P[k][2],P[k+1][2],e);y=mix(P[k][1],P[k+1][1],e)+hop(q,k===1?.42:.3);turn=-d*mix(1.05,k===2?.2:.95,k===2?q:0)}else{x=0;y=.06+hop(q,.06);z=mix(.72,-.3,ease(q));turn=0}
   const pop=back(seg(u,0,.13),1.8),sq=k<3?Math.sin(q*Math.PI)*.16-(q<.12||q>.88?.1:0):0;g.position.set(x,y,z);g.rotation.y=k<3?turn:mix(-d*.2,Math.PI,ease(seg(q,0,.45)));g.scale.setScalar(Math.max(.001,pop*(k===3?mix(1.12,.86,q):1.12)));b.scale.set(1-sq*.55,1+sq,1-sq*.55);b.rotation.x=k<3?.1:0;tk.rotation.set(0,Math.sin(t*TAU*5+i)*.25,Math.sin(t*TAU*4+i*2)*.12);tk.visible=!(k===3&&q>.72)});
  stars.forEach(({g,x,y},i)=>{const f=seg(t,ENTER[i]-.045,ENTER[i]+.115),gone=inn(seg(t,.9,.975));g.visible=f>0&&gone<1;if(!g.visible)return;const e=ease(f),land=hit(t,ENTER[i]+.115,.1);g.position.set(mix(0,x,e),mix(.98,y,e)+hop(f,.34)+(f>=1?Math.sin(t*TAU*2+i*1.6)*.025:0)+gone*.5,mix(.35,.5,e));g.rotation.set(0,e*TAU*2+(f>=1?Math.sin(t*TAU+i)*.25:0)+ease(seg(t,FIN,FIN+.14))*TAU,(i-1)*-.16*e);g.scale.setScalar(Math.max(.001,mix(.35,1,out(f))*(1+land*.35+fin*.28)*(1-gone)))});
  starM.emissive=new T.Color('#ffb020');starM.emissiveIntensity=.4+fin*.9+ENTER.reduce((q,e)=>q+hit(t,e+.115,.12),0)*.4;
  const n=ENTER.reduce((q,e)=>q+seg(t,e+.08,e+.13),0)/3*(1-seg(t,.9,.975));h.material.uniforms.k.value=.24+open*.12+fin*.9;h.material.uniforms.t.value=t;h2.material.uniforms.k.value=n*.22+fin*.45;h2.material.uniforms.t.value=-t;return fin*.5+clang*.1+ENTER.reduce((q,e)=>q+hit(t,e,.1),0)*.08}}
