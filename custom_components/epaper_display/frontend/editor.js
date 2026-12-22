import {picker} from "./files.js?v=3.0.1";
import {DevicePanel} from "./device.js?v=3.0.1";
const copy = x => JSON.parse(JSON.stringify(x));
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const el = (tag,text) => Object.assign(document.createElement(tag),{textContent:text??""});
const span = (b,k) => b[k+"_span"]??1;

function validate(l) {
  const {rows:r,columns:c,gap:g=8,padding:p=10,blocks}=l;
  if (![r,c,g,p].every(Number.isInteger)||r<1||c<1||g<0||p<0||g>800||
      c+2*p+(c-1)*g>800||r+2*p+(r-1)*g>480) return "Grid does not fit 800 × 480. Check spacing and dimensions.";
  if (!blocks.length||blocks.length>64) return "Use 1 to 64 blocks.";
  let total=0;
  const ids=new Set(),boxes=[];
  for(const b of blocks){
    if(!/^[a-zA-Z0-9_-]{1,64}$/.test(b.id)||ids.has(b.id)) return "Give each block a unique ID using letters, numbers, - or _.";
    ids.add(b.id);
    const x=b.column,y=b.row,w=span(b,"column"),h=span(b,"row");
    if(![x,y,w,h].every(Number.isInteger)||x<0||y<0||w<1||h<1||x+w>c||y+h>r) return b.id+" falls outside the grid.";
    for(const box of boxes) if(x<box.right&&x+w>box.x&&y<box.bottom&&y+h>box.y) return b.id+" overlaps "+box.id+".";
    boxes.push({x,y,right:x+w,bottom:y+h,id:b.id});
    if((b.type==="device"||b.type==="graph"||b.entity_id)&&!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(b.entity_id||""))return "Choose an entity for "+b.id+".";
    if(b.type==="graph"){
      const n=b.config?.samples??96,minutes=b.config?.interval_minutes??15;
      if(!Number.isInteger(n)||n<2||n>288)return "Keep 2–288 readings per graph.";
      if(!Number.isInteger(minutes)||minutes<1||minutes>1440)return "Choose a sampling interval of 1–1440 minutes.";
      total+=n;if(total>1440)return "Use at most 1440 readings across the dashboard.";
    }
    if(b.type==="calendar"){
      const a=b.config?.adjacent_opacity??-1;
      if(!Number.isInteger(a)||a< -1||a>100)return "Use -1 for the Pi default or 0–100 percent.";
    }
    if(b.type==="weather"){
      const city=b.config?.city??"",n=b.config?.forecast_count??3;
      if(typeof city!=="string"||city.length>100||city.includes(";")||city.trim().length===1)return "Enter one city for "+b.id;
      if(!Number.isInteger(n)||n<0||n>8)return "Use 0–8 forecast columns for "+b.id;
    }
    if(b.type==="image"){
      const file=b.config?.filename||"";
      if(!file||file.length>255||file.includes("\\")||file.split("/").some(part=>!part||part.startsWith("."))||
         !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file))return "Choose an image for "+b.id+".";
    }
    const n=b.config?.precision;
    if(n!==undefined&&(!Number.isInteger(n)||n<0||n>6))return "Precision must be 0–6.";
  }
  return "";
}

function axis(n,size,l){
  const g=l.gap??8,p=l.padding??10,free=size-2*p-(n-1)*g;
  return i=>p+Math.floor(i*free/n)+i*g;
}

