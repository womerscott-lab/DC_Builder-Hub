"""Resolve DDOT limits using OSM shared intersection nodes, on the collector runner."""
import re,json,urllib.request,urllib.parse,heapq,math
def norm(s):
 s=re.sub(r'\.', '', s.lower())
 aliases={'st':'street','ave':'avenue','rd':'road','pl':'place','ln':'lane','dr':'drive','pkwy':'parkway','blvd':'boulevard','cir':'circle','ct':'court'}
 return ' '.join(aliases.get(w,w) for w in s.split())
def resolve(rows,start,end):
 names=sorted({norm(r[k]) for r in rows for k in ('street','from','to') if r[k] and r[k] not in ('Dead End','Route Measure 0')})
 pattern='^('+'|'.join(re.escape(n) for n in names)+')$'
 query='[out:json][timeout:90];way["highway"]["name"~"'+pattern+'",i](38.79,-77.13,39.00,-76.90);out geom;'
 data=None
 for host in ('https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'):
  try:
   req=urllib.request.Request(host,data=urllib.parse.urlencode({'data':query}).encode(),headers={'User-Agent':'DC Infrastructure Tracker civic data collector'})
   with urllib.request.urlopen(req,timeout=120) as r:data=json.load(r)
   if not isinstance(data.get('elements'),list):raise ValueError('Invalid OSM response')
   break
  except Exception as e:print('Geometry endpoint failed:',e);data=None
 if data is None:raise RuntimeError('No geometry endpoint responded')
 by={}
 for w in data['elements']:
  if w.get('nodes') and w.get('geometry') and w.get('tags',{}).get('name'):by.setdefault(norm(w['tags']['name']),[]).append(w)
 features=[]
 for r in rows:
  graph={};coords={}
  for w in by.get(norm(r['street']),[]):
   for i,(n,p) in enumerate(zip(w['nodes'],w['geometry'])):
    coords[n]=(p['lon'],p['lat']);graph.setdefault(n,set())
    if i:
     prev=w['nodes'][i-1];graph[n].add(prev);graph[prev].add(n)
  def intersection(name):return {n for w in by.get(norm(name),[]) for n in w['nodes'] if n in graph}
  starts=intersection(r['from']);ends=intersection(r['to'])
  if not starts or not ends:continue
  dist={n:0 for n in starts};prev={};heap=[(0,n) for n in starts];heapq.heapify(heap);finish=None
  while heap:
   d,n=heapq.heappop(heap)
   if d!=dist[n]:continue
   if n in ends and d>0:finish=n;break
   for v in graph[n]:
    a,b=coords[n],coords[v];nd=d+math.hypot((a[0]-b[0])*.78,a[1]-b[1])
    if nd<dist.get(v,float('inf')):dist[v]=nd;prev[v]=n;heapq.heappush(heap,(nd,v))
  if finish is None:continue
  path=[coords[finish]]
  while finish in prev:finish=prev[finish];path.append(coords[finish])
  if len(path)<2:continue
  features.append(dict(type='Feature',geometry=dict(type='LineString',coordinates=path[::-1]),properties=dict(matched=True,verified=False,description=f"{r['street']} from {r['from']} to {r['to']} | DDOT scheduled {start} to {end} | Automatically matched, not independently verified.")))
 print('Matched',len(features),'of',len(rows),'published limits')
 return features
