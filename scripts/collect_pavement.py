import json,re,datetime,pathlib,urllib.request,html
from html.parser import HTMLParser
URL="https://ddot.dc.gov/page/weekly-construction-update-homepage"
ROOT=pathlib.Path("docs/data")
class Parser(HTMLParser):
 def __init__(self):
  super().__init__();self.parts=[]
 def handle_data(self,d): self.parts.append(d)
def parse(raw):
 p=Parser();p.feed(raw);t=" ".join(" ".join(p.parts).split())
 dates=re.search(r"Work between \w+, (\w+ \d+, \d{4}),? and \w+, (\w+ \d+, \d{4})",t)
 if not dates: raise ValueError("Missing schedule dates")
 start,end=[datetime.datetime.strptime(x,"%B %d, %Y").date().isoformat() for x in dates.groups()]
 section=t.split("Citywide Pavement Restoration Projects",1)[1].split("Citywide Sidewalk Restoration Projects",1)[0]
 rows={}
 for ward,body in re.findall(r"Ward\s+(\d)\s+(.*?)(?=Ward\s+\d|$)",section):
  for m in re.finditer(r"([^;]*?) between (.*?)(?=\s+(?:[\w]+\s+){0,6}(?:Street|Road|Avenue|Place|Drive|Circle|Court)\s+(?:NW|NE|SW|SE) between |$)",body):
   pass
 # Parse actual list items separately, preserving each published description.
 class Items(HTMLParser):
  def __init__(self): super().__init__();self.active=False;self.done=False;self.ward=None;self.li=False;self.buf="";self.rows=[]
  def handle_starttag(self,tag,attrs):
   if tag=="li": self.li=True;self.buf=""
  def handle_data(self,d):
   if "Citywide Pavement Restoration Projects" in d: self.active=True
   if "Citywide Sidewalk Restoration Projects" in d and self.active: self.done=True
   if not self.active or self.done:return
   w=re.fullmatch(r"\s*Ward\s+(\d)\s*",d)
   if w:self.ward=int(w[1])
   if self.li:self.buf+=d
  def handle_endtag(self,tag):
   if tag=="li":
    if self.active and not self.done and self.ward and " between " in self.buf:self.rows.append((self.ward," ".join(self.buf.split())))
    self.li=False
 q=Items();q.feed(raw)
 for ward,desc in q.rows:
  street,limits=desc.split(" between ",1)
  parts=limits.split(" and ")
  pairs=list(zip(parts[::2],parts[1::2])) if len(parts)%2==0 else [(limits,"")]
  for a,b in pairs:
   key=(street,a,b)
   if key not in rows:rows[key]={"ward":ward,"street":street,"from":a,"to":b,"wards":[ward]}
   elif ward not in rows[key]["wards"]:rows[key]["wards"].append(ward)
 if not rows:raise ValueError("No pavement rows parsed; preserving archive")
 return dict(type="FeatureCollection",start=start,end=end,source=URL,features=[],segments=list(rows.values()))
def main():
 req=urllib.request.Request(URL,headers={"User-Agent":"DC Infrastructure Tracker civic data collector"})
 with urllib.request.urlopen(req,timeout=60) as r: data=parse(r.read().decode("utf-8"))
 def write(path,obj):
  path.parent.mkdir(parents=True,exist_ok=True);tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(obj,indent=2)+"\n");tmp.replace(path)
 from pavement_geometry import resolve
 try:
  data["features"]=resolve(data["segments"],data["start"],data["end"])
 except Exception as e:
  print("Geometry unavailable:",e)
  old=ROOT/"pavement.geojson"
  if old.exists():
   previous=json.loads(old.read_text())
   if previous.get("start")==data["start"] and previous.get("end")==data["end"] and previous.get("segments")==data["segments"]:data["features"]=previous.get("features",[])
 write(ROOT/"pavement.geojson",data)
 month=datetime.date.fromisoformat(data["start"]).replace(day=1)
 while month.isoformat()<=data["end"]:
  path=ROOT/"archive"/month.strftime("%Y-%m")/"pavement.geojson"
  history=path.parent/"schedules"/(data["start"]+"_"+data["end"]+".json")
  write(history,data)
  combined={};features={}
  for file in sorted(history.parent.glob("*.json")):
   record=json.loads(file.read_text())
   for row in record["segments"]:combined[(row["street"],row["from"],row["to"])]=row
   for feature in record.get("features",[]):features[feature["properties"]["description"]]=feature
  write(path,{**data,"segments":list(combined.values()),"features":list(features.values())})
  month=(month.replace(day=28)+datetime.timedelta(days=4)).replace(day=1)
 print("Collected",len(data["segments"]),"segments",data["start"],data["end"])
if __name__=="__main__":main()