function contents(b,hass){
  const c=b.config||{},s=hass.states[b.entity_id],v=s?.state;
  if(b.type==="calendar")return [new Date().toLocaleDateString("en-GB",{month:"long",year:"numeric"}),"Monthly calendar"];
  if(b.type==="graph")return [c.title||s?.attributes?.friendly_name||b.entity_id||"Choose a sensor",
    (c.samples??96)+" readings · every "+(c.interval_minutes??15)+" min"];
  if(b.type==="weather")return [c.city?.trim()||"Default city",c.forecast_count===0?"Current weather":"Now + "+(c.forecast_count??3)+" forecasts"];
  if(b.type==="image")return ["IMAGE",c.filename||"Choose a file on the Pi"];
  if(b.type==="clock"){
    const d=new Date(),hour=d.getHours(),half=c.format==="12h";
    const two=x=>String(x).padStart(2,"0");
    return [two(half?(hour%12||12):hour)+":"+two(d.getMinutes())+(half?(hour<12?" AM":" PM"):""),
      c.show_date===false?"":two(d.getDate())+"."+two(d.getMonth()+1)+"."+d.getFullYear()];
  }
  const missing=!s||["unknown","unavailable"].includes(v);
  if(b.type==="text")return [c.title,b.entity_id?(missing?"Unavailable":v):c.text];
  if(missing)return [c.title,"Unavailable"];
  if(["on","off"].includes(v))return [c.title,v.toUpperCase()];
  const u=c.unit??s.attributes?.unit_of_measurement;
  return [c.title,(Number.isFinite(+v)&&c.precision!=null?(+v).toFixed(Math.min(6,Math.max(0,c.precision))):v)+(u?" "+u:"")];
}

function paint(ctx,b,rect,hass){
  const [x,y,w,h]=rect;
  ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
  ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);
  if(b.config?.border!==false){ctx.strokeStyle="#151515";ctx.lineWidth=1;ctx.strokeRect(.5,.5,w-1,h-1)}
  const [top,bottom]=contents(b,hass);
  function line(text,start,end,bold,max){
    if(!text)return;
    const lines=String(text).split("\n");
    let size=Math.max(1,Math.min(max,(end-start)*.82/lines.length));
    const font=()=>ctx.font=(bold?"bold ":"")+size+"px 'DejaVu Sans',sans-serif";
    font();
    const length=lines.reduce((m,t)=>Math.max(m,ctx.measureText(t).width),1);
    size*=Math.min(1,w*.92/length);font();
    ctx.fillStyle="#121614";ctx.textAlign="center";ctx.textBaseline="middle";
    lines.forEach((t,i)=>ctx.fillText(t,w/2,(start+end)/2+(i-(lines.length-1)/2)*size*1.1));
  }
  if(["image","weather","calendar","graph"].includes(b.type)){
    line(top,h*.20,h*.46,true,16);
    line(bottom,h*.47,h*.80,false,24);
    ctx.restore();return;
  }
  const clock=b.type==="clock",split=clock?(bottom?h*.7:h):(top?h*.28:0);
  line(top,0,split,clock||b.type==="text",clock?160:28);
  line(bottom,split,h,b.type==="device",clock?32:b.type==="text"?64:160);
  ctx.restore();
}

// Home Assistant supplies the registries with hass. States without registry entries
// (including temporary helpers) remain selectable.
function fold(value){
  return String(value??"").toLowerCase().replace(/ł/g,"l").normalize("NFD")
    .replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}

function describe(h,id){
  const state=h.states[id],attr=state?.attributes||{},entity=h.entities?.[id];
  const device=h.devices?.[entity?.device_id];
  const area=h.areas?.[entity?.area_id||device?.area_id]?.name||"";
  const name=attr.friendly_name||entity?.name||entity?.original_name||id;
  const deviceName=device?.name_by_user||device?.name||"";
  const domain=id.split(".")[0];
  const value=[state?.state??"unavailable",attr.unit_of_measurement].filter(Boolean).join(" ");
  const tokens=[name,id,area,deviceName,device?.name,entity?.original_name,
    attr.device_class,attr.unit_of_measurement,...(Array.isArray(entity?.aliases)?entity.aliases:[])];
  const search=fold(tokens.join(" "));
  return {id,name,area,deviceName,domain,value,search,compact:search.replaceAll(" ",""),key:fold(name)};
}

