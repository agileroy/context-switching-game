/* Cœur du jeu « Une chose à la fois » : données et calculs sans DOM, testés par tests/core.test.mjs.
   Chargé avant le script de la page ; tout est exposé sur globalThis.CS. */
(() => {
const P=[
  {k:'A',name:'Lettres',c:'var(--a)',v:'ABCDEFGHIJ'.split('')},
  {k:'B',name:'Nombres',c:'var(--b)',v:['1','2','3','4','5','6','7','8','9','10']},
  {k:'C',name:'Romains',c:'var(--c)',v:['I','II','III','IV','V','VI','VII','VIII','IX','X']}
];
const R=[
  {name:'Multitâche',rule:"Avancez sur les trois projets en même temps, une case de chacun à tour de rôle : A, 1, I, puis B, 2, II, et ainsi de suite.",row:true,ping:false},
  {name:'Focus',rule:"Un seul projet à la fois. Terminez tout le projet A, puis tout le B, puis tout le C.",row:false,ping:false},
  {name:'Focus interrompu',rule:"Même règle que la manche 2, un projet à la fois. Mais des collègues vont vous écrire, et vous devez leur répondre avant de reprendre.",row:false,ping:true}
];
const fmt=ms=>(ms/1000).toFixed(1).replace('.',',')+' s';
const num=n=>Number.isInteger(n)?String(n):n.toFixed(1).replace('.',',');
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
const med=a=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const fcode=c=>c.length>4?c.slice(0,4)+'-'+c.slice(4):c;
const ncode=s=>String(s).toUpperCase().replace(/[^A-Z0-9]/g,'');
function seq(r){const s=[];if(R[r].row){for(let i=0;i<10;i++)for(let p=0;p<3;p++)s.push([p,i])}else{for(let p=0;p<3;p++)for(let i=0;i<10;i++)s.push([p,i])}return s}
const withLead=rs=>rs.map(r=>({...r,lead:avg(r.done)}));
// Saisie d'une case : 'ok' (bonne valeur), 'error' (mauvaise, ou Entrée sur une valeur incomplète), 'wait' (début de la bonne valeur)
const judge=(typed,expected,enter)=>{const v=String(typed).trim().toUpperCase();if(!v)return 'wait';if(v===expected)return 'ok';return enter||!expected.startsWith(v)?'error':'wait'};
// Joueurs qui ont fini les trois manches, à partir des joueurs de la salle
const finishedPlayers=players=>{const ps=players||{};return Object.keys(ps).map(uid=>{const p=ps[uid],r=p.res||{};return {uid,name:p.name,round:p.round||0,r:[r[0],r[1],r[2]]}}).filter(p=>p.round>=3&&p.r.every(x=>x&&x.done))};
// Statistiques d'équipe : médianes par manche, a = client A livré plus tôt en focus, s = ralentis par les interruptions, d = écart médian manche 3 - manche 2
const teamStats=list=>({
  st:[0,1,2].map(k=>({total:med(list.map(p=>p.r[k].total)),lead:med(list.map(p=>avg(p.r[k].done))),err:med(list.map(p=>p.r[k].err||0)),pings:med(list.map(p=>p.r[k].pings||0)),pingMs:med(list.map(p=>p.r[k].pingMs||0)),done:[0,1,2].map(j=>med(list.map(p=>p.r[k].done[j])))})),
  a:list.filter(p=>p.r[1].done[0]<p.r[0].done[0]).length,
  s:list.filter(p=>p.r[2].total>p.r[1].total).length,
  d:med(list.map(p=>p.r[2].total-p.r[1].total))
});
// Synthèse de l'équipe à coller (compte rendu, canal d'équipe) : médianes des participants qui ont fini les trois manches
const teamSummary=(list,all=list.length)=>{
  const n=list.length;if(!n)return '';
  const {st,a,s,d}=teamStats(list);
  return [`Une chose à la fois · résultats de l'équipe (${n} participant${n>1?'s':''}${all>n?` sur ${all}`:''}, médianes)`,
    ...st.map((x,k)=>`Manche ${k+1} (${R[k].name}) : ${fmt(x.total)} au total, client A livré à ${fmt(x.done[0])}, délai moyen d'un client ${fmt(x.lead)}, ${num(x.err)} erreur${x.err>1?'s':''}`+(k===2?`, ${num(x.pings)} message${x.pings>1?'s':''} traité${x.pings>1?'s':''}`:'')),
    `${a} sur ${n} ${a>1?'ont':'a'} livré le client A plus tôt en focus ; ${s} sur ${n} ${s>1?'ont été ralentis':'a été ralenti'} par les interruptions (${d>=0?'+':'−'}${fmt(Math.abs(d))} en médiane).`].join('\n');
};
// Expiration : une salle s'efface 30 jours après sa création (règles du dépôt wip-limit-game, section csRooms).
// À partir des dates de création des salles de l'appareil (null : salle disparue) : drop = à effacer, forget = à oublier.
const TTL=30*24*3600*1000;
const expiredRooms=(createdAt,now)=>{const drop=[],forget=[];for(const [c,at] of Object.entries(createdAt||{})){if(at===null)forget.push(c);else if(at<now-TTL){drop.push(c);forget.push(c)}}return {drop,forget}};
globalThis.CS={TTL,expiredRooms,teamSummary,P,R,fmt,num,avg,med,esc,fcode,ncode,seq,withLead,judge,finishedPlayers,teamStats};
})();
