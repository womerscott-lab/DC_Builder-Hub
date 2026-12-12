'use strict';

const $ = id => document.getElementById(id);
const source = {
  capital: 'https://dpr.dc.gov/page/construction-updates',
  roadways: 'https://projects.ddot.dc.gov/',
  requests: 'https://opendata.dc.gov/datasets/9e20d724fddb4b47bc361c45dec3dd93',
  pavement: 'https://pavedc.ddot.dc.gov/',
  weekly: 'https://ddot.dc.gov/page/weekly-construction-update-homepage',
  dpr: 'https://dpr.dc.gov/page/construction-updates',
  metro: 'https://www.wmata.com/initiatives/plans-and-projects.html'
};
const publicIssues = 'https://github.com/womerscott-lab/DC_Builder-Hub/issues';
const newsletters = {
  council: 'https://www.charlesallenward6.com/newsroom',
  mayor: 'https://mayor.dc.gov/newsroom?field_release_type_tid=13',
  mayorRecent: 'https://content.govdelivery.com/accounts/DCWASH/bulletins/4359fac'
};
const gis = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/';
const capitalApi = 'https://services.arcgis.com/neT9SoYxizqTHZPH/arcgis/rest/services/Public_view_of_All_Projects/FeatureServer/0/query';
const dprApi = gis + 'DCGIS_DATA/Recreation_WebMercator/MapServer/0/query';
const pavementApi = gis + 'DDOT/PTP/FeatureServer/3/query';
const requestsApi = gis + 'DCGIS_DATA/ServiceRequests/FeatureServer/';
const views = {
  capital: ['Buildings & parks', '▦', 'Explore District buildings, recreation facilities, parks, and public sites.'],
  roadways: ['Bus & roadways', '≋', 'Explore bus priority, bridges, street redesigns, bike lanes, and trails.'],
  funding: ['Funding', '$', 'Browse published budgets and funding sources. Select a project for the supporting records.'],
  requests: ['311 requests', '◉', 'See 30 days of service requests across DC. Select a ward or zoom in to see individual records.'],
  pavement: ['Pavement repairs', '▰', 'Browse DDOT paving by month. Hover or tap near a colored segment for details.'],
  metro: ['Metro', '▣', 'Explore selected WMATA capital improvements in the District.'],
  upcoming: ['Upcoming work', '◷', 'See published project milestones and paving plans on one timeline. Fiscal-year plans are estimates.']
};
const colors = {
  Planning:'#885e19', Design:'#a86562', Permitting:'#e5213c', Permitted:'#e5213c',
  Construction:'#d66718', 'Substantial completion':'#f2c33c', 'Close-out':'#f2c33c', Paused:'#ad2034',
  Closed:'#10634f', Open:'#a14537', Completed:'#10634f', Underway:'#a14537', Estimated:'#124ecc',
  Other:'#626d77', Metro:'#694895'
};
const categoryColors = {capital:'#10634f', roadways:'#2b6477', pavement:colors.Estimated, metro:colors.Metro};
const projectViews = new Set(['capital','roadways']);
const phaseOptions = ['Planning','Design','Permitting','Permitted','Construction','Substantial completion','Close-out','Paused','Unspecified'];
const phaseLegend = [
  ['Planning',colors.Planning], ['Design',colors.Design], ['Permitting / permitted',colors.Permitting],
  ['Construction',colors.Construction], ['Substantial completion / close-out',colors['Substantial completion']],
  ['Paused',colors.Paused,true]
];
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
const filters = {text:'', status:'', ward:'', month:'all', period:'', funding:''};
const now = new Date();
const todayInDC = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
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
const recordView = f => prop(f).timeline?.kind || prop(f).category || view;
const projectDetails = (f, notes=detailByName) => projectViews.has(recordView(f)) ? {...prop(f),...notes[prop(f).ProjectID]} : prop(f);
const pavementDate = p => p.ActualCompletionDate || p.ActualStartDate || Date.parse(p.notice?.fromDate) || p.EstimatedCompletionDate || p.EstimatedStartDate;
const streetName = value => String(value || '').toLowerCase()
  .replace(/\b(st|ave|rd|blvd|pl)\b/g, word => ({st:'street',ave:'avenue',rd:'road',blvd:'boulevard',pl:'place'}[word]))
  .replace(/\b[a-z]/g, letter => letter.toUpperCase())
  .replace(/\b(N[ew]|S[ew])\b/g, quadrant => quadrant.toUpperCase());
