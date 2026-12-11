'use strict';

const $ = id => document.getElementById(id);
const source = {
  capital: 'https://projects.ddot.dc.gov/',
  requests: 'https://opendata.dc.gov/datasets/9e20d724fddb4b47bc361c45dec3dd93',
  pavement: 'https://pavedc.ddot.dc.gov/',
  metro: 'https://www.wmata.com/initiatives/plans-and-projects.html'
};
const gis = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/';
const capitalApi = 'https://services.arcgis.com/neT9SoYxizqTHZPH/arcgis/rest/services/Public_view_of_All_Projects/FeatureServer/0/query';
const pavementApi = gis + 'DDOT/PTP/FeatureServer/3/query';
const requestsApi = gis + 'DCGIS_DATA/ServiceRequests/FeatureServer/';
const views = {
  capital: ['Capital projects', '▦', 'Explore DDOT transportation projects by location and phase.'],
  requests: ['311 requests', '◉', 'See 30 days of service requests across DC. Select a ward or zoom in to see individual records.'],
  pavement: ['Pavement repairs', '≋', 'See roadway segments in DDOT’s published 2026 PaveDC plan by estimated or actual completion month.'],
  metro: ['Metro', '▣', 'Explore selected WMATA capital improvements in the District.']
};
const colors = {Construction:'#10634f', Design:'#35649a', Planning:'#885e19', Paused:'#a14537', Closed:'#10634f', Open:'#a14537', Completed:'#10634f', Estimated:'#885e19', Other:'#626d77', Metro:'#694895'};
const map = L.map('map', {scrollWheelZoom:false, zoomSnap:0.5, minZoom:10, maxZoom:18});
const dc = [[38.791,-77.129],[38.998,-76.900]];
const basemapSource = 'https://opendata.dc.gov/';
const basemapPane = map.createPane('dcBasemap');
basemapPane.style.zIndex = '250';
const basemapRenderer = L.svg({pane:'dcBasemap'});
const streetLabelsPane = map.createPane('streetLabels');
streetLabelsPane.style.zIndex = '450';
streetLabelsPane.setAttribute('aria-hidden', 'true');
const streetLabelLayer = L.layerGroup().addTo(map);
const layer = L.layerGroup().addTo(map);
const dialog = $('dialog');
let view = 'capital', page = 60, transition = 0, requestUpdate = 0, timer, pauseMap = false;
let features = [], visible = [], wardFeatures = [], requestStats = [], detailByName = {}, snapshot = false;
let streetLabels = [];
const filters = {text:'', status:'', ward:'', month:'all'};
const now = new Date();
const monthKey = value => value ? new Date(value).toISOString().slice(0,7) : '';
const date = value => value ? new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value)) : '';
const number = value => Number(value).toLocaleString('en-US');
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link = (url,label) => /^https:\/\//i.test(url || '') ? '<a target="_blank" rel="noopener" href="'+safe(url)+'">'+safe(label)+'</a>' : '';
const get = async url => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {signal:controller.signal});
    if (!response.ok) throw Error('Data source unavailable');
    const data = await response.json();
    if (data.error) throw Error(data.error.message);
    return data;
  } finally {
    clearTimeout(timeout);
  }
};
async function loadBasemap() {
  const status = $('map-status');
  const styles = {
    district:{color:'#94a79e',weight:1.5,fillColor:'#f5f5ef',fillOpacity:1},
    water:{stroke:false,fillColor:'#aacbd5',fillOpacity:1},
    park:{stroke:false,fillColor:'#cddfc6',fillOpacity:.85},
    street:{color:'#b8c0b8',weight:1,opacity:.7},
    arterial:{color:'#9d9179',weight:1.5,opacity:.9},
    highway:{color:'#be9660',weight:2.4,opacity:.95}
  };
  try {
    const data = await get('dc-basemap.json');
    L.geoJSON(data, {
      renderer:basemapRenderer,
      style:f=>({...styles[f.properties.kind],interactive:Boolean(f.properties.name)}),
      onEachFeature:(f, shape)=>{
        if (f.properties.name) shape.bindTooltip(safe(f.properties.name), {sticky:true});
      }
    }).addTo(map);
    map.attributionControl.addAttribution(link(basemapSource,'DC Open Data'));
    status.hidden = true;
  } catch {
    status.querySelector('span').textContent='The street map could not load. Project locations may still appear.';
  }
}
function drawStreetLabels() {
  streetLabelLayer.clearLayers();
  const zoom = map.getZoom();
  const bounds = map.getBounds();
  const size = map.getSize();
  const occupied = [];
  for (const [name, lat, lng, angle, minimumZoom] of streetLabels) {
    if (zoom < minimumZoom || !bounds.contains([lat, lng])) continue;
    const point = map.latLngToContainerPoint([lat, lng]);
    const width = Math.ceil(name.length * 7.5) + 12;
    const height = 22;
    const radians = angle * Math.PI / 180;
    const halfWidth = (width * Math.abs(Math.cos(radians)) + height * Math.abs(Math.sin(radians))) / 2;
    const halfHeight = (width * Math.abs(Math.sin(radians)) + height * Math.abs(Math.cos(radians))) / 2;
    if (point.x - halfWidth < 10 || point.y - halfHeight < 10 ||
        point.x + halfWidth > size.x - 10 || point.y + halfHeight > size.y - 26) continue;
    const overlaps = occupied.some(other => (
      Math.abs(other.point.x - point.x) < other.halfWidth + halfWidth &&
      Math.abs(other.point.y - point.y) < other.halfHeight + halfHeight
    ) || (other.name === name && point.distanceTo(other.point) < 200));
    if (overlaps) continue;
    occupied.push({name, point, halfWidth, halfHeight});
    const icon = L.divIcon({
      className:'street-label',
      html:'<span style="transform:rotate('+angle+'deg)">'+safe(name)+'</span>',
      iconSize:[width, height]
    });
    L.marker([lat, lng], {icon,pane:'streetLabels',interactive:false,keyboard:false}).addTo(streetLabelLayer);
  }
}
const query = (url, params) => get(url+'?'+new URLSearchParams(params));
const geo = (url, params) => query(url,{f:'geojson',outSR:4326,...params});
const prop = f => f.properties;
const wardName = value => value && (/^\d+$/.test(value) ? 'Ward '+value : value);
const wardMatch = (value, wanted) => !wanted || (String(value).match(/\d+/g)||[]).includes(wanted);
function name(f) {
  const p = prop(f);
  return view==='capital' ? p.ProjectID : view==='requests' ? p.SERVICECODEDESCRIPTION || 'Service request' : view==='pavement' ? p.RouteName || p.ProjectName : p.name;
}
function status(f) {
  const p = prop(f);
  if (view==='pavement') return p.ActualCompletionDate ? 'Completed' : p.EstimatedCompletionDate || p.EstimatedStartDate ? 'Estimated' : 'Undated';
  return (p.Project_Status || p.SERVICEORDERSTATUS || p.status || 'Unspecified');
}
function color(f) { return view==='metro' ? colors.Metro : colors[status(f)] || colors.Other; }
function subtitle(f) {
  const p = prop(f);
  if (view==='requests') return [p.STREETADDRESS, date(p.ADDDATE)].filter(Boolean).join(' · ');
  if (view==='pavement') return [p.FromStreet && p.ToStreet ? p.FromStreet+' to '+p.ToStreet : wardName(p.Ward),date(p.ActualCompletionDate || p.EstimatedCompletionDate || p.EstimatedStartDate)].filter(Boolean).join(' · ');
  return [wardName(p.Ward),p.Project_Group].filter(Boolean).join(' · ');
}
function reset() { map.fitBounds(dc,{padding:[10,10],animate:false}); }
reset();
loadBasemap();
get('dc-street-labels.json').then(data => {
  streetLabels = data;
  drawStreetLabels();
}).catch(() => { /* The street map can still render without labels. */ });
map.on('moveend', drawStreetLabels);
$('reset').onclick = reset;
const icons = Object.entries(views).map(([key,[label,icon]]) => '<button type="button" data-view="'+key+'"><span class="tab-icon" aria-hidden="true">'+icon+'</span>'+label+'</button>');
$('tabs').innerHTML = icons.join('');
$('tabs').onclick = event => {
  const button = event.target.closest('[data-view]');
  if (button) switchView(button.dataset.view);
};
function showDialog(html) {
  $('dialog-content').innerHTML = html;
  if (!dialog.open) dialog.showModal();
}
function showSources() {
  showDialog('<h2>Coverage and sources</h2><ul>'+
    '<li>'+link(source.capital,'DDOT Projects and Programs')+' supplies public transportation project boundaries and phases. Costs, schedule milestones, and documented delays appear where verified on agency pages. This inventory covers the DDOT map feed.</li>'+
    '<li>'+link(source.requests,'DC Open Data 311')+' supplies recent public requests and resolution dates. Counts include unmapped records. Individual results show the newest 500 matches within the selected area.</li>'+
    '<li>'+link(source.pavement,'DDOT PaveDC')+' supplies the 2026 roadway plan. The monthly filter uses actual completion, then estimated completion, then estimated start when a completion date is missing. The plan can contain dates outside 2026.</li>'+
    '<li>'+link(source.metro,'WMATA Plans and Projects')+' and program pages supply selected DC Metro investments. Metro notes are a December 2026 snapshot.</li></ul>'+
    '<p>Capital and pavement refresh from agency feeds when a view opens, with a December 2026 snapshot available if a feed fails. Project boundaries and Metro pins are approximate.</p>');
}
$('sources').onclick = $('footer-sources').onclick = showSources;
function setLegend(items) {
  $('legend').innerHTML = items.map(([label,c]) => '<span class="key"><i style="--dot:'+c+'"></i>'+safe(label)+'</span>').join('');
}
function options(values,first,selected) {
  return '<option value="">'+first+'</option>'+values.map(([value,label]) => '<option value="'+safe(value)+'"'+(selected===value?' selected':'')+'>'+safe(label)+'</option>').join('');
}
function makeFilters() {
  const wards = Array.from({length:8},(_,i)=>[String(i+1),'Ward '+(i+1)]);
  const search = '<input type="search" id="search" aria-label="Search '+views[view][0]+'" value="'+safe(filters.text)+'" placeholder="'+(view==='requests'?'Search loaded requests':'Search '+views[view][0].toLowerCase())+'">';
  let second = '';
  if (view==='capital') second = '<select id="phase" aria-label="Project phase">'+options(['Construction','Design','Planning','Paused','Unspecified'].map(s=>[s,s]),'All phases',filters.status)+'</select>';
  if (view==='requests') second = '<select id="phase" aria-label="Request status">'+options([['Open','Open'],['Closed','Closed'],['other','Other statuses']],'All statuses',filters.status)+'</select>';
  if (view==='pavement') {
    const months = new Set(Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0')));
    features.forEach(f => {
      const p = prop(f), key = monthKey(p.ActualCompletionDate || p.EstimatedCompletionDate || p.EstimatedStartDate);
      if (key) months.add(key);
    });
    second = '<select id="month" aria-label="Paving month">'+[['all','All plan segments'],...[...months].sort().map(m=>[m,new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T12:00:00Z'))]),['undated','No published month']].map(([v,l])=>'<option value="'+v+'"'+(v===filters.month?' selected':'')+'>'+l+'</option>').join('')+'</select>';
  }
  $('filters').innerHTML = search+'<div class="controls">'+(view==='metro'?'':'<select id="ward" aria-label="Ward">'+options(wards,'All wards',filters.ward)+'</select>')+second+'</div>';
  $('search').oninput = event => { filters.text=event.target.value; page=60; redraw(); };
  if ($('phase')) $('phase').onchange = event => { filters.status=event.target.value; page=60; view==='requests' ? loadRequests() : redraw(); };
  if ($('month')) $('month').onchange = event => { filters.month=event.target.value; page=60; redraw(); };
  if ($('ward')) $('ward').onchange = event => setWard(event.target.value);
}
function setWard(value) {
  filters.ward=value;
  $('ward').value=value;
  page=60;
  const ward = wardFeatures.find(f=>String(prop(f).WARD)===value);
  if (ward) map.fitBounds(L.geoJSON(ward).getBounds(),{padding:[15,15],animate:false,maxZoom:14});
  else if (!value) reset();
  if (view==='requests') loadRequests();
  else redraw();
}
function detail(f) {
  const p = prop(f);
  const additional = view==='capital' ? detailByName[p.ProjectID] || {} : p;
  const unpublished = 'Not published in the records shown here';
  let fields, url;
  if (view==='capital' || view==='metro') {
    fields = [['Phase',status(f)],['Location',subtitle(f)],['Published cost',additional.cost || unpublished],['Earlier schedule',additional.original || unpublished],['Current schedule',additional.current || unpublished],['Schedule changes or delays',additional.delay || 'No reason documented in the records shown here'],['Latest update',additional.update || (p.EditDate_1 || p.EditDate ? 'Map record edited '+date(Math.max(p.EditDate_1||0,p.EditDate||0)) : unpublished)]];
    url = additional.url || p.URL || source[view];
  } else if (view==='requests') {
    fields = [['Request number',p.SERVICEREQUESTID],['Status',status(f)],['Location',p.STREETADDRESS],['Agency',p.ORGANIZATIONACRONYM],['Reported',date(p.ADDDATE)],['Due',date(p.SERVICEDUEDATE)],['Resolution date',date(p.RESOLUTIONDATE) || 'No resolution date in the feed']];
    url = 'https://311.dc.gov/';
  } else {
    fields = [['Work',p.ProjectName],['Status',status(f)],['Location',subtitle(f)],['Estimated start',date(p.EstimatedStartDate)],['Estimated completion',date(p.EstimatedCompletionDate)],['Actual completion',date(p.ActualCompletionDate)]];
    url = source.pavement;
  }
  showDialog('<h2>'+safe(name(f))+'</h2><dl>'+fields.map(([k,v])=>'<dt>'+safe(k)+'</dt><dd>'+safe(v || 'Not available')+'</dd>').join('')+'</dl><p>'+link(url,view==='requests'?'Visit DC 311':'Official project or program page')+'</p>'+(additional.reference?'<p>'+link(additional.reference,'Supporting agency record')+'</p>':''));
}
function popup(f) {
  const content = document.createElement('div');
  content.innerHTML='<strong>'+safe(name(f))+'</strong><br>'+safe(subtitle(f) || status(f))+'<br>';
  const button = document.createElement('button');
  button.className='popup-button';
  button.textContent='View details';
  button.onclick=()=>detail(f);
  content.append(button);
  return content;
}
function renderList(records, message='') {
  $('list').innerHTML = records.length ? records.slice(0,page).map((f,i)=>'<button type="button" class="row" data-index="'+i+'"><span class="pill">'+safe(status(f))+'</span><strong>'+safe(name(f))+'</strong><small>'+safe(subtitle(f))+'</small></button>').join('')+(records.length>page?'<button type="button" class="more">Show more</button>':'') : '<div class="empty">'+safe(message || 'No matching records.')+'</div>';
  $('list').onclick = event => {
    if (event.target.closest('.more')) { page+=60; renderList(records); return; }
    const item=event.target.closest('[data-index]');
    if (!item) return;
    const f=records[Number(item.dataset.index)];
    const bounds=f.geometry ? L.geoJSON(f).getBounds() : null;
    if (bounds?.isValid()) {
      pauseMap=true;
      map.fitBounds(bounds,{maxZoom:16,padding:[30,30],animate:false});
      pauseMap=false;
      L.popup().setLatLng(bounds.getCenter()).setContent(popup(f)).openOn(map);
    }
    detail(f);
  };
}
function drawWardMap() {
  const groups = new Map();
  for (const row of requestStats) {
    const ward=String(row.WARD||'').match(/\d+/)?.[0];
    if (ward) groups.set(ward,(groups.get(ward)||0)+row.TOTAL);
  }
  const max = Math.max(1,...groups.values());
  L.geoJSON(wardFeatures,{style:f=>({color:'#28634f',weight:2,fillColor:'#61ad89',fillOpacity:.18+.30*(groups.get(String(prop(f).WARD))||0)/max}),onEachFeature:(f, shape)=>{
    const ward=String(prop(f).WARD);
    shape.bindTooltip('Ward '+ward+' · '+number(groups.get(ward)||0)+' requests',{permanent:true,direction:'center',className:'ward-label'});
    shape.on('click',()=>setWard(ward));
  }}).addTo(layer);
  setLegend([['Select a ward to see requests','#61ad89']]);
}
function markerGroup(records) {
  const buckets = new Map();
  for (const f of records) {
    if (!f.geometry) continue;
    const bounds=L.geoJSON(f).getBounds();
    if (!bounds.isValid()) continue;
    const center=bounds.getCenter(), point=map.project(center);
    const cell=Math.round(point.x/42)+','+Math.round(point.y/42);
    if (!buckets.has(cell)) buckets.set(cell,[]);
    buckets.get(cell).push({f,center});
  }
  for (const entries of buckets.values()) {
    const {f,center}=entries[0];
    if (entries.length===1) {
      L.circleMarker(center,{radius:7,weight:2,color:'white',fillColor:color(f),fillOpacity:1}).bindPopup(()=>popup(f)).addTo(layer);
    } else {
      const marker=L.marker(center,{icon:L.divIcon({className:'cluster',html:String(entries.length),iconSize:[34,34]}),title:entries.length+' records'}).addTo(layer);
      marker.on('click',()=>{
        if(map.getZoom()<17) map.setView(center,map.getZoom()+2);
        else {
          const content=document.createElement('div');
          for(const item of entries) {
            const button=document.createElement('button');
            button.className='popup-button';
            button.textContent=name(item.f);
            button.onclick=()=>detail(item.f);
            content.append(button,document.createElement('br'));
          }
          marker.bindPopup(content).openPopup();
        }
      });
    }
  }
}
function redraw() {
  layer.clearLayers();
  visible = features.filter(f => {
    const p=prop(f), term=filters.text.trim().toLowerCase();
    if (term && ![name(f),subtitle(f),p.SERVICEREQUESTID].some(v=>String(v||'').toLowerCase().includes(term))) return false;
    if (!wardMatch(p.Ward || p.WARD,filters.ward)) return false;
    if (filters.status==='other' ? ['Open','Closed'].includes(status(f)) : filters.status && status(f)!==filters.status) return false;
    if (view==='pavement' && filters.month!=='all') {
      const month=monthKey(p.ActualCompletionDate || p.EstimatedCompletionDate || p.EstimatedStartDate);
      return filters.month==='undated' ? !month : month===filters.month;
    }
    return true;
  });
  if (view==='requests' && !filters.ward && map.getZoom()<13) {
    drawWardMap();
    renderList([], 'Choose a ward on the map or zoom in to browse individual requests.');
    return;
  }
  if (view==='pavement') {
    L.geoJSON(visible,{style:f=>({color:color(f),weight:4,opacity:.86}),onEachFeature:(f,line)=>line.bindPopup(()=>popup(f))}).addTo(layer);
  } else if (view==='capital' && map.getZoom()>=14) {
    L.geoJSON(visible,{style:f=>({color:color(f),weight:2,fillOpacity:.35}),onEachFeature:(f,shape)=>shape.bindPopup(()=>popup(f))}).addTo(layer);
  } else markerGroup(visible);
  const keys = view==='capital' ? ['Construction','Design','Planning','Paused'] : view==='requests' ? ['Closed','Open','Other'] : view==='pavement' ? ['Completed','Estimated','Undated'] : ['Metro'];
  setLegend(keys.map(key=>[key,colors[key]||colors.Other]));
  if (view==='requests') {
    const totalText=features.length>=500?'Newest 500 loaded for this area':number(features.length)+' loaded for this area';
    updateStats(totalText+(filters.text?' · '+number(visible.length)+' match search':''));
  } else {
    $('summary').textContent=number(visible.length)+(view==='pavement'?' roadway segments':' projects')+(snapshot?' · December 2026 snapshot':'')+(view==='metro'?' · Selected projects':'');
  }
  renderList(visible);
}
function updateStats(note='') {
  const rows=requestStats.filter(r=>wardMatch(r.WARD,filters.ward));
  const total=rows.reduce((sum,r)=>sum+r.TOTAL,0);
  const closed=rows.filter(r=>r.SERVICEORDERSTATUS==='Closed').reduce((sum,r)=>sum+r.TOTAL,0);
  const open=rows.filter(r=>r.SERVICEORDERSTATUS==='Open').reduce((sum,r)=>sum+r.TOTAL,0);
  $('summary').innerHTML = (requestStats.length ? '<div class="stats"><span><b>'+number(total)+'</b>Reported</span><span><b>'+number(open)+'</b>Open</span><span><b>'+number(closed)+'</b>Closed</span></div>' : '')+safe(note);
}
const last30 = "ADDDATE >= CURRENT_TIMESTAMP - INTERVAL '30' DAY";
const fieldList = 'OBJECTID,SERVICEREQUESTID,STREETADDRESS,SERVICECODEDESCRIPTION,ORGANIZATIONACRONYM,ADDDATE,SERVICEDUEDATE,RESOLUTIONDATE,SERVICEORDERSTATUS,WARD';
const statsQuery = {f:'json',returnGeometry:'false',where:last30,groupByFieldsForStatistics:'WARD,SERVICEORDERSTATUS',outStatistics:JSON.stringify([{statisticType:'count',onStatisticField:'OBJECTID',outStatisticFieldName:'TOTAL'}])};
let requestLayers = [21];
async function findRequestLayers() {
  const years = [...new Set([now.getUTCFullYear(),new Date(now.valueOf()-30*86400000).getUTCFullYear()])];
  try {
    const data = await query(requestsApi,{f:'json'});
    const ids = data.layers.filter(l=>years.some(year=>l.name.includes(String(year)))).map(l=>l.id);
    if (ids.length) requestLayers=ids;
  } catch { /* The confirmed 2026 layer is the fallback. */ }
}
async function loadRequests() {
  clearTimeout(timer);
  const reference=++requestUpdate;
  const isCurrent=()=>view==='requests' && reference===requestUpdate;
  if (!filters.ward && map.getZoom()<13) {
    features=[];
    updateStats(requestStats.length?'':'Loading 311 overview…');
    redraw();
    return;
  }
  features=[];
  updateStats('Loading individual requests…');
  renderList([],'Loading individual requests…');
  const bounds=map.getBounds();
  const area=filters.ward ? {where:last30+" AND WARD = 'Ward "+filters.ward+"'"} : {where:last30,geometry:[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()].join(','),geometryType:'esriGeometryEnvelope',inSR:4326,spatialRel:'esriSpatialRelIntersects'};
  const extra=filters.status==='other'?" AND (SERVICEORDERSTATUS NOT IN ('Open','Closed') OR SERVICEORDERSTATUS IS NULL)":filters.status?" AND SERVICEORDERSTATUS = '"+filters.status+"'":'';
  try {
    const results=await Promise.all(requestLayers.map(id=>geo(requestsApi+id+'/query',{...area,where:area.where+extra,outFields:fieldList,orderByFields:'ADDDATE DESC,OBJECTID DESC',resultRecordCount:500})));
    if (!isCurrent()) return;
    features=results.flatMap(r=>r.features).sort((a,b)=>prop(b).ADDDATE-prop(a).ADDDATE).slice(0,500);
    redraw();
  } catch {
    if (!isCurrent()) return;
    layer.clearLayers();
    updateStats('Individual requests are temporarily unavailable.');
    renderList([],'The DC 311 feed could not be reached. Switch views and return to try again.');
  }
}
const pavingWhere = "ProjectIdentifier = 'PAVING_PLAN_2026' AND ProjectName IN ('Local Roadway Paving Restoration','Federal Aid Pavement Restoration','NHS - Federal Aid Pavement Restoration - NHPP Streets')";
const pavementFields = 'ObjectID,ProjectName,ProjectStatus,RouteName,FromStreet,ToStreet,EstimatedStartDate,EstimatedCompletionDate,ActualCompletionDate,ActualStartDate,Ward';
async function livePaving() {
  const records=[];
  for(let offset=0;;offset+=1000) {
    const data=await geo(pavementApi,{where:pavingWhere,outFields:pavementFields,orderByFields:'ObjectID',resultOffset:offset,resultRecordCount:1000});
    records.push(...data.features);
    if(data.features.length<1000) return records;
  }
}
async function switchView(next) {
  const revision=++transition;
  requestUpdate++;
  view=next;
  page=60;
  features=[];
  requestStats=[];
  snapshot=false;
  Object.assign(filters,{text:'',status:'',ward:'',month:'all'});
  document.querySelectorAll('[data-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view===view)));
  $('heading').textContent=views[view][0];
  $('description').textContent=views[view][2];
  $('summary').textContent='Loading…';
  renderList([],'Loading map data…');
  makeFilters();
  map.closePopup();
  layer.clearLayers();
  setLegend([]);
  pauseMap=true;
  reset();
  pauseMap=false;
  const isCurrent=()=>revision===transition;
  try {
    if (view==='requests') {
      const [wardData]=await Promise.all([get('wards.json'),findRequestLayers()]);
      if (!isCurrent()) return;
      wardFeatures=wardData.features;
      const results=await Promise.all(requestLayers.map(id=>query(requestsApi+id+'/query',statsQuery)));
      if (!isCurrent()) return;
      requestStats=results.flatMap(r=>r.features.map(f=>({...f.attributes,TOTAL:f.attributes.TOTAL ?? f.attributes.total})));
      await loadRequests();
      return;
    }
    let records, fallback=false;
    if (view==='capital') {
      const extras=get('project-notes.json').catch(()=>({}));
      try {
        const data=await geo(capitalApi,{where:"(Public_YN IS NULL OR Public_YN <> 'Yes') AND (Project_Status IS NULL OR Project_Status NOT IN ('Previously Completed','Recently Completed'))",outFields:'OBJECTID,ProjectID,URL,Project_Group,Project_Status,Ward,EditDate,EditDate_1',orderByFields:'OBJECTID'});
        records=data.features;
      } catch {
        records=(await get('capital.json')).features;
        fallback=true;
      }
      detailByName=await extras;
      records.sort((a,b)=>{
        const rank={Construction:0,Design:1,Planning:2,Paused:3};
        return (rank[prop(a).Project_Status]??4)-(rank[prop(b).Project_Status]??4)
          || Number(Boolean(detailByName[prop(b).ProjectID]))-Number(Boolean(detailByName[prop(a).ProjectID]))
          || String(prop(a).ProjectID).localeCompare(prop(b).ProjectID);
      });
    } else if (view==='pavement') {
      try { records=await livePaving(); }
      catch { records=(await get('pavement.json')).features; fallback=true; }
    } else records=(await get('metro.json')).features;
    if (!isCurrent()) return;
    features=records;
    snapshot=fallback;
    if (view==='pavement') makeFilters();
    redraw();
  } catch {
    if(!isCurrent()) return;
    $('summary').textContent='Data temporarily unavailable';
    renderList([],'The source could not be reached. Switch views and return to try again.');
  }
}
map.on('moveend',()=>{
  if (pauseMap) return;
  if(view==='requests') {
    clearTimeout(timer);
    timer=setTimeout(()=>{ if(view==='requests') loadRequests(); },240);
  } else if(features.length) redraw();
});
switchView('capital');