function matches(rows,query,area,domain){
  const q=fold(query),words=q.split(" ").filter(Boolean);
  return rows.filter(r=>(!area||r.area===area)&&(!domain||r.domain===domain)
    && words.every(w=>r.search.includes(w)||r.compact.includes(w)))
    .map(r=>({r,rank:!q?0:r.id===query||r.key===q?0:r.key.startsWith(q)?1:
          words.every(w=>r.key.includes(w))?2:3}))
    .sort((a,b)=>a.rank-b.rank||a.r.name.localeCompare(b.r.name)||a.r.id.localeCompare(b.r.id))
    .map(x=>x.r);
}

function showPicker(editor,current,choose){
  const h=editor.h,rows=Object.keys(h.states).map(id=>describe(h,id));
  const modal=el("dialog");modal.className="picker";modal.setAttribute("aria-label","Choose an entity");
  const head=el("div");head.className="summary";
  const close=el("button","×");close.setAttribute("aria-label","Cancel");close.className="push";
  head.append(el("h2","Choose an entity"),close);
  const input=el("input");input.type="search";input.placeholder="Search name, device, room or ID";
  input.setAttribute("aria-label","Search entities");input.autocomplete="off";
  const filters=el("div");filters.className="fields";
  function filter(key,label){
    const select=el("select");select.setAttribute("aria-label",label);select.add(new Option(label,""));
    for(const v of [...new Set(rows.map(r=>r[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b))){
      select.add(new Option(v,v));
    }
    select.onchange=refresh;filters.append(select);return select;
  }
  const area=filter("area","All areas"),domain=filter("domain","All types");
  const list=el("div"),count=el("small");
  count.setAttribute("aria-live","polite");list.className="results";
  modal.append(head,input,filters,count,list);
  editor.shadowRoot.append(modal);
  modal.onclose=()=>modal.remove();
  close.onclick=()=>modal.close();
  function pick(id){modal.close();choose(id)}
  let found,offset;
  function more(){
    const end=Math.min(offset+50,found.length);
    for(;offset<end;offset++){
      const r=found[offset],btn=el("button"),icon=el("ha-state-icon");
      btn.className="result";btn.setAttribute("aria-pressed",String(r.id===current));
      icon.hass=h;icon.stateObj=h.states[r.id];
      const info=el("span");info.append(el("strong",r.name));
      const context=[r.deviceName!==r.name?r.deviceName:"",r.area].filter(Boolean).join(" · ");
      if(context)info.append(el("small",context));
      if(r.name!==r.id)info.append(el("small",r.id));
      const val=el("span",r.value);val.className="reading";
      btn.append(icon,info,val);btn.onclick=()=>pick(r.id);list.append(btn);
    }
    if(offset<found.length){
      const next=el("button","Show more");next.onclick=()=>{next.remove();more()};list.append(next);
    }
  }
  function refresh(){
    found=matches(rows,input.value,area.value,domain.value);offset=0;
    count.textContent=found.length+" of "+rows.length+" entities";
    list.replaceChildren();list.scrollTop=0;more();
    if(!found.length)list.append(el("p","No matches. Try fewer words or clear the filters."));
    const id=input.value.trim();
    if(!h.states[id]&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)){
      const custom=el("button","Use unavailable entity "+id);
      custom.onclick=()=>pick(id);list.append(custom);
    }
  }
  input.oninput=refresh;
  modal.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.target===input&&e.key==="Enter"&&found.length){e.preventDefault();pick(found[0].id);return}
    if(!["ArrowUp","ArrowDown"].includes(e.key))return;
    const buttons=[...list.querySelectorAll("button")],at=buttons.indexOf(e.target);
    if(at<0&&e.target!==input)return;
    e.preventDefault();
    const next=at+(e.key==="ArrowDown"?1:-1);
    (next<0?input:buttons[Math.min(next,buttons.length-1)]||input).focus();
  };
  refresh();modal.showModal();input.focus();
}

