// Resolve published street limits using shared OpenStreetMap intersection nodes.
async function resolvePavement(rows){
 const norm=s=>s.toLowerCase().replace(/\./g,'').replace(/\b(st|ave|rd|pl|ln|dr|pkwy|blvd|cir|ct)\b/g,x=>({st:'street',ave:'avenue',rd:'road',pl:'place',ln:'lane',dr:'drive',pkwy:'parkway',blvd:'boulevard',cir:'circle',ct:'court'}[x])).replace(/\s+/g,' ').trim();
 const names=[...new Set(rows.flatMap(r=>[r.street,r.from,r.to]).filter(s=>!['Dead End','Route Measure 0'].includes(s)).map(norm))];
 const pattern='^('+names.join('|')+')$';
 const query='[out:json][timeout:60];way["highway"]["name"~"'+pattern+'",i](38.79,-77.13,39.00,-76.90);out geom;';
 let data;
 for(const host of ['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter']){
 try{const r=await fetch(host+'?data='+encodeURIComponent(query),{signal:AbortSignal.timeout(85000)});if(!r.ok)throw Error(r.status);data=await r.json();if(!Array.isArray(data.elements))throw Error('Invalid response');break}catch(e){data=null}
 }
 if(!data)throw Error('Street geometry service unavailable');
 const by=new Map();for(const w of data.elements){if(!w.nodes||!w.geometry||!w.tags?.name)continue;const k=norm(w.tags.name);if(!by.has(k))by.set(k,[]);by.get(k).push(w)}
 const features=[];
 for(const r of rows){
 const ways=by.get(norm(r.street))||[],a=by.get(norm(r.from))||[],b=by.get(norm(r.to))||[];
 const graph=new Map(),coords=new Map();
 for(const w of ways){w.nodes.forEach((n,i)=>{coords.set(n,[w.geometry[i].lon,w.geometry[i].lat]);if(!graph.has(n))graph.set(n,new Set());if(i){graph.get(n).add(w.nodes[i-1]);graph.get(w.nodes[i-1]).add(n)}})}
 const intersections=ws=>[...new Set(ws.flatMap(w=>w.nodes))].filter(n=>graph.has(n));
 const starts=intersections(a),ends=new Set(intersections(b));if(!starts.length||!ends.size)continue;
 const dist=new Map(),prev=new Map(),pending=new Set(graph.keys());starts.forEach(n=>dist.set(n,0));let end;
 while(pending.size){let u,best=Infinity;for(const n of pending){const v=dist.get(n)??Infinity;if(v<best){best=v;u=n}}if(u===undefined)break;pending.delete(u);if(ends.has(u)&&best>0){end=u;break}for(const v of graph.get(u)){if(!pending.has(v))continue;const p=coords.get(u),q=coords.get(v),d=best+Math.hypot((p[0]-q[0])*.78,p[1]-q[1]);if(d<(dist.get(v)??Infinity)){dist.set(v,d);prev.set(v,u)}}}
 if(end===undefined)continue;const path=[];for(let n=end;n!==undefined;n=prev.get(n))path.unshift(coords.get(n));if(path.length<2)continue;
 features.push({type:'Feature',geometry:{type:'LineString',coordinates:path},properties:{verified:false,matched:true,description:r.street+' from '+r.from+' to '+r.to+' • Ward '+r.ward+' • DDOT scheduled Nov 13–27, 2026. Automatically matched to OpenStreetMap; not independently verified or proof of completed work.'}})
 }
 return features;
}