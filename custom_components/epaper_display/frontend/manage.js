import {picker} from "./files.js?v=3.0.0";
import {rulesPane} from "./rules.js?v=3.0.0";

const modes=["Clock","Dashboard","OfflineDashboard","Picture"];
const modeKey=(mode,key)=>mode==="Picture"?key==="picture_image":mode==="Clock"?key.startsWith("clock_"):
  mode==="Dashboard"?key==="dashboard_refresh_interval":key.startsWith("dashboard_");
const node=(tag,text="")=>Object.assign(document.createElement(tag),{textContent:text});
function button(label,fn,style=""){
  const b=node("button",label);b.type="button";b.className=style;b.onclick=fn;return b;
}
function group(...children){
  const g=node("div");g.className="actions";g.append(...children);return g;
}
export class Management {
  constructor(editor){
    this.e=editor;this.$=editor.$;this.mode="Dashboard";this.category="Modes";this.version=0;
    this.revision=0;
    this.$("renderer").onchange=()=>this.updateRenderer();
    this.$("renderPi").onclick=()=>this.renderPi();
    this.$("refreshPanel").onclick=()=>this.load();
    this.$("closeFrame").onclick=()=>this.$("frameDialog").close();
    this.$("viewFrame").onclick=async()=>{
      const img=this.$("frameImage"),status=this.$("frameStatus"),dialog=this.$("frameDialog");
      const seq=this.frameSeq=(this.frameSeq||0)+1;
      img.hidden=true;status.textContent="Reading screen…";dialog.showModal();
      try{
        const data=await this.request("frame");
        if(seq!==this.frameSeq)return;
        img.src="data:image/png;base64,"+data;img.hidden=false;
        status.textContent="Retrieved "+new Date().toLocaleTimeString();
      }catch(e){if(seq===this.frameSeq)status.textContent=e.message||String(e)}
    };
  }
  dirty(){
    return !!this.rule||!!this.menu&&Object.keys(this.draft).some(k=>this.draft[k]!==this.menu.settings[k]);
  }
  attach(d){
    if(this.id!==d.entry_id){
      this.version++;this.loading=false;this.$("refreshPanel").disabled=false;this.id=d.entry_id;this.menu=null;this.rule=null;this.busy=false;
      this.draft={};this.paint=null;this.revision++;this.$("renderer").value="browser";
      for(const id of ["modeOptions","settingsPage","rulesPane"])this.$(id).replaceChildren();
      this.status("");
    }
    this.show(this.tab);
  }
  show(tab){
    this.tab=tab;
    this.$("management").hidden=!["modes","events","settings"].includes(tab);
    if(this.$("management").hidden||!this.id||this.busy)return;
    if(tab==="modes")this.renderModes();
    else this.paint=null;
    if(this.consoleEdit&&this.menu){
      if(!this.dirty()&&!this.loading){this.consoleEdit=false;this.load()}
      else if(this.dirty())this.status("Console edits may have changed Pi settings or rules. Reload after reviewing your draft.");
    }
    if(!this.menu){this.load();return}
    if(tab==="settings")this.renderSettings();
    if(tab==="events")rulesPane(this);
  }
  status(text,bad=false){
    this.$("notice").textContent=text;
    this.$("notice").className=bad?"danger":"muted";
  }
  async request(operation,args={}){
    const msg={type:"epaper_display/manage",entry_id:this.id,operation,args};
    return (await this.e.h.callWS(msg)).value;
  }
  async task(fn){
    if(this.busy||this.loading)return;
    const version=this.version;
    this.busy=true;this.status("Waiting for Pi…");
    this.$("display").disabled=true;
    for(const name of ["events","device","modes","settings","files"])this.$(name+"Tab").disabled=true;
    for(const id of ["modesPage","settingsPage","rulesPane","refreshPanel"])this.$(id).inert=true;
    try{await fn()}
    catch(e){
      if(version===this.version){
        const text=e.message||String(e);
        this.status(text,true);
      }
    }finally{
      if(version===this.version){
        this.busy=false;this.$("display").disabled=this.e.busy;
        for(const name of ["events","device","modes","settings","files"])this.$(name+"Tab").disabled=false;
        for(const id of ["modesPage","settingsPage","rulesPane","refreshPanel"])this.$(id).inert=false;
      }
    }
  }
  async load(){
    if(this.loading||this.busy)return;
    if(this.dirty()&&!confirm("Discard unsaved Pi settings and rule edits?"))return;
    const version=this.version;
    this.loading=true;this.$("refreshPanel").disabled=true;this.status("Reading Pi settings…");
    try{
      const data=await this.request("read");
      if(version!==this.version)return;
      this.consoleEdit=false;this.menu=data;this.draft={...data.settings};this.rule=null;
      this.status("");this.show(this.tab);
    }catch(e){if(version===this.version)this.status(e.message||String(e),true)}
    finally{if(version===this.version){this.loading=false;this.$("refreshPanel").disabled=false}}
  }
  keys(){
    return Object.keys(this.menu.definitions);
  }
  changes(keys){
    return Object.fromEntries(keys.filter(k=>this.draft[k]!==this.menu.settings[k]).map(k=>[k,this.draft[k]]));
  }
  fields(keys,edit){
    const box=node("div");box.className="settingFields";
    for(const k of keys){
      const def=this.menu.definitions[k],row=node("label",k.replaceAll("_"," "));
      const choices=def.choices||(def.type==="bool"?[true,false]:null);
      const f=node(choices?"select":"input");
      if(choices)for(const v of choices)f.add(new Option(String(v),String(v)));
      else if(["int","float"].includes(def.type)){
        f.type="number";f.required=true;f.step=def.type==="int"?"1":"any";
        if(def.minimum!=null)f.min=def.minimum;
        if(def.maximum!=null)f.max=def.maximum;
      }
      f.value=this.draft[k]??"";
      const changed=()=>{
        this.draft[k]=def.type==="bool"?f.value==="true":f.type==="number"?(f.value===""?null:Number(f.value)):f.value;
        row.classList.toggle("edited",this.draft[k]!==this.menu.settings[k]);edit();
      };
      f.oninput=changed;
      row.classList.toggle("edited",this.draft[k]!==this.menu.settings[k]);
      const reset=button("Default",e=>{e.preventDefault();f.value=def.default;changed()});
      reset.title=String(def.default);
      row.append(group(f,reset),node("small",def.description||""));box.append(row);if(k==="picture_image")box.append(picker(this,"picture",f));
    }
    return box;
  }
  previewArgs(){
    const mode=this.mode;
    return {mode,expected:this.menu.settings,changes:this.changes(this.keys().filter(k=>modeKey(mode,k))),
      ...(mode==="Dashboard"?{layout:this.e.l}:{})};
  }
  checkDraft(){
    if(this.previewDraft&&this.menu&&this.previewDraft!==JSON.stringify(this.previewArgs())){
      this.updateRenderer();
    }
  }
  updateRenderer(){
    const pi=this.$("renderer").value==="pi",dashboard=this.mode==="Dashboard";
    this.revision++;this.previewDraft=null;
    this.$("renderPi").hidden=!pi;
    this.$("renderPi").disabled=!this.menu;
    this.$("previewStatus").textContent=pi?"Click Render on Pi to preview this draft without updating the screen.":"";
    this.$("guideToggle").hidden=this.$("dragHint").hidden=pi;
    this.$("screen").hidden=pi;
    this.$("dashboardImage").hidden=true;
    if(this.canvas){
      this.canvas.hidden=pi;this.hint.hidden=pi;this.image.hidden=true;
    }
    if(!pi&&dashboard&&this.e.l)this.e.draw();
    if(!pi)this.paint?.();
  }
  async renderPi(){
    if(!this.menu||this.$("renderer").value!=="pi")return;
    const args=this.previewArgs(),rev=++this.revision;
    const img=this.mode==="Dashboard"?this.$("dashboardImage"):this.image;
    const status=this.$("previewStatus");
    this.previewDraft=JSON.stringify(args);
    this.$("renderPi").disabled=true;
    status.textContent="Rendering on Pi…";
    try{
      const data=await this.request("preview",args);
      if(this.revision!==rev)return;
      this.checkDraft();
      if(this.revision!==rev)return;
      img.src="data:image/png;base64,"+data;img.hidden=false;
      status.textContent="Pi preview · "+new Date().toLocaleTimeString()+
        (this.mode==="Dashboard"?" · Switch to Browser to drag blocks.":this.mode==="OfflineDashboard"?" · Last known sensor values":"");
    }catch(err){
      if(this.revision===rev){img.hidden=true;status.textContent=err.message||String(err)}
    }finally{
      if(this.revision===rev)this.$("renderPi").disabled=false;
    }
  }
  renderModes(){
    const mode=this.mode,page=this.$("modeOptions"),dashboard=mode==="Dashboard";
    this.$("modeNav").replaceChildren(...modes.map(m=>{
      const b=button(m,()=>{this.mode=m;this.renderModes()});
      b.setAttribute("aria-pressed",m===mode);return b;
    }));
    this.$("dashboardPage").hidden=!dashboard;
    page.className=dashboard?"":"workspaceModes";page.replaceChildren();
    this.paint=null;this.canvas=null;
    if(!dashboard){
      const left=node("section"),canvas=node("canvas");
      canvas.width=800;canvas.height=480;canvas.setAttribute("aria-label",mode+" preview");
      this.canvas=canvas;this.image=node("img");this.image.alt=mode+" rendered on Pi";
      this.hint=node("small","Browser preview · Fonts and sensor values may differ on the Pi.");
      left.append(canvas,this.image,this.hint);
      page.append(left);
      this.paint=()=>{if(!canvas.hidden)paint(canvas,mode,this.draft,this.e.device.d?.states||{})};
    }
    this.updateRenderer();
    if(!this.menu)return;
    const keys=this.keys().filter(k=>modeKey(mode,k));
    const box=node("section"),save=button("Save settings only",()=>this.commit(keys));
    const apply=button("Apply & switch",()=>this.commit(keys,mode),"primary");
    const mark=()=>{save.disabled=!Object.keys(this.changes(keys)).length;this.checkDraft();this.paint?.()};
    box.append(node("h2",mode+" settings"),this.fields(keys,mark),group(save,apply));
    page.append(box);mark();
  }
  commit(keys,mode){
    const changes=this.changes(keys);
    if(mode==="Dashboard"&&this.e.dirty()){this.status("Save the dashboard draft first.",true);return}
    const prompt=mode?"Save these mode settings and request "+mode+"? The current mode will restart if already selected.":
      "Save "+Object.keys(changes).length+" settings on the Pi?"+
      (Object.keys(changes).some(k=>k.startsWith("mqtt_"))?" MQTT changes may prevent remote access on restart.":"");
    if(!confirm(prompt))return;
    this.task(async()=>{
      const values=await this.request(mode?"apply":"save",{changes,expected:this.menu.settings,mode,
        ...(mode==="Dashboard"?{saved_layout:this.e.original}:{})});
      this.menu.settings=values;
      for(const k of keys)this.draft[k]=values[k];
      this.status(mode?"Requested "+mode+". Check Device for activation.":"Saved on Pi");
    }).then(()=>this.show(this.tab));
  }
  renderSettings(){
    const groups={};
    for(const key of this.keys()){
      const prefix=key.split("_")[0];
      const category=({clock:"Modes",dashboard:"Modes",mode:"Modes",sensor:"Sensors",led:"LEDs",mqtt:"MQTT"})[prefix]||
        prefix[0].toUpperCase()+prefix.slice(1);
      (groups[category]??=[]).push(key);
    }
    const keys=groups[this.category]||this.keys();
    const tabs=Object.keys(groups).map(k=>{
      const b=button(k,()=>{this.category=k;this.renderSettings()});
      b.setAttribute("aria-pressed",k===this.category);return b;
    });
    const box=node("section");
    const save=button("Save category",()=>this.commit(keys),"primary");
    const mark=()=>save.disabled=!Object.keys(this.changes(keys)).length;
    const reset=button("Reset all settings",()=>{
      if(!confirm("Replace all draft values with Pi defaults, including MQTT? Review and save to persist."))return;
      for(const k of this.keys())this.draft[k]=this.menu.definitions[k].default;
      this.renderSettings();
    });
    box.append(group(...tabs),node("p","Mode settings share the Modes draft. Startup settings take effect on restart."),
      this.fields(keys,mark),group(save,button("Discard category",()=>{
        for(const k of keys)this.draft[k]=this.menu.settings[k];this.renderSettings();
      }),button("Save all changes",()=>this.commit(this.keys())),reset));
    this.$("settingsPage").replaceChildren(box);mark();
  }
}