class Editor extends HTMLElement {
  constructor(){
    super();this.attachShadow({mode:"open"});
    this.$=id=>this.shadowRoot.getElementById(id);
    this.warn=e=>{if(this.dirty()||this.device?.manager.dirty()){e.preventDefault();e.returnValue=""}};
  }
  connectedCallback(){
    this.start();if(this.display)this.device.start(this.display);this.timer=setInterval(()=>{this.draw();this.device?.manager.paint?.()},15000);
    window.addEventListener("beforeunload",this.warn);
  }
  disconnectedCallback(){this.device?.stop();clearInterval(this.timer);window.removeEventListener("beforeunload",this.warn)}
  set hass(v){
    const old=this.h;this.h=v;this.start();
    if(this.l?.blocks.some(b=>b.entity_id&&old?.states[b.entity_id]!==v.states[b.entity_id]))this.draw();
  }
  start(){
    if(!this.isConnected||!this.h||this.started)return;
    this.started=true;
    this.shadowRoot.innerHTML='<link rel="stylesheet" href="/epaper-display-assets/editor.css?v=3.0.1">'+
    '<header><button id="menu" aria-label="Menu">☰</button><h1>E-Paper Displays</h1><select id="display" aria-label="Display"></select><span id="status" class="muted"></span></header>'+
    '<main><nav class="actions" id="tabs"></nav><div id="management" hidden><div class="bar"><span id="notice" role="status"></span><button id="refreshPanel" class="push">Reload from Pi</button></div></div><div id="settingsPage" hidden></div><div id="filesPage" hidden></div><div id="devicePage" hidden></div><div id="eventsPage" hidden></div><div id="modesPage" hidden><nav id="modeNav" class="actions"></nav><div class="actions" id="rendererBar"><label>Renderer <select id="renderer"><option value="browser">Browser</option><option value="pi">Pi</option></select></label><button id="renderPi" class="primary" hidden>Render on Pi</button><small id="previewStatus" role="status"></small></div><div id="dashboardPage"><div class="bar"><h2>Dashboard editor</h2><span class="muted" id="msg" role="status"></span><button class="push" id="reload">Reload</button><button id="undo">Undo</button><button id="save" class="primary">Save layout</button></div>'+
    '<div id="error" role="alert"></div><div class="workspace"><section><div class="summary"><strong>800 × 480</strong><small id="dims"></small><label class="tick push" id="guideToggle"><input type="checkbox" id="guides" checked> Grid & selection</label></div>'+
    '<div class="stage"><canvas id="screen" width="800" height="480" aria-label="Layout preview"></canvas><img id="dashboardImage" alt="Dashboard rendered on Pi" hidden></div>'+
    '<p id="dragHint" class="muted">Drag across empty cells to add a block. Drag a block to move it or its lower right corner to resize.</p><div id="blocks"></div><div id="tools" class="actions"><button id="add">+ Add block</button><button id="grid">Grid settings</button></div></section><aside id="inspector"></aside></div></div><div id="modeOptions"></div><button id="viewFrame">Show current Pi screen</button><dialog id="frameDialog"><div class="bar"><h2>Last frame sent to the display</h2><button class="push" id="closeFrame">Close</button></div><p id="frameStatus"></p><img id="frameImage" alt="Last Pi screen" hidden></dialog></div></main>';
    this.$("menu").onclick=()=>this.dispatchEvent(new CustomEvent("hass-toggle-menu",{bubbles:true,composed:true}));
    this.$("display").onchange=e=>this.load(e.target.value);
    this.$("reload").onclick=()=>this.load(this.display?.entry_id);
    this.$("undo").onclick=()=>{if(this.history.length){this.l=this.history.pop();this.select(-1)}};
    this.$("save").onclick=()=>this.save();
    this.$("grid").onclick=()=>this.select(-1);
    this.$("guides").onchange=()=>this.draw();
    this.$("add").onclick=()=>this.add();
    const canvas=this.$("screen");
    canvas.onpointerdown=e=>this.down(e);
    canvas.onpointermove=e=>this.move(e);
    canvas.onpointerup=e=>this.up(e);
    canvas.onpointercancel=()=>{if(this.drag){this.l=this.drag.before;this.drag=null;this.select(-1)}};
    this.device=new DevicePanel(this);
    this.load();
  }
  dirty(){return this.l&&!same(this.l,this.original)}
  api(service,data={},response=false){
    return this.h.callWS({type:"call_service",domain:"epaper_display",service,service_data:data,return_response:response});
  }
  async load(id){
    if(this.device?.manager.busy){this.$("display").value=this.display.entry_id;return}
    if(this.display&&id!==this.display.entry_id&&this.device?.manager.dirty()&&!confirm("Discard Pi settings and rule drafts?")){this.$("display").value=this.display.entry_id;return}
    if(this.dirty()&&!confirm("Discard unsaved layout changes?")){this.$("display").value=this.display.entry_id;return}
    this.busy=true;this.refresh();
    try{
      const {response:{displays}}=await this.api("get_status",{},true);
      const d=displays.find(x=>x.entry_id===id)||displays[0];
      if(!d)throw Error("No displays loaded. Add E-Paper Display under Devices & services, then reload.");
      this.$("display").replaceChildren(...displays.map(x=>new Option(x.name+" · "+x.topic_root,x.entry_id)));
      this.$("display").value=d.entry_id;
      this.display=d;this.original=d.dashboard.layout;this.l=copy(this.original);if(this.isConnected)this.device.start(d);
      this.$("status").textContent="Last reported "+d.availability;
      this.history=[];this.select(-1);
    }catch(e){this.$("error").textContent=e.message||String(e);if(this.display)this.$("display").value=this.display.entry_id}
    finally{this.busy=false;this.refresh()}
  }
  async save(){
    this.shadowRoot.activeElement?.blur();
    if(!this.l||this.busy||validate(this.l))return;
    this.busy=true;this.refresh();
    try{
      const topic_root=this.display.topic_root;
      const {response}=await this.api("get_status",{topic_root},true);
      if(!same(response.dashboard.layout,this.original)&&!confirm("Layout changed in Home Assistant. Overwrite those changes?"))return;
      await this.api("set_dashboard",{topic_root,layout:this.l});
      this.original=copy(this.l);this.$("msg").textContent="Saved in Home Assistant";
    }catch(e){this.$("error").textContent=e.message||String(e)}
    finally{this.busy=false;this.refresh()}
  }
  refresh(){
    this.device?.manager.checkDraft();
    this.$("display").disabled=this.$("reload").disabled=!!this.busy;
    for(const name of ["events","device","modes","settings","files"]){
      this.$(name+"Tab").disabled=!this.display||this.busy;
      this.$(name+"Page").inert=!!this.busy;
    }
    this.shadowRoot.querySelector(".workspace").inert=this.busy||!this.l;
    this.$("undo").disabled=this.busy||!this.history?.length;
    this.$("save").disabled=this.busy||!this.dirty()||!!validate(this.l);
  }
  remember(before){
    if(same(before,this.l))return;
    if(this.history.length>=80)this.history.shift();
    this.history.push(before);
  }
  update(){
    this.$("msg").textContent=this.dirty()?"Unsaved changes":"";
    this.$("error").textContent=validate(this.l);
    const {rows,columns,blocks}=this.l;
    this.$("dims").textContent=columns+" × "+rows+" grid · "+blocks.length+" blocks";
    this.$("blocks").replaceChildren(...blocks.map((b,i)=>{
      const btn=el("button",b.id+" · "+b.type);btn.setAttribute("aria-pressed",i===this.i);
      btn.onclick=()=>this.select(i);return btn;
    }));
    this.draw();this.refresh();
  }
  select(i){
    this.i=i;this.update();
    const box=this.$("inspector"),b=this.l.blocks[i];
    box.replaceChildren(el("h2",b?"Block settings":"Grid settings"));
    const form=el("div");form.className="fields";box.append(form);
    const field=(obj,key,name,type="text",fallback="",wide=false)=>{
      const label=el("label",name),choices=Array.isArray(type);
      const input=el(choices?"select":type==="textarea"?"textarea":"input");
      if(choices)for(const v of type)input.add(new Option(v,v));
      else if(type!=="textarea")input.type=type;
      if(wide)label.className="wide";
      if(type==="checkbox"){input.checked=obj[key]??fallback;label.className="tick wide";label.prepend(input)}
      else{input.value=obj[key]??fallback;label.append(input)}
      if(type==="number"){
        input.min=["rows","columns","row_span","column_span"].includes(key)?1:0;
        if(key==="precision")input.max=6;
      }
      if(!choices && type!=="checkbox"){
        input.oninput=()=>{this.$("save").disabled=false;this.$("msg").textContent="Editing"};
      }
      input.onchange=()=>{
        const before=copy(this.l),value=input.value;
        if(key==="type"){
          b.type=value;b.config={};
          if(value==="clock"||value==="image"||value==="weather"||value==="calendar"){delete b.entity_id;delete b.immediate}
          if(value==="text")b.config.text="New note";
        }else if(type==="checkbox")obj[key]=input.checked;
        else if(value===""&&["precision","unit","entity_id"].includes(key)){
          delete obj[key];if(key==="entity_id")delete obj.immediate;
        }else obj[key]=type==="number"?(value===""?null:Number(value)):value;
        this.remember(before);
        if(["type","entity_id"].includes(key))this.select(i);else this.update();
      };
      form.append(label);return input;
    };
    if(!b){
      field(this.l,"columns","Columns","number");field(this.l,"rows","Rows","number");
      field(this.l,"padding","Padding (px)","number",10);field(this.l,"gap","Gap (px)","number",8);
      box.append(el("small","Positions start at zero. Shrinking the grid keeps all blocks until you move or remove them."));
      return;
    }
    const cfg=b.config??{};
    field(b,"type","Type",["clock","device","text","image","weather","calendar","graph"]);
    field(b,"id","Block ID");
    field(b,"column","Column","number");field(b,"row","Row","number");
    field(b,"column_span","Width in cells","number",1);field(b,"row_span","Height in cells","number",1);
    const option=(...args)=>{
      const inp=field(cfg,...args),change=inp.onchange;
      inp.onchange=()=>{b.config=cfg;change()};return inp;
    };
    if(b.type==="clock"){
      option("format","Time format",["24h","12h"],"24h");
      option("show_date","Show date","checkbox",true);
    }else if(b.type==="calendar"){
      option("first_day","First weekday",["Default","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"],"Default",true);
      const opacity=option("adjacent_opacity","Adjacent month opacity (%)","number",-1,true);
      opacity.min=-1;opacity.max=100;
      const note=el("small","Default and −1 inherit Calendar settings. Use 0 to hide other months. Below 140 × 112 px the block shows today's date.");
      note.className="wide";form.append(note);
    }else if(b.type==="weather"){
      const city=option("city","City (optional)","text","",true);
      city.placeholder="Kraków, PL";city.maxLength=100;
      const count=option("forecast_count","Future forecasts (0–8)","number",3,true);
      count.max=8;count.min=0;
      option("show_rain","Show precipitation probability","checkbox",true);
      const note=el("small","Blank uses the first Weather city. Forecasts use four-hour slots in Pi time and fit the block width. Use Render on Pi for actual readings.");
      note.className="wide";form.append(note);
    }else if(b.type==="image"){
      const path=option("filename","Image filename","text","",true);
      path.maxLength=255;
      form.append(picker(this.device.manager,"images",path));
      option("sizing","Image sizing",["fit","fill","stretch"],"fit",true);
      option("dither","Dither grayscale","checkbox",true);

    }else{
      option("title","Title","text","",true);
      const binding=el("div");binding.className="wide binding";
      binding.append(el("span",b.type==="text"?"Live text entity (optional)":"Entity"));
      const button=el("button");button.className="choice";
      const chosen=b.entity_id?describe(this.h,b.entity_id):null;
      button.append(el("strong",chosen?.name||"Choose an entity…"));
      if(chosen&&chosen.name!==chosen.id)button.append(el("small",chosen.id));
      const bind=id=>{
        const before=copy(this.l);
        if(id)b.entity_id=id;
        else{delete b.entity_id;delete b.immediate}
        this.remember(before);this.select(i);
      };
      button.onclick=()=>showPicker(this,b.entity_id,bind);
      binding.append(button);
      if(chosen){
        const clear=el("button","Clear");clear.onclick=()=>bind(null);binding.append(clear);
      }
      form.append(binding);
      if(b.entity_id&&!this.h.states[b.entity_id]){
        const warn=el("small","Entity currently unavailable");warn.className="wide";form.append(warn);
      }
      if(b.type==="text")option("text","Static text","textarea","",true);
      else{
        if(b.type==="graph"){
          const step=option("interval_minutes","Sample every (min)","number",15);
          step.min=1;step.max=1440;
          const count=option("samples","Readings to keep","number",96);
          count.min=2;count.max=288;
          const note=el("small");note.className="wide";form.append(note);
          const update=()=>{
            const minutes=Number(step.value)*Number(count.value);
            note.textContent="About "+(minutes>=60?Number((minutes/60).toFixed(2))+" h":minutes+" min")+
              " of history. HA samples numeric states after save, even in other modes. Render on Pi to see saved readings.";
          };
          step.addEventListener("input",update);count.addEventListener("input",update);update();
          const v=this.h.states[b.entity_id]?.state;
          if(v!=null&&!Number.isFinite(Number(v))){
            const warn=el("small","Current state is not numeric. Missing samples appear as gaps.");
            warn.className="wide";form.append(warn);
          }
        }
        option("precision","Decimals","number",b.type==="graph"?1:"");option("unit","Unit override")
      }
      if(b.entity_id)field(b,"immediate","Request immediate refresh","checkbox",false);
    }
    option("border","Show border","checkbox",true);
    const remove=el("button","Remove block");remove.className="danger";
    remove.onclick=()=>{this.rememberRemoval(i)};
    box.append(el("hr"),remove,el("p"));
    box.append(el("small","Changes stay in this tab until you save. Text fitting and time are approximate."));
  }
  rememberRemoval(i){
    const before=copy(this.l);this.l.blocks.splice(i,1);this.remember(before);this.select(-1);
  }
  hit(x,y){
    return this.l.blocks.findIndex(b=>x>=b.column&&x<b.column+span(b,"column")&&y>=b.row&&y<b.row+span(b,"row"));
  }
  add(x,y,w=1,h=1){
    const l=this.l;
    if(l.blocks.length>=64){this.$("error").textContent="64 block limit reached.";return}
    if(x===undefined){
      outer:for(let r=0;r<Math.min(l.rows,480);r++)for(let c=0;c<Math.min(l.columns,800);c++){
        if(this.hit(c,r)<0){x=c;y=r;break outer}
      }
    }
    if(x===undefined){this.$("error").textContent="No empty cell. Increase the grid or reduce a block span.";return}
    let n=1;while(l.blocks.some(b=>b.id==="block_"+n))n++;
    const before=copy(l);
    l.blocks.push({type:"text",id:"block_"+n,column:x,row:y,column_span:w,row_span:h,config:{text:"New note"}});
    this.remember(before);this.select(l.blocks.length-1);
  }
  draw(){
    const l=this.l;if(!l)return;
    const ctx=this.$("screen").getContext("2d"),g=l.gap??8;
    ctx.fillStyle="#fff";ctx.fillRect(0,0,800,480);
    this.geom=null;
    if(validate({...l,blocks:[{id:"check",type:"clock",row:0,column:0}]}))return;
    const X=axis(l.columns,800,l),Y=axis(l.rows,480,l);
    const rect=b=>[X(b.column),Y(b.row),X(b.column+span(b,"column"))-X(b.column)-g,Y(b.row+span(b,"row"))-Y(b.row)-g];
    this.geom={X,Y,rect};
    const guides=this.$("guides").checked;
    if(guides && l.columns*l.rows<=12000){
      ctx.strokeStyle="#c6d6d4";ctx.lineWidth=1;
      for(let x=0;x<l.columns;x++)for(let y=0;y<l.rows;y++){
        ctx.strokeRect(X(x)+.5,Y(y)+.5,X(x+1)-g-X(x)-1,Y(y+1)-g-Y(y)-1);
      }
    }
    l.blocks.forEach(b=>{const a=rect(b);if(a.every(Number.isFinite)&&a[2]>0&&a[3]>0)paint(ctx,b,a,this.h)});
    const b=this.drag?.newBox||l.blocks[this.i];
    if(b&&guides){
      const [x,y,w,h]=rect(b);
      ctx.strokeStyle="#008875";ctx.lineWidth=3;ctx.strokeRect(x,y,w,h);
      ctx.fillStyle="#008875";ctx.fillRect(x+w-9,y+h-9,11,11);
    }
  }
  point(e){
    const r=this.$("screen").getBoundingClientRect();
    const px=(e.clientX-r.left)*800/r.width,py=(e.clientY-r.top)*480/r.height;
    const find=(p,f,n)=>{let i=0;while(i+1<n&&f(i+1)-(this.l.gap??8)/2<=p)i++;return i};
    return {x:find(px,this.geom.X,this.l.columns),y:find(py,this.geom.Y,this.l.rows),px,py};
  }
  down(e){
    if(!this.geom||this.drag||e.button!==0)return;
    const p=this.point(e),i=this.hit(p.x,p.y);
    this.$("screen").setPointerCapture(e.pointerId);
    this.$("guides").checked=true;
    const d=this.drag={...p,i,pointer:e.pointerId,before:copy(this.l)};
    if(i>=0){
      const [x,y,w,h]=this.geom.rect(this.l.blocks[i]);
      d.resize=p.px>=x+w-Math.min(15,w*.45)&&p.py>=y+h-Math.min(15,h*.45);
    }
    this.i=i;this.draw();
  }
  move(e){
    const d=this.drag;if(!d||d.pointer!==e.pointerId||!this.geom)return;
    const {x,y}=this.point(e),b=this.l.blocks[d.i];
    if(!b)d.newBox={column:Math.min(d.x,x),row:Math.min(d.y,y),column_span:Math.abs(d.x-x)+1,row_span:Math.abs(d.y-y)+1};
    else if(d.resize){
      b.column_span=Math.max(1,x-b.column+1);b.row_span=Math.max(1,y-b.row+1);
    }else{
      const orig=d.before.blocks[d.i];
      b.column=Math.max(0,Math.min(this.l.columns-span(b,"column"),orig.column+x-d.x));
      b.row=Math.max(0,Math.min(this.l.rows-span(b,"row"),orig.row+y-d.y));
    }
    this.draw();
  }
  up(e){
    const d=this.drag;if(!d||d.pointer!==e.pointerId)return;
    this.drag=null;
    if(d.i<0){
      const a=d.newBox;
      this.add(a?.column??d.x,a?.row??d.y,a?.column_span,a?.row_span);
    }else{this.remember(d.before);this.select(d.i)}
  }
}
if(!customElements.get("epaper-display-editor"))customElements.define("epaper-display-editor",Editor);
