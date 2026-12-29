const n=(i,t,e)=>i===1?t:`${Number.isFinite(i)?i:"…"} ${i>0&&(i%100>=20||i%100===0)?"de ":""}${e}`,o=i=>n(i,"un prieten","prieteni"),s=i=>n(i,"un punct","puncte"),p="#1fb8cc",l={scene:"invite",title:"Invită prieteni"},u="Cum stau?",$="🔒 Linkul îl vezi doar tu.",c=i=>`> ⭐ Primești **${s(i.rewardPoints)}** pentru fiecare care se verifică în **${n(i.verificationHours,"o oră","ore")}**`,a=i=>i.dailyInviteLimit===1?"unul":n(i.dailyInviteLimit,"","linkuri");function m(i,t=e=>`<@&${e}>`){const e=i.milestones.filter(r=>r.roleId);return[`### 📜 Cum merge
> 🔗 Apeși butonul și primești linkul tău
> 📨 Îl trimiți prietenilor
${c(i)}`,`### 🎟️ Linkul tău
> ⏳ Ține **${n(i.maxAgeDays,"o zi","zile")}**
> 👥 Merge pentru **${o(i.maxUses)}**
> 🔁 Poți face **${a(i)} pe zi**`,...e.length?[`### 🏅 Rolurile pe care le câștigi
${e.map(r=>`> **${o(r.requiredInvites)}** ➜ ${t(r.roleId)}`).join(`
`)}`]:[]]}const d=(i,t,e)=>({title:"🎟️ Invitația ta e gata!",body:`### ${t}
Copiază linkul și trimite-l prietenilor tăi.`,blocks:[`> ⏳ Expiră ${e}
> 👥 Merge pentru **${o(i.maxUses)}**
${c(i)}`],foot:`🔒 Doar tu vezi linkul. Poți face ${a(i)} pe zi.`});export{u as R,$ as a,l as b,p as c,d,n as h,m as r};