function paint(canvas,mode,d,s){
  const c=canvas.getContext("2d"),now=new Date();
  c.fillStyle="white";c.fillRect(0,0,800,480);c.fillStyle="black";
  c.textBaseline="middle";c.textAlign="center";c.lineWidth=2;
  const time=now.toTimeString();
  const font=(path,size)=>{
    const mono=/mono/i.test(path),serif=/serif/i.test(path);
    c.font=(/bold/i.test(path)?"bold ":"")+Math.min(1600,Math.max(1,size))+"px "+
      (mono?'"DejaVu Sans Mono",monospace':serif?'"DejaVu Serif",serif':'"DejaVu Sans",sans-serif');
  };
  if(mode==="Picture"){font("",28);c.fillText(d.picture_image||"Choose an image",400,210);c.fillText("Use Render on Pi for a preview",400,265);return}
  if(mode==="Clock"){
    font(d.clock_time_font||"Mono-Bold",d.clock_time_size||220);
    c.fillText(time.slice(0,5),400,192);
    font(d.clock_date_font,d.clock_date_size||32);
    c.fillText(now.toLocaleDateString("en-GB",{weekday:"long",day:"2-digit",month:"long",year:"numeric"}),400,336);
    return;
  }
  const label=()=>font(d.dashboard_text_font,d.dashboard_label_size||22);
  font(d.dashboard_text_font,d.dashboard_title_size||28);
  c.textAlign="left";c.fillText("SYSTEM MONITOR",20,32);
  label();c.textAlign="right";c.fillText("Updated: "+time.slice(0,8),780,30);
  c.fillRect(20,55,760,2);c.textAlign="center";
  [["Temperature","temperature_c","°C"],["Humidity","humidity_percent","%"],["Pressure","pressure_hpa","hPa"],
   ["CPU Usage","cpu_usage_percent","%"],["CPU Temperature","cpu_temperature_c","°C"],["RAM Usage","ram_usage_percent","%"]]
    .forEach(([name,key,unit],i)=>{
      const x=20+260*(i%3),y=75+195*Math.floor(i/3),v=s["sensor_"+key];
      c.strokeRect(x,y,240,175);label();c.fillText(name,x+120,y+35);
      font(d.dashboard_text_font,d.dashboard_value_size||38);
      c.fillText(v==null||!Number.isFinite(+v)?"N/A":Number(v).toFixed(1)+" "+unit,x+120,y+105);
    });
}
