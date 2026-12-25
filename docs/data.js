'use strict';

const source = {
  capital: 'https://dpr.dc.gov/page/construction-updates',
  roadways: 'https://projects.ddot.dc.gov/',
  infrastructure: 'https://www.dcwater.com/projects',
  requests: 'https://opendata.dc.gov/datasets/9e20d724fddb4b47bc361c45dec3dd93',
  pavement: 'https://pavedc.ddot.dc.gov/',
  weekly: 'https://ddot.dc.gov/page/weekly-construction-update-homepage',
  dpr: 'https://dpr.dc.gov/page/construction-updates',
  metro: 'https://www.wmata.com/initiatives/plans-and-projects.html'
};
const gis = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/';
const capitalApi = 'https://services.arcgis.com/neT9SoYxizqTHZPH/arcgis/rest/services/Public_view_of_All_Projects/FeatureServer/0/query';
const dprApi = gis + 'DCGIS_DATA/Recreation_WebMercator/MapServer/0/query';
const pavementApi = gis + 'DDOT/PTP/FeatureServer/3/query';
// The rolling 90-day source covers the recent window across calendar years.
const requestsApi = gis + 'DCGIS_DATA/ServiceRequests/FeatureServer/13/query';
const dataBase = new URL('.', document.currentScript.src);
const now = new Date();
const todayInDC = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const monthKey = value => value ? new Date(value).toISOString().slice(0,7) : '';
const date = value => value ? new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value)) : '';
const number = value => Number(value).toLocaleString('en-US');
const get = async url => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(new URL(url,dataBase), {signal:controller.signal});
    if (!response.ok) throw Error('Data source unavailable');
    const data = await response.json();
    if (data.error) throw Error(data.error.message);
    return data;
  } finally {
    clearTimeout(timeout);
  }
};
const query = (url, params) => get(url+'?'+new URLSearchParams(params));
const geo = (url, params) => query(url,{f:'geojson',outSR:4326,...params});
const prop = f => f.properties;
const last30 = "ADDDATE >= CURRENT_TIMESTAMP - INTERVAL '30' DAY";
const fieldList = 'OBJECTID,SERVICEREQUESTID,STREETADDRESS,SERVICECODEDESCRIPTION,ORGANIZATIONACRONYM,ADDDATE,SERVICEDUEDATE,RESOLUTIONDATE,SERVICEORDERSTATUS,WARD';
const statsQuery = {f:'json',returnGeometry:'false',where:last30,groupByFieldsForStatistics:'WARD,SERVICEORDERSTATUS',outStatistics:JSON.stringify([{statisticType:'count',onStatisticField:'OBJECTID',outStatisticFieldName:'TOTAL'}])};
const roadwayProjects = "ProjectName IN ('Local Roadway Paving Restoration','Federal Aid Pavement Restoration','NHS - Federal Aid Pavement Restoration - NHPP Streets')";
const maintenanceTypes = {
  'Local Sidewalk Restoration Citywide':'sidewalk',
  'Local Sidewalk Restoration Citywide Maintenance':'sidewalk',
  'Citywide Alley Restoration':'alley',
  'Thermoplastic Pavement Markings':'pavement marking'
};
const pavingWhere = "ProjectIdentifier = 'PAVING_PLAN_2026' AND "+roadwayProjects;
const pavementFields = 'ObjectID,ProjectName,ProjectStatus,RouteName,FromStreet,ToStreet,EstimatedStartDate,EstimatedCompletionDate,ActualCompletionDate,ActualStartDate,Ward,BudgetYear';
async function livePaving(where) {
  const records=[];
  for(let offset=0;;offset+=1000) {
    const data=await geo(pavementApi,{where,outFields:pavementFields,orderByFields:'ObjectID',geometryPrecision:6,resultOffset:offset,resultRecordCount:1000});
    records.push(...data.features);
    if(data.features.length<1000) return records;
  }
}
async function loadPaving(where, file) {
  try { return {records:await livePaving(where),fallback:false}; }
  catch { return {records:(await get(file)).features,fallback:true}; }
}
const noticeKey = f => {
  const p=prop(f);
  return p.ObjectID != null ? 'pavedc:'+p.ObjectID :
    'notice:'+ [p.RouteName,p.FromStreet,p.ToStreet,p.Ward].map(v=>String(v||'').trim().toUpperCase()).join('|');
};
async function loadWeeklyPaving(includeHistory=false) {
  const current=await get('weekly-paving.json?v=20261225').catch(()=>null);
  const archive=includeHistory ? await get('weekly-paving-archive.json?v=20261225').catch(()=>[]) : [];
  const notices=new Map([current,...archive].filter(Boolean).map(d=>[d.fromDate+'|'+d.through,d]));
  return [...notices.values()].filter(d=>includeHistory || (todayInDC>=d.fromDate && todayInDC<=d.through)).flatMap(data=>data.features.map(f=>{
    const p=prop(f);
    return {...f,properties:{
      ObjectID:p.ObjectID,RouteName:p.RouteName,FromStreet:p.FromStreet,ToStreet:p.ToStreet,Ward:p.Ward,
      ProjectName:'Roadway restoration in DDOT’s weekly update',
      notice:{fromDate:data.fromDate,through:data.through}
    }};
  }));
}
const dprFields = 'OBJECTID,PROJECT,ADDRESS,WARD,CURRENT_STATUS,TOTAL_BUDGET,CONSTRUCTION_START,CONSTRUCTION_FINAL,FUNDING_SOURCE_PROJECT,GIS_LAST_MOD_DTTM';
const monthFormat = new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
function dprDate(raw) {
  const value=String(raw || '').trim();
  if (!/^\d{8}$/.test(value)) return null;
  const iso=value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6);
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}
function dprMilestone(raw,title) {
  const exact=dprDate(raw);
  if (exact) return {through:exact,period:monthFormat.format(new Date(exact)),title:date(Date.parse(exact))+' · '+title};
  const season=String(raw || '').match(/^(Spring|Summer|Fall) (\d{4})$/i);
  if (season) {
    const ending={spring:'06-30',summer:'09-30',fall:'12-31'}[season[1].toLowerCase()];
    return {through:season[2]+'-'+ending,period:raw,title};
  }
  const fiscal=String(raw || '').match(/^FY(\d{2})$/i);
  return fiscal ? {through:'20'+fiscal[1]+'-09-30',period:'FY 20'+fiscal[1],title} : null;
}
function dprProject(f) {
  const p=prop(f);
  const reference=dprApi+'?'+new URLSearchParams({where:'OBJECTID='+p.OBJECTID,outFields:dprFields,returnGeometry:'false',f:'pjson'});
  const funds={
    'Capital':'Capital budget','Capital and Congressional':'Capital budget and congressional funding',
    'Capital and LWCF':'Capital budget and Land and Water Conservation Fund','FEMA Grant':'FEMA grant'
  };
  const schedule=(value)=>dprDate(value)?date(Date.parse(dprDate(value))):value || 'To be announced';
  const funding=funds[p.FUNDING_SOURCE_PROJECT] || (p.FUNDING_SOURCE_PROJECT==='TBD'?'':p.FUNDING_SOURCE_PROJECT);
  return {...f,properties:{
    OBJECTID:'dpr-'+p.OBJECTID,ProjectID:p.PROJECT,Project_Status:p.CURRENT_STATUS==='Predesign'?'Planning':p.CURRENT_STATUS,
    Ward:p.WARD,Project_Group:'DPR · '+p.ADDRESS,URL:source.dpr,reference:funding?'':reference,
    cost:Number(p.TOTAL_BUDGET)>0?'$'+number(p.TOTAL_BUDGET)+' (DPR published budget)':'',
    funding,fundingReference:funding?reference:'',
    current:'DPR lists a construction start of '+schedule(p.CONSTRUCTION_START)+' and a finish of '+schedule(p.CONSTRUCTION_FINAL)+'.',
    EditDate:p.GIS_LAST_MOD_DTTM,
    milestones:[dprMilestone(p.CONSTRUCTION_START,'Published construction start'),dprMilestone(p.CONSTRUCTION_FINAL,'Published construction finish')].filter(Boolean)
  }};
}
async function loadDpr() {
  try {
    const data=await geo(dprApi,{where:"CURRENT_STATUS IN ('Construction','Design','Predesign','Permitting','Close-out')",outFields:dprFields,geometryPrecision:6,orderByFields:'OBJECTID'});
    return {records:data.features.map(dprProject),fallback:false};
  } catch {
    try {
      return {records:(await get('dpr-projects.json')).features.map(dprProject),fallback:true};
    } catch {
      return {records:[],fallback:true};
    }
  }
}
const withCategory = (f,category) => ({...f,properties:{...prop(f),category}});
const infrastructureTypes = [['bridge','Bridges'],['drinking-water','Drinking water'],['wastewater','Wastewater']];
function classifyRoadway(f) {
  const {ProjectID:name,Project_Group:group}=prop(f);
  const bridge=/\bbridges?\b/i.test(name) &&
    (group==='Bridge & Highway Project' || /approach bridges/i.test(name)) &&
    name!=='11th Street Bridge Park';
  return bridge ? {...f,properties:{...prop(f),category:'infrastructure',infrastructureType:'bridge'}} : withCategory(f,'roadways');
}
async function loadRoadways() {
  try {
    const data=await geo(capitalApi,{where:"(Public_YN IS NULL OR Public_YN <> 'Yes') AND (Project_Status IS NULL OR Project_Status NOT IN ('Previously Completed','Recently Completed'))",outFields:'OBJECTID,ProjectID,URL,Project_Group,Project_Status,Ward,EditDate,EditDate_1',orderByFields:'OBJECTID'});
    return {records:data.features,fallback:false};
  } catch {
    return {records:(await get('capital.json')).features,fallback:true};
  }
}
async function loadCapital(scope='all') {
  const empty={records:[],fallback:false};
  const [notes,community,dpr,roadways,wards,infrastructure]=await Promise.all([
    get('project-notes.json?v=20261225').catch(()=>({})),get('community-projects.json?v=20261225').catch(()=>({features:[]})),
    scope==='all' || scope==='capital'?loadDpr():empty,
    scope==='capital'?empty:loadRoadways(),get('wards.json').catch(()=>({features:[]})),
    scope==='all' || scope==='infrastructure'?get('infrastructure-projects.json'):{features:[]}
  ]);
  const records=roadways.records.filter(f=>prop(f).ProjectID?.trim()).map(classifyRoadway).map(f=>{
    const p=prop(f), note=notes[p.ProjectID];
    if (note?.phase && Math.max(p.EditDate || 0,p.EditDate_1 || 0)<Date.parse(note.phaseVerified)+86400000) p.Project_Status=note.phase;
    return f;
  })
    .filter(f=>scope==='all' || prop(f).category===scope);
  // The parks project has a manually sourced DGS budget and newsletter entry.
  const townCenter=community.features.find(f=>prop(f).ProjectID==='Southwest Town Center Parks renovation');
  const parks=dpr.records.filter(f=>prop(f).ProjectID?.trim() && (!townCenter || prop(f).ProjectID!=='Southwest Town Center Park'));
  records.push(...parks.map(f=>{
    const project=withCategory(f,'capital');
    const p=prop(project);
    const note=notes[p.ProjectID];
    if (note?.phase && (p.EditDate || 0)<Date.parse(note.phaseVerified)+86400000) p.Project_Status=note.phase;
    return project;
  }));
  records.push(...community.features.map(f=>withCategory(f,prop(f).category || 'capital')).filter(f=>scope==='all' || prop(f).category===scope));
  records.push(...infrastructure.features.map(f=>withCategory(f,'infrastructure')));
  const rank={Construction:0,Ongoing:1,Design:2,Permitting:3,Planning:4,Paused:5};
  records.sort((a,b)=>(rank[prop(a).Project_Status]??5)-(rank[prop(b).Project_Status]??5)
    || Number(Boolean(notes[prop(b).ProjectID]))-Number(Boolean(notes[prop(a).ProjectID]))
    || String(prop(a).ProjectID).localeCompare(prop(b).ProjectID));
  return {records,notes,wards:wards.features,fallback:roadways.fallback || dpr.fallback};
}
async function loadFunding(projectsPromise=loadCapital(), metroPromise=get('metro.json?v=3')) {
  const [projects,metro]=await Promise.all([projectsPromise,metroPromise]);
  const records=[...projects.records,...metro.features.map(f=>withCategory(f,'metro'))].filter(f=>{
    const {cost,funding}=projectRecord(f,projects.notes);
    return cost || funding;
  });
  records.sort((a,b)=>Number(Boolean(projectRecord(b,projects.notes).funding))-Number(Boolean(projectRecord(a,projects.notes).funding))
    || projectName(a).localeCompare(projectName(b)));
  return {...projects,records};
}
function timelineEntry(f, kind, milestone) {
  return {...f,properties:{...prop(f),timeline:{kind,schedule:'dated',...milestone}}};
}
async function loadTimeline(projectsPromise=loadCapital(), metroPromise=get('metro.json?v=3'), includePlans=true) {
  const [year,month]=todayInDC.split('-').map(Number);
  const fiscalYear=year+Number(month>=10);
  const planned='BudgetYear >= '+fiscalYear+' AND ActualStartDate IS NULL AND ActualCompletionDate IS NULL AND ProjectStatus = 2';
  const pavingPlan=roadwayProjects+' AND '+planned;
  const maintenanceNames=[...Object.keys(maintenanceTypes),'Local Sidewalk Restoration Citywide '];
  const maintenancePlan="ProjectName IN ("+maintenanceNames.map(name=>"'"+name+"'").join(',')+
    ") AND "+planned+' AND BudgetYear <= '+(fiscalYear+1)+" AND (Description IS NULL OR UPPER(Description) NOT LIKE '%HOLD%')";
  const emptyPlan={records:[],fallback:false};
  const [capital,metro,paving,maintenance,weekly]=await Promise.all([
    projectsPromise,metroPromise,includePlans?loadPaving(pavingPlan,'future-paving.json'):emptyPlan,
    includePlans?loadPaving(maintenancePlan,'future-maintenance.json'):emptyPlan,loadWeeklyPaving()
  ]);
  const records=[];
  const unscheduled={schedule:'undated',period:'Timing to be announced',through:'9999-12-31',title:'No upcoming date published'};
  const add=(f,kind,milestones)=>{
    const remaining=(milestones || []).filter(item=>item.through>=todayInDC);
    const phase=prop(f).Project_Status || prop(f).status;
    if (!remaining.length && ['Planning','Design','Permitting'].includes(phase)) {
      remaining.push(unscheduled);
    }
    records.push(...remaining.map(item=>timelineEntry(f,kind,item)));
  };
  capital.records.forEach(f=>add(f,prop(f).category,capital.notes[prop(f).ProjectID]?.milestones || prop(f).milestones));
  metro.features.forEach(f=>add(f,'metro',prop(f).milestones));
  const noticeIds=new Set(weekly.filter(f=>prop(f).ObjectID!=null).map(f=>prop(f).ObjectID));
  weekly.forEach(f=>{
    const notice=prop(f).notice;
    const start=Date.parse(notice.fromDate), end=Date.parse(notice.through);
    add(f,'pavement',[{through:notice.through,period:monthFormat.format(new Date(start)),title:date(start)+' to '+date(end)+' · Weather permitting'}]);
  });
  [...paving.records,...maintenance.records].filter(f=>prop(f).BudgetYear>=fiscalYear && !noticeIds.has(prop(f).ObjectID)).forEach(f=>{
    const p=prop(f);
    const work=maintenanceTypes[p.ProjectName.trim()] || 'paving';
    records.push(timelineEntry(f,'pavement',{
      schedule:'fiscal',period:'FY '+p.BudgetYear+' '+work+' plan',through:p.BudgetYear+'-09-30',
      title:work==='paving'?'Planned roadway work':'Planned '+work+' work'
    }));
  });
  records.sort((a,b)=>prop(a).timeline.through.localeCompare(prop(b).timeline.through)
    || prop(a).timeline.period.localeCompare(prop(b).timeline.period)
    || String(prop(a).RouteName || prop(a).ProjectID || prop(a).name).localeCompare(String(prop(b).RouteName || prop(b).ProjectID || prop(b).name)));
  return {...capital,records,fallback:capital.fallback || paving.fallback || maintenance.fallback};
}

