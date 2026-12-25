'use strict';

const byId = id => document.getElementById(id);
const setText = (id,text) => { byId(id).textContent=text; };

const projects = loadCapital();
const metro = get('metro.json?v=3');
const snapshots = new Set();
const failed = new Set();
const phaseGroups = [
  ['Planning',['Planning'],'#885e19'],
  ['Design',['Design'],'#a86562'],
  ['Permitting or permitted',['Permitting','Permitted'],'#e5213c'],
  ['Construction',['Construction'],'#d66718'],
  ['Substantial completion or close-out',['Substantial completion','Close-out'],'#d2a32d'],
  ['Completed',['Completed'],'#10634f'],
  ['Paused',['Paused'],'#ad2034']
];

function showProjects(records,metroRecords) {
  const all=[...records,...metroRecords];
  const phases=all.map(projectPhase);
  const groups=phaseGroups.map(([label,match,color])=>[label,phases.filter(phase=>match.includes(phase)).length,color]);
  const other=phases.length-groups.reduce((total,[,count])=>total+count,0);
  if (other) groups.push(['Other published phases',other,'#626d77']);
  setText('project-count',number(all.length));
  setText('construction-count',number(phases.filter(phase=>phase==='Construction').length));
  setText('paused-count',number(phases.filter(phase=>phase==='Paused').length));
  const buildings=records.filter(f=>prop(f).category==='capital').length;
  const infrastructure=records.filter(f=>prop(f).category==='infrastructure').length;
  const roadways=records.filter(f=>prop(f).category==='roadways').length;
  setText('project-mix',number(buildings)+' buildings and parks · '+number(roadways)+' bus and roadway projects · '+number(infrastructure)+' major infrastructure projects · '+number(metroRecords.length)+' Metro projects');
  byId('phase-bars').replaceChildren(...groups.map(([label,count,color])=>{
    const row=document.createElement('li');
    const heading=document.createElement('span');
    heading.textContent=label;
    const stat=document.createElement('strong');
    stat.textContent=number(count);
    const track=document.createElement('span');
    track.className='phase-track';
    track.setAttribute('aria-hidden','true');
    const bar=document.createElement('span');
    bar.style.width=(all.length?100*count/all.length:0)+'%';
    bar.style.backgroundColor=color;
    track.append(bar);
    row.append(heading,stat,track);
    return row;
  }));
}

function showMilestones(records) {
  const list=byId('next-milestones');
  const unique=new Set();
  const selected=[];
  for (const f of records) {
    const {kind,schedule}=prop(f).timeline;
    const title=projectName(f);
    const key=kind+':'+title;
    if (schedule!=='dated' || kind==='pavement' || unique.has(key)) continue;
    unique.add(key);
    selected.push(f);
    if (selected.length===3) break;
  }
  list.replaceChildren(...selected.map(f=>{
    const {kind,period,title}=prop(f).timeline;
    const name=projectName(f);
    const item=document.createElement('li');
    const anchor=document.createElement('a');
    anchor.href='../?'+new URLSearchParams({view:'upcoming',schedule:'dated',kind,q:name});
    anchor.textContent=name;
    const note=document.createElement('span');
    note.textContent=period+' · '+title;
    item.append(anchor,note);
    return item;
  }));
  if (!selected.length) list.textContent='No upcoming project dates in the tracked records.';
}

async function display(promise, label, render, onError) {
  try {
    const result=await promise;
    if (result.fallback) snapshots.add(label);
    render(result);
  } catch {
    failed.add(label);
    onError();
  }
}
Promise.all([
  display(Promise.all([projects,metro]).then(([inventory,wmata])=>({...inventory,metro:wmata.features})), 'projects',
    data=>showProjects(data.records,data.metro),
    ()=>{ ['project-count','construction-count','paused-count'].forEach(id=>setText(id,'—')); setText('project-mix','Project totals are temporarily unavailable.'); }),
  display(loadRequestOverview(), '311', rows=>{
    const stats=summarizeRequests(rows);
    setText('closed-count',number(stats.closed));
    setText('requests-count',number(stats.total)+' reported in the past 30 days · '+number(stats.open)+' open'+(stats.other?' · '+number(stats.other)+' other statuses':''));
  },()=>{setText('closed-count','—');setText('requests-count','311 totals are temporarily unavailable.');}),
  display(loadTimeline(projects,metro,false), 'milestones', result=>showMilestones(result.records),
    ()=>setText('next-milestones','Milestones are temporarily unavailable.')),
  display(loadCurrentPaving(), 'paving', result=>{
    const phases=result.records.filter(f=>f.geometry).map(f=>pavingPhase(prop(f)));
    setText('paving-count',number(phases.length)+' mapped segments · '+number(phases.filter(phase=>phase==='Completed').length)+' completed · '+number(phases.filter(phase=>phase==='Underway').length)+' underway');
  },()=>setText('paving-count','Paving totals are temporarily unavailable.')),
  display(loadFunding(projects,metro), 'funding', result=>{
    const sources=result.records.filter(f=>projectRecord(f,result.notes).funding).length;
    setText('funding-count',number(result.records.length)+' projects with a published budget or funding record · '+number(sources)+' with a known funding source');
  },()=>setText('funding-count','Funding totals are temporarily unavailable.'))
]).then(()=>{
  const notes=['Checked '+date(Date.parse(todayInDC))];
  if (snapshots.size) notes.push('December 2026 snapshot in use for '+[...snapshots].join(', '));
  if (failed.size) notes.push('Unavailable feeds affect '+[...failed].join(', '));
  setText('dashboard-status',notes.join(' · '));
});