const searchText = value => String(value || '').toLowerCase().replace(/\bst\b/g,'street').replace(/[^a-z0-9]+/g,' ').trim();
function pavingLocation(p) {
  return [streetName(p.FromStreet), streetName(p.ToStreet)].filter(Boolean).join(' to ') || wardName(p.Ward);
}
function name(f) {
  const p = prop(f), kind=recordView(f);
  return projectViews.has(kind) ? p.ProjectID : kind==='requests' ? p.SERVICECODEDESCRIPTION || 'Service request' : kind==='pavement' ? streetName(p.RouteName) || p.ProjectName : p.name;
}
function status(f) {
  const p = prop(f);
  if (recordView(f)==='pavement') {
    if (p.ActualCompletionDate) return 'Completed';
    if (p.ActualStartDate) return 'Underway';
    return p.notice || p.EstimatedCompletionDate || p.EstimatedStartDate ? 'Estimated' : 'Undated';
  }
  const phase = p.Project_Status || p.SERVICEORDERSTATUS || p.status || 'Unspecified';
  return /^substantial(?:ly)? complet(?:e|ion)$/i.test(phase) ? 'Substantial completion' : phase;
}
const paused = f => projectViews.has(recordView(f)) && status(f)==='Paused';
const categoryView = () => view==='upcoming' || view==='funding';
function color(f) {
  if (paused(f)) return colors.Paused;
  return categoryView() ? categoryColors[recordView(f)] : view==='metro' ? colors.Metro : colors[status(f)] || colors.Other;
}
const markerFill = f => paused(f) ? 'url(#paused-project-hatch)' : color(f);
function subtitle(f) {
  const p = prop(f), kind=recordView(f);
  if (view==='funding') {
    const {funding,cost}=projectDetails(f);
    return [funding,cost].filter(Boolean).join(' · ');
  }
  if (kind==='requests') return [p.STREETADDRESS, date(p.ADDDATE)].filter(Boolean).join(' · ');
  if (kind==='pavement') return [pavingLocation(p), p.timeline?.title || date(pavementDate(p))].filter(Boolean).join(' · ');
  if (p.timeline) return [p.timeline.title, wardName(p.Ward), p.Project_Group].filter(Boolean).join(' · ');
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
$('tabs').innerHTML = icons.join('')+'<a href="wins/">Wins</a><a href="losses/">Losses</a>';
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
    '<li>'+link(source.roadways,'DDOT Projects and Programs')+' supplies public transportation project boundaries and phases. Costs, schedule milestones, and documented delays appear where verified on agency pages.</li>'+
    '<li>'+link(source.requests,'DC Open Data 311')+' supplies recent public requests and resolution dates. Counts include unmapped records. Individual results show the newest 500 matches within the selected area.</li>'+
    '<li>'+link(source.pavement,'DDOT PaveDC')+' supplies roadway plans. The Pavement repairs month uses actual completion or start when available and estimated dates otherwise. Short-term schedules and weather changes appear in the '+link(source.weekly,'DDOT weekly construction update')+'.</li>'+
    '<li>'+link(source.dpr,'DPR construction updates')+' link to the DGS pages for park and recreation projects. Active parks and recreation projects, budgets, and funding categories also come from the '+link('https://opendata.dc.gov/datasets/7eb8f7b4b6414fae80a1962b985a8ae2','DPR Capital Projects dataset')+'.</li>'+
    '<li>The upcoming timeline combines published agency milestones and future paving plans. It includes leads from '+link(newsletters.council,'Ward 6 Council updates')+' and '+link(newsletters.mayor,'the Mayor’s newsletter archive')+'. The '+link(newsletters.mayorRecent,'December 11 Mayor’s newsletter')+' covers the administration’s recent work.</li>'+
    '<li>'+link(source.metro,'WMATA Plans and Projects')+' and program pages supply selected DC Metro investments. Metro notes are a December 2026 snapshot.</li></ul>'+
    '<p>Buildings, roadways, and paving refresh from agency feeds when a view opens, with a December 2026 snapshot available if a feed fails. Project boundaries and Metro pins are approximate.</p>');
}
$('sources').onclick = $('footer-sources').onclick = showSources;
function commentLink(project='') {
  const context=project ? ' on '+project : '';
  const body=(project?'### Project or location\n'+project+'\n\n':'')+
    '### Comment\n\n\n### Public source link, if available\n';
  return link(publicIssues+'/new?'+new URLSearchParams({title:'Map comment'+context,body}),
    project?'Leave a comment on GitHub':'Write a public comment on GitHub');
}
$('comments').onclick = () => showDialog('<h2>Comments</h2><p>Share a correction, project update, or feedback about the map. Comments are public and require a GitHub account. Keep personal contact details out of your post.</p><p>'+commentLink()+'</p><p>'+link(publicIssues+'?'+new URLSearchParams({q:'is:issue in:title "Map comment"'}),'Read public comments')+'</p>');
function showRecords() {
  showDialog('<h2>Project records and funding</h2>'+
  '<p>DC law covers records produced or collected under a contract with a private contractor to perform a public function. The District agency responsible for the contract handles the request. Exemptions may apply, and the agency must release any reasonably separable portions.</p>'+
  '<p>'+link('https://code.dccouncil.gov/us/dc/council/code/sections/2-532#(a-3)','DC Code § 2-532(a-3)')+' · '+link('https://code.dccouncil.gov/us/dc/council/code/sections/2-534','Exemptions and redactions')+'</p>'+
  '<h3>Request a monthly construction report</h3><p>Name the project, the contract number if you know it, and the months you want. Ask for existing monthly progress reports, schedule updates, and any change orders or payment applications you need.</p>'+
  '<p>'+link('https://myfoia.dc.gov/','Submit a DC public-records request')+' · '+link('https://www.wmata.com/about/public-records.html','Request WMATA records')+'</p>'+
  '<h3>Look up funding and contracts</h3><p>Start with the capital plan for budgeted funding and the contract portal for awards and amendments. Project details on this map show funding sources where verified.</p>'+
  '<p>'+link('https://cfo.dc.gov/page/annual-operating-budget-and-capital-plan','DC budgets and capital plans')+' · '+link('https://contracts.ocp.dc.gov/','DC contract portal')+' · '+link('https://code.dccouncil.gov/us/dc/council/code/sections/2-536','Public budget and spending records')+'</p>');
}
$('records').onclick = showRecords;
function setLegend(items) {
  $('legend').innerHTML = items.map(([label,c,hatch]) => '<span class="key"><i'+(hatch?' class="paused-hatch"':'')+' style="--dot:'+c+'"></i>'+safe(label)+'</span>').join('');
}
function options(values,first,selected) {
  return '<option value="">'+first+'</option>'+values.map(([value,label]) => '<option value="'+safe(value)+'"'+(selected===value?' selected':'')+'>'+safe(label)+'</option>').join('');
}
function makeFilters() {
  const wards = Array.from({length:8},(_,i)=>[String(i+1),'Ward '+(i+1)]);
  const search = '<input type="search" id="search" aria-label="Search '+views[view][0]+'" value="'+safe(filters.text)+'" placeholder="'+(view==='requests'?'Search loaded requests':'Search '+views[view][0].toLowerCase())+'">';
  let second = '';
  if (projectViews.has(view)) second = '<select id="phase" aria-label="Project phase">'+options(phaseOptions.map(s=>[s,s]),'All phases',filters.status)+'</select>';
  if (view==='funding') second = '<select id="funding-type" aria-label="Funding records">'+options([['source','Known funding source'],['budget','Budget only']],'All funding records',filters.funding)+'</select>';
  if (view==='requests') second = '<select id="phase" aria-label="Request status">'+options([['Open','Open'],['Closed','Closed'],['other','Other statuses']],'All statuses',filters.status)+'</select>';
  if (view==='pavement') {
    const months = new Set(Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0')));
    features.forEach(f => {
      const key = monthKey(pavementDate(prop(f)));
      if (key) months.add(key);
    });
    second = '<select id="month" aria-label="Paving month">'+[['all','All plan segments'],...[...months].sort().map(m=>[m,new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T12:00:00Z'))]),['undated','No published month']].map(([v,l])=>'<option value="'+v+'"'+(v===filters.month?' selected':'')+'>'+l+'</option>').join('')+'</select>';
  }
  if (view==='upcoming') {
    const periods = [...new Set(features.map(f=>prop(f).timeline.period))];
    second = '<select id="period" aria-label="Timeline period">'+options(periods.map(period=>[period,period]),'All periods',filters.period)+'</select>';
  }
  const tools = view==='funding' ? '<button type="button" class="panel-link" id="funding-help">Find contracts and public records</button>' :
    projectViews.has(view) && features.some(paused) ? '<button type="button" class="panel-link" id="paused-filter" aria-pressed="false">Show paused projects</button>' : '';
  $('filters').innerHTML = search+'<div class="controls">'+(view==='metro'?'':'<select id="ward" aria-label="Ward">'+options(wards,'All wards',filters.ward)+'</select>')+second+'</div>'+tools;
  $('search').oninput = event => { filters.text=event.target.value; page=60; redraw(); };
  if ($('phase')) $('phase').onchange = event => setPhase(event.target.value);
  if ($('funding-type')) $('funding-type').onchange = event => { filters.funding=event.target.value; page=60; redraw(); };
  if ($('funding-help')) $('funding-help').onclick=showRecords;
  if ($('paused-filter')) {
    $('paused-filter').onclick=()=>setPhase(filters.status==='Paused'?'':'Paused');
    $('paused-filter').setAttribute('aria-pressed',String(filters.status==='Paused'));
  }
  if ($('month')) $('month').onchange = event => { filters.month=event.target.value; page=60; redraw(); };
  if ($('period')) $('period').onchange = event => setPeriod(event.target.value);
  if ($('ward')) $('ward').onchange = event => setWard(event.target.value);
}
function setPhase(phase) {
  filters.status=phase;
  $('phase').value=phase;
  $('paused-filter')?.setAttribute('aria-pressed',String(phase==='Paused'));
  page=60;
  if (view==='requests') loadRequests();
  else redraw();
}
function setPeriod(period) {
  filters.period=period;
  $('period').value=period;
  $('list').scrollTop=0;
  page=60;
  redraw();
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
  const p = prop(f), kind=recordView(f);
  const additional = projectDetails(f);
  const unpublished = 'Not published in the records shown here';
  let fields, url;
  if (projectViews.has(kind) || kind==='metro') {
    fields = [['Phase',status(f)],['Location',[wardName(p.Ward),p.Project_Group].filter(Boolean).join(' · ')],['Published cost',additional.cost || unpublished],['Funding sources',additional.funding || 'No funding source verified'],['Earlier schedule',additional.original || unpublished],['Current schedule',additional.current || unpublished],[paused(f)?'Why paused':'Schedule changes or delays',additional.delay || 'No reason verified in the records reviewed'],['Latest update',additional.update || (p.EditDate_1 || p.EditDate ? 'Map record edited '+date(Math.max(p.EditDate_1||0,p.EditDate||0)) : unpublished)]];
    url = additional.url || p.URL || source[kind];
  } else if (kind==='requests') {
    fields = [['Request number',p.SERVICEREQUESTID],['Status',status(f)],['Location',p.STREETADDRESS],['Agency',p.ORGANIZATIONACRONYM],['Reported',date(p.ADDDATE)],['Due',date(p.SERVICEDUEDATE)],['Resolution date',date(p.RESOLUTIONDATE) || 'No resolution date in the feed']];
    url = 'https://311.dc.gov/';
  } else {
    fields = [['Work',p.ProjectName],['Status',status(f)],['Location',pavingLocation(p)],['Estimated start',date(p.EstimatedStartDate)],['Estimated completion',date(p.EstimatedCompletionDate)],['Actual start',date(p.ActualStartDate)],['Actual completion',date(p.ActualCompletionDate)]];
    if (p.notice) fields.splice(3,0,['Published work window',date(Date.parse(p.notice.fromDate))+' to '+date(Date.parse(p.notice.through))+' · Weather permitting']);
    url = p.notice ? source.weekly : source.pavement;
  }
  if (p.timeline) fields.unshift(['Timeline',p.timeline.period+' · '+p.timeline.title]);
  const reference = kind==='pavement' && p.ObjectID ? pavementApi+'?'+new URLSearchParams({where:'ObjectID='+p.ObjectID,outFields:pavementFields,returnGeometry:'false',f:'pjson'}) : additional.reference;
  const sourceLabel=kind==='requests' ? 'Visit DC 311' : status(f)==='Permitted' ? 'View DDOT permit record' : 'Official project or program page';
  const commentProject=[name(f),kind==='pavement'?pavingLocation(p):''].filter(Boolean).join(' · ');
  showDialog('<h2>'+safe(name(f))+'</h2><dl>'+fields.map(([k,v])=>'<dt>'+safe(k)+'</dt><dd>'+safe(v || 'Not available')+'</dd>').join('')+'</dl><p>'+link(url,sourceLabel)+'</p>'+(reference?'<p>'+link(reference,'Supporting agency record')+'</p>':'')+(additional.pauseReference?'<p>'+link(additional.pauseReference,'Source for the pause')+'</p>':'')+(additional.fundingReference?'<p>'+link(additional.fundingReference,'Funding record')+'</p>':'')+(additional.newsletter?'<p>'+link(additional.newsletter,'Related newsletter')+'</p>':'')+
    (kind==='requests'?'':'<p>'+commentLink(commentProject)+' <small>Public post. GitHub sign-in required.</small></p>'));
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
function bindPavingDetails(f, line) {
  const content = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = name(f);
  content.append(title,document.createElement('br'),pavingLocation(prop(f)) || '',document.createElement('br'),status(f)==='Estimated'?'Planned / estimated':status(f));
  line.bindTooltip(content, {sticky:true});
  line.bindPopup(()=>popup(f));
}
function drawPaving(records) {
  L.geoJSON(records, {style:{color:'#fff',weight:10,interactive:false}}).addTo(layer);
  L.geoJSON(records, {
    style:{weight:28,opacity:0,className:'paving-hit'},
    onEachFeature:bindPavingDetails
  }).addTo(layer);
  L.geoJSON(records, {
    style:f=>({color:color(f),weight:5,dashArray:status(f)==='Estimated'?'9 6':null,className:'paving-stroke'}),
    onEachFeature:bindPavingDetails
  }).addTo(layer);
}
function renderList(records, message='') {
  const row = (f,i) => {
    const label=categoryView()?views[recordView(f)][0]:status(f);
    const dot=projectViews.has(view)?'<i class="phase-dot'+(paused(f)?' paused-hatch':'')+'" style="--dot:'+color(f)+'" aria-hidden="true"></i>':'';
    const pauseNote=paused(f)?'<small class="pause-note">'+safe(projectDetails(f).delay || 'Pause reason unverified')+'</small>':'';
    return '<button type="button" class="row" data-index="'+i+'"><span class="pill'+(dot?' project-phase':'')+'">'+dot+safe(label)+'</span><strong>'+safe(name(f))+'</strong><small>'+safe(subtitle(f))+'</small>'+pauseNote+'</button>';
  };
  if (records.length && view==='upcoming') {
    const groups=new Map();
    records.forEach((f,i)=>{
      const period=prop(f).timeline.period;
      if (!groups.has(period)) groups.set(period,[]);
      groups.get(period).push([f,i]);
    });
    const limit=filters.period ? page : 5;
    $('list').innerHTML=[...groups].map(([period,entries])=>
      '<section class="timeline-group"><h3>'+safe(period)+'</h3>'+entries.slice(0,limit).map(([f,i])=>row(f,i)).join('')+
      (entries.length>limit ? (filters.period ? '<button type="button" class="more">Show more</button>' :
        '<button type="button" class="more" data-period="'+safe(period)+'">See all '+number(entries.length)+' entries</button>') : '')+'</section>').join('');
  } else {
    $('list').innerHTML = records.length ? records.slice(0,page).map(row).join('')+(records.length>page?'<button type="button" class="more">Show more</button>':'') : '<div class="empty">'+safe(message || 'No matching records.')+'</div>';
  }
  $('list').onclick = event => {
    const period=event.target.closest('[data-period]')?.dataset.period;
    if (period) { setPeriod(period); $('period').focus(); return; }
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
      L.circleMarker(center,{radius:8,weight:2,color:paused(f)?colors.Paused:'white',fillColor:markerFill(f),fillOpacity:1}).bindPopup(()=>popup(f)).addTo(layer);
    } else {
      const byPhase=projectViews.has(view);
      const labels=new Set(entries.map(({f})=>byPhase?status(f):views[recordView(f)][0]));
      const pausedCount=entries.filter(({f})=>paused(f)).length;
      const everyonePaused=pausedCount===entries.length;
      const mixed=labels.size>1 || (categoryView() && entries.some(({f})=>paused(f)) && !everyonePaused);
      const phase=byPhase || categoryView();
      const label=phase?(mixed?' · Mixed '+(byPhase?'phases':'projects'):' · '+[...labels][0]):'';
      const pauseLabel=pausedCount&&!everyonePaused?' · '+pausedCount+' paused':'';
      const hatch=everyonePaused?' paused-hatch':pausedCount?' cluster-has-pause':'';
      const marker=L.marker(center,{icon:L.divIcon({className:'cluster'+hatch,html:String(entries.length),iconSize:[34,34]}),title:entries.length+' records'+label+pauseLabel}).addTo(layer);
      if (phase) {
        const element=marker.getElement();
        element.style.setProperty('--cluster-color',mixed?colors.Other:color(f));
        if (everyonePaused || (!mixed && ['Construction','Substantial completion','Close-out'].includes(status(f)))) element.classList.add('cluster-dark-text');
      }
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
function projectShape(f) {
  const point=f.geometry?.type==='Point' || f.geometry?.type==='MultiPoint';
  return {
    color:point && !paused(f)?'white':color(f),weight:2,fillColor:markerFill(f),
    fillOpacity:point || paused(f)?1:.35,dashArray:paused(f)?'6 4':null
  };
}
function redraw() {
  layer.clearLayers();
  const term=searchText(filters.text);
  visible = features.filter(f => {
    const p=prop(f);
    if (term && ![name(f),subtitle(f),p.SERVICEREQUESTID,p.RouteName].some(v=>(' '+searchText(v)).includes(' '+term))) return false;
    if (!wardMatch(p.Ward || p.WARD,filters.ward)) return false;
    if (filters.status==='other' ? ['Open','Closed'].includes(status(f)) : filters.status && status(f)!==filters.status) return false;
    if (view==='funding' && filters.funding && (projectDetails(f).funding?'source':'budget')!==filters.funding) return false;
    if (view==='upcoming' && filters.period && p.timeline.period!==filters.period) return false;
    if (view==='pavement' && filters.month!=='all') {
      const month=monthKey(pavementDate(p));
      return filters.month==='undated' ? !month : month===filters.month;
    }
    return true;
  });
  if (view==='requests' && !filters.ward && map.getZoom()<13) {
    drawWardMap();
    renderList([], 'Choose a ward on the map or zoom in to browse individual requests.');
    return;
  }
  const mapped = view==='upcoming' ? [...new Map(visible.map(f=>{
    const p=prop(f);
    return [[recordView(f),p.OBJECTID || p.ObjectID || name(f)].join(':'),f];
  })).values()] : visible;
  if (view==='pavement') {
    drawPaving(visible);
  } else if ((projectViews.has(view) || categoryView()) && map.getZoom()>=14) {
    L.geoJSON(mapped.filter(f=>recordView(f)!=='pavement'),{
      style:projectShape,
      pointToLayer:(f,latlng)=>L.circleMarker(latlng,{radius:8}),
      onEachFeature:(f,shape)=>shape.bindPopup(()=>popup(f))
    }).addTo(layer);
    if (view==='upcoming') drawPaving(mapped.filter(f=>recordView(f)==='pavement'));
  } else markerGroup(mapped);
  const keys = view==='requests' ? ['Closed','Open','Other'] : view==='pavement' ? ['Completed','Underway','Estimated','Undated'] : ['Metro'];
  if (projectViews.has(view)) setLegend(phaseLegend);
  else if (categoryView()) {
    const entries=Object.entries(categoryColors).filter(([kind])=>view!=='funding' || kind!=='pavement').map(([kind,value])=>[views[kind][0],value]);
    if (visible.some(paused)) entries.push(['Paused',colors.Paused,true]);
    setLegend(entries);
  } else setLegend(keys.map(key=>[key==='Estimated'?'Planned / estimated':key,colors[key]||colors.Other]));
  if (view==='requests') {
    const totalText=features.length>=500?'Newest 500 loaded for this area':number(features.length)+' loaded for this area';
    updateStats(totalText+(filters.text?' · '+number(visible.length)+' match search':''));
  } else {
    const unit=view==='pavement'?' roadway segments':view==='upcoming'?' timeline entries':view==='funding'?' projects with financial records':' projects';
    $('summary').textContent=number(visible.length)+unit+(snapshot?' · Includes December 2026 snapshot':'')+(view==='metro'?' · Selected projects':'');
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
const roadwayProjects = "ProjectName IN ('Local Roadway Paving Restoration','Federal Aid Pavement Restoration','NHS - Federal Aid Pavement Restoration - NHPP Streets')";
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
async function loadWeeklyPaving() {
  const data=await get('weekly-paving.json').catch(()=>null);
  if (!data || todayInDC<data.fromDate || todayInDC>data.through) return [];
  return data.features.map(f=>{
    const p=prop(f);
    return {...f,properties:{
      ObjectID:p.ObjectID,RouteName:p.RouteName,FromStreet:p.FromStreet,ToStreet:p.ToStreet,Ward:p.Ward,
      ProjectName:'Roadway restoration in DDOT’s weekly update',
      notice:{fromDate:data.fromDate,through:data.through}
    }};
  });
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
  const [notes,community,dpr,roadways,wards]=await Promise.all([
    get('project-notes.json').catch(()=>({})),get('community-projects.json').catch(()=>({features:[]})),
    scope==='roadways'?empty:loadDpr(),scope==='capital'?empty:loadRoadways(),get('wards.json').catch(()=>({features:[]}))
  ]);
  const records=roadways.records.filter(f=>prop(f).ProjectID?.trim()).map(f=>withCategory(f,'roadways'));
  // The parks project has a manually sourced DGS budget and newsletter entry.
  const townCenter=community.features.find(f=>prop(f).ProjectID==='Southwest Town Center Parks renovation');
  records.push(...dpr.records.filter(f=>prop(f).ProjectID?.trim() && (!townCenter || prop(f).ProjectID!=='Southwest Town Center Park')).map(f=>withCategory(f,'capital')));
  records.push(...community.features.map(f=>withCategory(f,prop(f).category || 'capital')).filter(f=>scope==='all' || prop(f).category===scope));
  const rank={Construction:0,Design:1,Permitting:2,Planning:3,Paused:4};
  records.sort((a,b)=>(rank[prop(a).Project_Status]??4)-(rank[prop(b).Project_Status]??4)
    || Number(Boolean(notes[prop(b).ProjectID]))-Number(Boolean(notes[prop(a).ProjectID]))
    || String(prop(a).ProjectID).localeCompare(prop(b).ProjectID));
  return {records,notes,wards:wards.features,fallback:roadways.fallback || dpr.fallback};
}
async function loadFunding() {
  const [projects,metro]=await Promise.all([loadCapital(),get('metro.json')]);
  const records=[...projects.records,...metro.features.map(f=>withCategory(f,'metro'))].filter(f=>{
    const {cost,funding}=projectDetails(f,projects.notes);
    return cost || funding;
  });
  records.sort((a,b)=>Number(Boolean(projectDetails(b,projects.notes).funding))-Number(Boolean(projectDetails(a,projects.notes).funding))
    || name(a).localeCompare(name(b)));
  return {...projects,records};
}
function timelineEntry(f, kind, milestone) {
  return {...f,properties:{...prop(f),timeline:{kind,...milestone}}};
}
async function loadTimeline() {
  const [year,month]=todayInDC.split('-').map(Number);
  const fiscalYear=year+Number(month>=10);
  const plan=roadwayProjects+' AND BudgetYear >= '+fiscalYear+' AND ActualStartDate IS NULL AND ActualCompletionDate IS NULL AND ProjectStatus = 2';
  const [capital,metro,paving,weekly]=await Promise.all([
    loadCapital(),get('metro.json'),loadPaving(plan,'future-paving.json'),loadWeeklyPaving()
  ]);
  const records=[];
  const unscheduled={period:'Timing to be announced',through:'9999-12-31',title:'No upcoming date published'};
  const add=(f,kind,milestones)=>{
    const remaining=(milestones || []).filter(item=>item.through>=todayInDC);
    const phase=prop(f).Project_Status || prop(f).status;
    if (!remaining.length && ['Planning','Design','Permitting'].includes(phase)) {
      remaining.push(unscheduled);
    }
    records.push(...remaining.map(item=>timelineEntry(f,kind,item)));
  };
  capital.records.forEach(f=>add(f,prop(f).category,prop(f).milestones || capital.notes[prop(f).ProjectID]?.milestones));
  metro.features.forEach(f=>add(f,'metro',prop(f).milestones));
  const noticeIds=new Set(weekly.map(f=>prop(f).ObjectID));
  weekly.forEach(f=>{
    const notice=prop(f).notice;
    const start=Date.parse(notice.fromDate), end=Date.parse(notice.through);
    add(f,'pavement',[{through:notice.through,period:monthFormat.format(new Date(start)),title:date(start)+' to '+date(end)+' · Weather permitting'}]);
  });
  paving.records.filter(f=>prop(f).BudgetYear>=fiscalYear && !noticeIds.has(prop(f).ObjectID)).forEach(f=>{
    const year=prop(f).BudgetYear;
    records.push(timelineEntry(f,'pavement',{period:'FY '+year+' paving plan',through:year+'-09-30',title:'Planned roadway work'}));
  });
  records.sort((a,b)=>prop(a).timeline.through.localeCompare(prop(b).timeline.through)
    || prop(a).timeline.period.localeCompare(prop(b).timeline.period)
    || String(prop(a).RouteName || prop(a).ProjectID || prop(a).name).localeCompare(String(prop(b).RouteName || prop(b).ProjectID || prop(b).name)));
  return {...capital,records,fallback:capital.fallback || paving.fallback};
}
async function switchView(next, text='', phase='') {
  const revision=++transition;
  requestUpdate++;
  view=next;
  page=60;
  features=[];
  requestStats=[];
  snapshot=false;
  Object.assign(filters,{text,status:projectViews.has(next) && phaseOptions.includes(phase)?phase:'',ward:'',month:'all',period:'',funding:''});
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
    let result;
    if (projectViews.has(view)) {
      result=await loadCapital(view);
    } else if (view==='funding') {
      result=await loadFunding();
    } else if (view==='pavement') {
      const [paving,weekly]=await Promise.all([loadPaving(pavingWhere,'pavement.json'),loadWeeklyPaving()]);
      result=paving;
      const byId=new Map(result.records.map(f=>[prop(f).ObjectID,f]));
      weekly.forEach(f=>{
        const existing=byId.get(prop(f).ObjectID);
        if (existing) prop(existing).notice=prop(f).notice;
        else result.records.push(f);
      });
      const recent=f=>prop(f).ActualCompletionDate || prop(f).ActualStartDate || Date.parse(prop(f).notice?.fromDate) || 0;
      result.records.sort((a,b)=>recent(b)-recent(a));
    } else if (view==='upcoming') {
      result=await loadTimeline();
    } else result={records:(await get('metro.json')).features};
    if (!isCurrent()) return;
    features=result.records;
    snapshot=Boolean(result.fallback);
    if (result.notes) detailByName=result.notes;
    if (result.wards) wardFeatures=result.wards;
    if (projectViews.has(view) || view==='pavement' || view==='upcoming') makeFilters();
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
const startingParams=new URLSearchParams(location.search);
const requestedView=startingParams.get('view');
const startingView=requestedView==='financing'?'funding':requestedView;
switchView(Object.prototype.hasOwnProperty.call(views,startingView)?startingView:'capital',startingParams.get('q') || '',startingParams.get('phase') || '');
