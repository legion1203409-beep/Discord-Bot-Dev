/* ---------- jocul „Lumânarea”: lumânarea se topește cu fiecare greșeală; -0 întreagă … -5 un ciot, -6 stinsă, -gata ghicit ---------- */
if(sc==='lumanare'){
 const step=kind.split('-')[1],won=step==='gata',n=won?1:+step,dead=n===6,lit=dead?0:1,dim=[1,.95,.88,.8,.7,.58,.2][n],TALLS=[1.72,1.42,1.12,.84,.58,.32,.22],H=TALLS[n],R=.4;
 rimK=.12+.4*dim;key.position.set(cx-3.4,6.4,7.4);key.target.position.set(cx,1,.2);key.intensity=(dead?34:46+34*dim);side.intensity=0;rayMat.uniforms.a.value.multiplyScalar(dead?.12:won?1:.25+.5*dim);
 flags.forEach((f,i)=>{f.parent.position.set(cx+(i?5.5:-5.5),3.1,-1.98)});torches[0].l.parent.visible=false;torches[0].l.intensity=0;
 /* masa, cartea și călimara */
 add(o,new RoundedBoxGeometry(12.6,.34,2.3,3,.04),std('#4a2817',.55,.05),0,-.42,.45);for(const y of[-.28,-.55])add(o,box(12.7,.035,.04),gold,0,y,1.61);
 /* sfeșnicul */
 const G=new T.Group();G.position.set(0,-.25,.35);o.add(G);
 add(G,new T.LatheGeometry([[0,0],[.98,0],[1.02,.05],[.98,.1],[.72,.13],[.58,.2],[.3,.25],[.22,.34],[.3,.42],[.52,.48],[.6,.54],[.6,.6],[.52,.6],[.47,.55],[0,.55]].map(p=>new T.Vector2(...p)),64),gold);
 add(G,tor(.86,.03),dgold,0,.13,0,Math.PI/2);for(let i=0;i<10;i++){const a=i/10*TAU;add(G,ball(.045),std(i%2?'#ff3a2a':'#4ab0ff',.15,.1,.7),Math.cos(a)*.86,.15,Math.sin(a)*.86)}
 add(G,tor(.2,.045),gold,1.06,.28,0);
 /* ceara: trunchi cu marginea topită, dâre care curg și balta din farfurie */
 const waxM=new T.MeshPhysicalMaterial({color:'#f3e2bf',roughness:.42,sheen:.4,emissive:'#ff9a3a',emissiveIntensity:lit*.07}),C=new T.Group();C.position.y=.55;G.add(C);
 {const g=new T.CylinderGeometry(R,R*1.04,H,72,24),p=g.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),a=Math.atan2(z,x),top=cl((y/H+.5)*1.0),w=1+.035*Math.sin(a*3+y*2.2)+.02*Math.sin(a*7+1);const lip=y>H/2-.001?(.05*Math.sin(a*2+.6)+.035*Math.sin(a*5))*Math.min(1,Math.hypot(x,z)/R):0;p.setXYZ(i,x*w,y+lip,z*w)}g.computeVertexNormals();add(C,g,waxM,0,H/2)}
 const pool=add(C,cyl(R*.8,R*.8,.03,48),new T.MeshPhysicalMaterial({color:'#ffd38a',roughness:.08,emissive:'#ff8a2a',emissiveIntensity:lit*.55}),0,H-.005);
 for(let i=0;i<9+n*2;i++){const a=i*2.399+.7,L=Math.min(H*.98,.22+((i*37)%10)/10*(.35+n*.12)),r=.045+((i*13)%5)*.007;const c=add(C,new T.CapsuleGeometry(r,L,6,14),waxM,Math.cos(a)*(R+.012),H-L/2-.02,Math.sin(a)*(R+.012));add(C,ball(r*1.35,16),waxM,c.position.x*1.02,H-L-.02,c.position.z*1.02)}
 for(let i=0;i<n*4;i++){const a=i*2.1+.4,q=.42+((i*7)%6)*.028,b=add(C,ball(.09+((i*5)%4)*.02,18),waxM,Math.cos(a)*q,-.0,Math.sin(a)*q);b.scale.y=.42}
 const wickTop=v3(0,H+.17,0),wick=std('#1a1210',.9);add(C,new T.TubeGeometry(new T.CatmullRomCurve3([v3(0,H-.05,0),v3(.012,H+.07,0),v3(.03,H+.17,.01)]),12,.017,8),wick);
 const emb=add(C,ball(.026,12),std('#ff4a18',.5,0,dead?3:1.2),.03,H+.17,.01);
 /* flacăra */
 const F=lit?flame([[.17,.86,'#ff5a10',.72],[.115,.6,'#ffa02c',.85],[.06,.36,'#fff0b8',1]],28):[];F.forEach(m=>{m.position.set(.02,H+.1,0);m.scale.setScalar(1);C.add(m)});
 const flameL=new T.PointLight('#ffb35a',lit*(won?24:18)*dim,11,1.5);flameL.position.set(cx,H+1.15,.75);s.add(flameL);const near=new T.PointLight('#ff9a40',lit*3.4,2.6,1.4);near.position.set(cx,H+.9,1.2);s.add(near);
 const h=halo(v3(0,H+.75,-.35),4.6,'#ff9a3a');
 /* plăcuțele cu litere, care plutesc de o parte și de alta */
 const tileTex=(ch,on)=>canvasTex(256,256,(c,w)=>{const g=c.createRadialGradient(w/2,w*.4,20,w/2,w/2,w*.75);g.addColorStop(0,on?'#ffe9b4':'#e6cd98');g.addColorStop(1,on?'#e0a546':'#a87f49');c.fillStyle=g;c.fillRect(0,0,w,w);c.strokeStyle='rgba(74,40,14,.75)';c.lineWidth=9;c.strokeRect(17,17,w-34,w-34);c.fillStyle='#4a1510';c.font='700 158px Georgia,serif';c.textAlign='center';c.textBaseline='middle';c.fillText(ch,w/2,w/2+8)});
 const TL=[['A',-4.35,1.95,.1],['?',-3.3,.95,.75],['Ș',-2.3,2.2,-.15],['R',-1.55,1.1,.55],['Ă',1.6,1.2,.5],['?',2.4,2.3,-.2],['E',3.35,1,.75],['Î',4.35,2.05,.05]].map(([ch,x,y,z],i)=>{const m=new T.Mesh(new RoundedBoxGeometry(.74,.74,.2,4,.06),[0,1,2,3,4,5].map(k=>k===4?new T.MeshStandardMaterial({map:tileTex(ch,won),roughness:.5}):std(won?'#c98a30':'#8a6236',.55,won?.7:0)));m.castShadow=true;m.position.set(x,y,z);o.add(m);return{m,x,y,z,i,q:ch==='?'}});
 /* fumul de după stingere: fâșii moi care urcă în buclă */
 const puff=()=>new T.Mesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({uniforms:{k:{value:0}},transparent:true,depthWrite:false,vertexShader:'varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec2 v;uniform float k;void main(){float d=length(v);gl_FragColor=vec4(vec3(.62,.6,.68),pow(max(0.,1.-d),1.7)*k);}'})),SM=dead?[...Array(26)].map((_,i)=>{const m=puff();m.renderOrder=5;C.add(m);return{m,p:i/26}}):[];
 if(won){const Cc=['#ffcf4a','#ff5a3a','#fff0c8','#ffb84a','#7ad0ff'];for(const d of[-1,1])confetti(70,v3(d*4.4,-.1,.7),v3(-d*.42,1,-.05),.12,Cc,{speed:13,spread:.36,size:1.15,life:.6});sparks(80,v3(0,H+1,.4),.12,.4,{speed:4.2,up:1.4,color:'#ffd98a',flat:.9,size:1.1});wave(v3(0,H+.9,.2),.12,.32,'#ffd98a',{r0:.3,r1:3.4});for(const[x,y,t0]of[[-3.3,1.4,.3],[-1.5,1.6,.45],[2.4,2.7,.58],[3.4,1.5,.72]])glint(o,v3(x,y,1.1),t0,.13,1.2,'#fff0c0')}
 anim=t=>{const a=t*TAU,boom=won?hit(t,.12,.3):0,fl=lit*(1+Math.sin(a*3)*.05+Math.sin(a*5+1)*.04)*(n===5?.78+.2*Math.sin(a*4)*Math.sin(a*2):1);
  F.forEach((m,i)=>{m.scale.set((1+Math.sin(a*3+i)*.07)*(n===5?.72:1)*(won?1.25:1),(1+Math.sin(a*4+i*1.7)*.1)*fl*(won?1.3:1),1);m.rotation.z=Math.sin(a*2+i*.5)*.07+Math.sin(a*3)*.03;m.rotation.x=.04});
  flameL.intensity=(won?24:18)*dim*fl+boom*20;flameL.position.x=cx+Math.sin(a*3)*.05;near.intensity=3.4*fl;h.material.uniforms.k.value=lit*(.34*dim+(won?.2:0))*fl+boom*.4;h.material.uniforms.t.value=0;emb.material.emissiveIntensity=dead?2.4+Math.sin(a*2)*1.3:1.2;pool.material.emissiveIntensity=lit*.55*fl;
  TL.forEach(({m,x,y,z,i,q})=>{const j=won?Math.max(0,Math.sin((t*3+i*.13)*TAU))*.16:0;if(dead){m.position.set(x,.0+(i%2)*.02-.02,z*.7+.35);m.rotation.set(-1.25,(i%3-1)*.28,(i%2?1:-1)*.2)}else{m.position.set(x,y+Math.sin(a+i*1.3)*.07+j,z);m.rotation.set(Math.sin(a+i)*.07,Math.sin(a+i*.8)*.22+(x>0?-.14:.14),Math.sin(a+i*2)*.05+(q?Math.sin(a*2)*.06:0))}});
  SM.forEach(({m,p})=>{const u=(p+t)%1,w=Math.sin(u*7+t*0)*.16*u;m.position.set(.03+w+Math.sin(u*13)*.05*u,H+.2+u*2.1,.05);m.scale.setScalar(.09+u*.62);m.material.uniforms.k.value=.34*(1-u)**1.2*Math.min(1,u*14)});
  return boom*.35}}