const projectName = f => String(prop(f).ProjectID || prop(f).name || prop(f).RouteName || '');
const projectRecord = (f,notes) => prop(f).ProjectID ? {...prop(f),...notes[prop(f).ProjectID]} : prop(f);
function projectPhase(f) {
  const p=prop(f);
  const phase = p.Project_Status || p.SERVICEORDERSTATUS || p.status || 'Unspecified';
  return /^substantial(?:ly)? complet(?:e|ion)$/i.test(phase) ? 'Substantial completion' : phase;
}
function pavingPhase(p) {
  if (p.ActualCompletionDate) return 'Completed';
  if (p.ActualStartDate) return 'Underway';
  return p.notice || p.timeline?.schedule==='fiscal' || p.EstimatedCompletionDate || p.EstimatedStartDate ? 'Estimated' : 'Undated';
}
async function loadRequestOverview() {
  const data=await query(requestsApi,statsQuery);
  if (!Array.isArray(data.features) || data.exceededTransferLimit) throw Error('Incomplete 311 overview');
  return data.features.map(({attributes:a})=>({...a,TOTAL:Number(a.TOTAL ?? a.total ?? 0)}));
}
function summarizeRequests(rows) {
  const total=rows.reduce((sum,r)=>sum+r.TOTAL,0);
  const closed=rows.filter(r=>r.SERVICEORDERSTATUS==='Closed').reduce((sum,r)=>sum+r.TOTAL,0);
  const open=rows.filter(r=>r.SERVICEORDERSTATUS==='Open').reduce((sum,r)=>sum+r.TOTAL,0);
  return {total,closed,open,other:total-open-closed};
}

async function loadCurrentPaving() {
  const [paving,weekly]=await Promise.all([loadPaving(pavingWhere,'pavement.json'),loadWeeklyPaving(true)]);
  const result=paving;
  const byId=new Map(result.records.map(f=>[noticeKey(f),f]));
  weekly.forEach(f=>{
    const key=noticeKey(f), existing=byId.get(key);
    if (existing) {
      prop(existing).notices=[...(prop(existing).notices || (prop(existing).notice?[prop(existing).notice]:[])),prop(f).notice];
      prop(existing).notice=prop(existing).notices.at(-1);
      if (!prop(existing).Ward && prop(f).Ward) prop(existing).Ward=prop(f).Ward;
    }
    else { result.records.push(f); byId.set(key,f); }
  });
  const recent=f=>prop(f).ActualCompletionDate || prop(f).ActualStartDate || Date.parse(prop(f).notice?.fromDate) || 0;
  result.records.sort((a,b)=>recent(b)-recent(a));
  return result;
}
