/* Town and village labels revealed on county zoom.
 * Place-name source: OpenStreetMap contributors (ODbL).
 * Shows independently named city/town/village/hamlet places, not invented labels. */
(function(){
"use strict";
const svg=document.querySelector("main.wrap svg[viewBox]"),layer=document.getElementById("apexTownLabels");
const checkbox=document.getElementById("showTownLabels"),status=document.getElementById("townLabelStatus");
if(!svg||!layer||!checkbox||!status)return;
const NS="http://www.w3.org/2000/svg";
const endpoints=["https://overpass.kumi.systems/api/interpreter","https://overpass-api.de/api/interpreter"];
const cache=new Map();
let timer=null,requestId=0,controller=null,lastBox="",lastSuccess="";
const vbox=()=>{const v=svg.viewBox.baseVal;return{x:v.x,y:v.y,w:v.width,h:v.height}};
const lng=x=>(x-83)/600-85,latitude=y=>(27710-y)/683;
const xy=p=>[(p.lon+85)*600+83,27710-683*p.lat];
const round=x=>Math.round(x*1e4)/1e4;
const el=(name,attrs={})=>{const item=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))item.setAttribute(k,String(v));return item};
function getBounds(v){
 const west=Math.max(-85.42,lng(v.x)),east=Math.min(-82.65,lng(v.x+v.w));
 const south=Math.max(38.55,latitude(v.y+v.h)),north=Math.min(40.9,latitude(v.y));
 if(west>=east||south>=north)return null;
 return{west,east,south,north};
}
function expanded(b,scale){
 return {west:Math.floor((b.west-.012)/scale)*scale,east:Math.ceil((b.east+.012)/scale)*scale,
 south:Math.floor((b.south-.012)/scale)*scale,north:Math.ceil((b.north+.012)/scale)*scale};
}
async function download(b,signal){
 // Nodes only: a modest response size compared with querying administrative polygons.
 const region=[b.south,b.west,b.north,b.east].map(round).join(",");
 const query='[out:json][timeout:22];node["place"~"^(city|town|village|hamlet)$"]["name"]('+region+');out body;';
 let error;
 for(const url of endpoints){
  try{
   const resp=await fetch(url,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},body:"data="+encodeURIComponent(query),signal});
   if(!resp.ok)throw Error("HTTP "+resp.status);
   const data=await resp.json();
   if(!Array.isArray(data.elements))throw Error("Invalid place data");
   return data.elements.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&p.tags?.name);
  }catch(e){if(signal.aborted)throw e;error=e}
 }
 throw error||Error("Place data unavailable");
}
function draw(places,v){
 layer.replaceChildren();
 const frag=document.createDocumentFragment();
 const used=new Set(),occupied=[],order={city:0,town:1,village:2,hamlet:3};
 let placed=0;
 const scale=v.w/1080;
 const area=places.slice().sort((a,b)=>{
  const priority=(order[a.tags?.place]??4)-(order[b.tags?.place]??4);
  return priority||String(a.tags.name).localeCompare(String(b.tags.name));
 });
 for(const p of area){
  const name=String(p.tags.name||"").trim(),kind=p.tags.place||"village";
  if(!name||name.length>48||used.has(name.toLowerCase())||(kind==="hamlet"&&v.w>340))continue;
  const [x,y]=xy(p);if(x<v.x+8*scale||x>v.x+v.w-8*scale||y<v.y+8*scale||y>v.y+v.h-8*scale)continue;
  // Keep city labels legible and prevent overlapping dense town clusters.
  const font=kind==="city"?14:kind==="town"?12:kind==="village"?10:9;
  const estimatedW=Math.max(32,name.length*font*.55)*scale,estimatedH=(font+7)*scale;
  if(occupied.some(o=>Math.abs(o.x-x)<(o.w+estimatedW)/2+7*scale&&Math.abs(o.y-y)<(o.h+estimatedH)/2+5*scale))continue;
  occupied.push({x,y,w:estimatedW,h:estimatedH});used.add(name.toLowerCase());
  const group=el("g",{"class":"town-label town-"+kind,"transform":"translate("+x.toFixed(2)+" "+y.toFixed(2)+")"});
  const circle=el("circle",{r:Math.max(1.4,2.7*scale),"class":"town-dot"});group.appendChild(circle);
  const text=el("text",{x:0,y:-6*scale,"text-anchor":"middle","font-size":(font*scale).toFixed(2)});
  text.textContent=name;group.appendChild(text);frag.appendChild(group);placed++;
  if(placed>=125)break;
 }
 layer.appendChild(frag);
 status.textContent=placed+" town and city names shown (OpenStreetMap)";
}
async function refresh(){
 const v=vbox();
 if(!checkbox.checked){layer.replaceChildren();status.textContent="Town names hidden";return}
 if(v.w>980){layer.replaceChildren();status.textContent="Zoom into a county for smaller town names";return}
 const b=getBounds(v);if(!b){layer.replaceChildren();return}
 const step=v.w<260?.07:v.w<500?.12:.18,expandedBox=expanded(b,step);
 const key=[expandedBox.west,expandedBox.south,expandedBox.east,expandedBox.north].map(x=>x.toFixed(3)).join("|");
 if(cache.has(key)){draw(cache.get(key),v);return}
 if(key===lastBox&&lastSuccess==="pending")return;
 if(controller)controller.abort();
 controller=new AbortController();const req=++requestId;lastBox=key;lastSuccess="pending";
 status.textContent="Loading nearby towns and villages…";
 try{
  const places=await download(expandedBox,controller.signal);
  if(req!==requestId||!checkbox.checked)return;
  cache.set(key,places);if(cache.size>18)cache.delete(cache.keys().next().value);
  lastSuccess="loaded";draw(places,v);
 }catch(e){
  if(req!==requestId||controller.signal.aborted)return;
  lastSuccess="";lastBox="";status.textContent="Town name service unavailable — zoom again to retry";
 }
}
function schedule(){clearTimeout(timer);timer=setTimeout(refresh,900)}
new MutationObserver(schedule).observe(svg,{attributes:true,attributeFilter:["viewBox"]});
checkbox.addEventListener("change",()=>{if(!checkbox.checked&&controller)controller.abort();schedule()});
document.getElementById("territory")?.addEventListener("change",schedule);
schedule();
})();