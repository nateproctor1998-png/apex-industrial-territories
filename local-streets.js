/* Detailed zoom-level OpenStreetMap roads for Apex's linear SVG map.
   OpenStreetMap contributors / ODbL: https://www.openstreetmap.org/copyright */
(function(){
"use strict";
const svg=document.querySelector("main.wrap svg[viewBox]");
const layer=document.getElementById("apexLocalRoads");
const toggle=document.getElementById("showLocalRoads");
const status=document.getElementById("localRoadStatus");
if(!svg||!layer||!toggle||!status)return;
const svgNS="http://www.w3.org/2000/svg";
const baseWidth=1080;
const endpoints=["https://overpass.kumi.systems/api/interpreter","https://overpass-api.de/api/interpreter"];
let debounce=0,currentRequest=0,abort=null,lastKey="",cached=new Map();
const view=()=>{const v=svg.viewBox.baseVal;return{x:v.x,y:v.y,w:v.width,h:v.height}};
const lon=x=>(x-83)/600-85;
const lat=y=>(27710-y)/683;
const project=p=>[(p.lon+85)*600+83,27710-683*p.lat];
const round=x=>Math.round(x*10000)/10000;
function node(tag,attrs,parent){
 const n=document.createElementNS(svgNS,tag);
 for(const [k,v] of Object.entries(attrs||{}))n.setAttribute(k,String(v));
 if(parent)parent.appendChild(n);
 return n;
}
function useStatus(v){status.textContent=v}
function simplify(points){
 let d="",previous=null;
 for(const p of points){
  const [x,y]=project(p);
  if(!Number.isFinite(x)||!Number.isFinite(y))continue;
  if(previous&&Math.hypot(x-previous[0],y-previous[1])<.27)continue;
  d+=(d?"L":"M")+x.toFixed(1)+","+y.toFixed(1);
  previous=[x,y];
 }
 return d;
}
function classFor(t){
 const h=t.highway||"";
 if(/^(motorway|trunk|primary|secondary|tertiary)(_link)?$/.test(h))return"primary";
 if(/^(residential|living_street|unclassified|road|pedestrian)$/.test(h))return"residential";
 if(h==="service")return"service";
 return"other";
}
function render(ways){
 layer.replaceChildren();
 const frag=document.createDocumentFragment();
 const l=Object.fromEntries(["primary","residential","service"].map(k=>[k,node("g",{"class":"local-road-"+k},frag)]));
 const labelLayer=node("g",{"class":"local-road-labels"},frag);
 const names=new Set(),v=view();
 let count=0,labelCount=0;
 for(const way of ways){
  const t=way.tags||{},type=classFor(t),coords=way.geometry||[];
  if(!l[type]||coords.length<2)continue;
  const d=simplify(coords);if(!d)continue;
  const p=node("path",{d,"class":"local-road-line"},l[type]);
  const n=t.name||t.ref||"";
  if(n){node("title",{},p).textContent=n}
  count++;
  if(n&&!names.has(n)&&labelCount<95){
   const point=project(coords[Math.floor(coords.length/2)]);
   if(point[0]>v.x+12&&point[0]<v.x+v.w-12&&point[1]>v.y+12&&point[1]<v.y+v.h-12){
    names.add(n);const txt=node("text",{x:point[0].toFixed(1),y:point[1].toFixed(1),"text-anchor":"middle"},labelLayer);
    txt.textContent=n;labelCount++;
   }
  }
 }
 layer.appendChild(frag);
 useStatus(count?count+" local road segments • "+labelCount+" labels (OpenStreetMap)":"No local road segments returned for this view.");
}
function boundingBox(v){
 // The SVG uses a simple lon/lat-to-XY projection inherited from the main map.
 const west=Math.max(-85.42,lon(v.x)),east=Math.min(-82.65,lon(v.x+v.w));
 const south=Math.max(38.55,lat(v.y+v.h)),north=Math.min(40.9,lat(v.y));
 if(west>=east||south>=north)return null;
 return {west,east,south,north};
}
async function requestRoads(bounds,detail,signal){
 const {south,north,west,east}=bounds;
 // County-level: named through streets; deeper zoom also includes industrial drives.
 const types=detail?'primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian':
 'primary|secondary|tertiary|unclassified|residential|living_street';
 const q='[out:json][timeout:24];way["highway"~"^('+types+')$"]('+[south,west,north,east].map(round).join(",")+');out geom;';
 let error;
 for(const endpoint of endpoints){
  try{
   const controller=new AbortController();
   const stop=()=>controller.abort();
   signal.addEventListener("abort",stop,{once:true});
   const timer=setTimeout(()=>controller.abort(),29000);
   let res;
   try{res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},body:"data="+encodeURIComponent(q),signal:controller.signal});}
   finally{clearTimeout(timer);signal.removeEventListener("abort",stop)}
   if(!res.ok)throw Error("HTTP "+res.status);
   const json=await res.json();
   if(!Array.isArray(json.elements))throw Error("Invalid road data");
   return json.elements.filter(e=>e.type==="way"&&e.geometry);
  }catch(e){if(signal.aborted)throw e;error=e}
 }
 throw error||Error("Street source unavailable");
}
function refresh(){
 const v=view();
 if(!toggle.checked){layer.replaceChildren();useStatus("Local roads hidden");return}
 // Avoid overwhelming the regional overview; load street data only at county zoom.
 if(v.w>700){layer.replaceChildren();useStatus("Zoom into a county to display local roads");return}
 const box=boundingBox(v);
 if(!box){layer.replaceChildren();useStatus("No road data for this view");return}
 const detail=v.w<250,cell=detail?.08:.16;
 // Cache a slightly expanded, grid-aligned viewport so tiny pans do not flood the service.
 const bbox={
  south:Math.floor((box.south-.014)/cell)*cell,
  north:Math.ceil((box.north+.014)/cell)*cell,
  west:Math.floor((box.west-.014)/cell)*cell,
  east:Math.ceil((box.east+.014)/cell)*cell
 };
 const key=[detail?1:0,bbox.south,bbox.west,bbox.north,bbox.east].map(x=>Number(x).toFixed(3)).join("|");
 if(key===lastKey&&layer.childElementCount)return;
 lastKey=key;
 if(cached.has(key)){render(cached.get(key));return}
 if(abort)abort.abort();
 abort=new AbortController();
 const sequence=++currentRequest;
 useStatus("Loading local streets and industrial access roads…");
 requestRoads(bbox,detail,abort.signal).then(ways=>{
  if(sequence!==currentRequest||!toggle.checked)return;
  cached.set(key,ways);if(cached.size>12)cached.delete(cached.keys().next().value);
  render(ways);
 }).catch(e=>{
  if(sequence!==currentRequest||abort.signal.aborted)return;
  lastKey="";useStatus("Street data unavailable — try zooming again. Major routes remain visible.");
 });
}
function schedule(){clearTimeout(debounce);debounce=setTimeout(refresh,850)}
new MutationObserver(schedule).observe(svg,{attributes:true,attributeFilter:["viewBox"]});
toggle.addEventListener("change",()=>{if(!toggle.checked&&abort)abort.abort();schedule()});
document.getElementById("resetTerritoryZoom")?.addEventListener("click",schedule);
document.getElementById("zoomTerritoryOut")?.addEventListener("click",schedule);
document.getElementById("territory")?.addEventListener("change",schedule);
schedule();
})();