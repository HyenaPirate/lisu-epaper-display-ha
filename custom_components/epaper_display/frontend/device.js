import {paramPicker,showFiles} from "./files.js?v=3.0.1";
import {Terminal} from "./terminal.js?v=3.0.1";
import {Management} from "./manage.js?v=3.0.1";
/* Device controls and event history live only in this browser panel. */
const pretty = v => typeof v==="string"?v:JSON.stringify(v)??"—";
const node = (tag,text="") => Object.assign(document.createElement(tag),{textContent:text});
const labels = {
  led_id:"LED",mode_name:"Mode",on_time:"On (s)",off_time:"Off (s)",cycles:"Cycles",
  duration:"Duration (s)",frequency:"Frequency (Hz)",volume:"Volume (0–1)",
  start_delay:"Delay (s)",wait:"Wait for completion"
};
const leds = ["ledRed","ledBlue","led1","led2","led3","led4","led5"];
const defaults = ["Clock","Dashboard","OfflineDashboard","Picture"];
const led={name:"led_id",required:true,type:"str"};
const wait={name:"wait",type:"bool",default:true};
const fallback = [
  {name:"led_turn_on",parameters:[led]},
  {name:"led_turn_off",parameters:[led]},
  {name:"led_blink",parameters:[led,{name:"on_time"},{name:"off_time"},{name:"cycles"},{name:"start_delay"},wait]},
  {name:"led_flash",parameters:[led,{name:"duration"},wait]},
  {name:"audio_beep",parameters:[{name:"frequency"},{name:"duration"},{name:"volume"},wait]},
  {name:"mode_status",parameters:[]},
  {name:"mode_set",parameters:[{name:"mode_name",required:true,type:"str"}]}
];

export class DevicePanel {
  constructor(editor){
    this.editor=editor;
    this.$=editor.$;
    this.tab="modes";
    this.cleanups=[];
    this.epoch=0;
    this.history=[];
    this.modes=defaults;
    this.pending=new Map();
    this.$("tabs").innerHTML='<button id="modesTab">Modes</button><button id="eventsTab">Events</button><button id="settingsTab">Settings</button><button id="filesTab">Files</button><button id="deviceTab">Device</button>';
    this.$("devicePage").innerHTML=
      '<div class="bar"><h2>Device control</h2><small id="seen"></small><button class="push" id="sync">Refresh status</button></div>'+
      '<div class="deviceGrid"><div class="deviceStack"><section><div class="summary"><h2>Mode</h2><small id="modeText"></small></div></section>'+
      '<section><div class="summary"><h2>Pi console</h2><button class="push" id="toggleConsole">Open console</button></div><div id="consoleBody" hidden><pre id="terminal" role="log"></pre><form class="actions" id="commandForm"><span id="prompt"></span><input id="line" aria-label="Pi console input" maxlength="4096" autocomplete="off" spellcheck="false"><button class="primary" id="sendLine">Send</button></form></div></section>'+
      '<section><h2>Remote actions</h2><p id="catalog" class="muted"></p><form id="actionForm"><label>Action<select id="action"></select></label>'+
      '<small id="help"></small><div class="fields" id="params"></div><button class="primary" id="run">Run action</button></form></section>'+
      '<section><h2>Command result</h2><pre id="result" role="status">No commands sent from this panel.</pre></section></div>'+
      '<section><h2>Reported states</h2><input id="stateFilter" type="search" placeholder="Filter states" aria-label="Filter states"><div id="stateList"></div></section></div>';
    this.$("eventsPage").innerHTML='<div id="rulesPane"></div>'+
      '<div class="bar"><h2>Event monitor</h2><small id="stream"></small><button class="push" id="pause">Pause</button><button id="clear">Clear</button></div>'+
      '<section><div class="actions"><input id="searchEvents" type="search" placeholder="Filter by name or value" aria-label="Filter events"><select id="kind" aria-label="Event type"><option value="">All activity</option><option value="Event">Pi events</option><option value="Result">Action results</option></select></div><div id="log"></div></section>';
    for(const tab of ["device","events","settings","modes","files"])this.$(tab+"Tab").onclick=()=>this.show(tab);
    this.$("sync").onclick=()=>this.sync();
    this.$("action").onchange=()=>this.fields();
    this.$("actionForm").onsubmit=e=>{
      e.preventDefault();
      const args={};
      for(const [key,f] of this.inputs){
        if(f.value==="")continue;
        if(key==="overrides"){
          try{args[key]=JSON.parse(f.value)}catch{this.$("result").textContent="Overrides must be JSON";return}
          continue;
        }
        args[key]=f.type==="number"?Number(f.value):f.isBool?f.value==="true":f.value;
      }
      this.send(this.$("action").value,args);
    };
    this.$("stateFilter").oninput=()=>this.states();
    this.$("searchEvents").oninput=this.$("kind").onchange=()=>this.log();
    this.$("clear").onclick=()=>{this.history=[];this.$("log").replaceChildren();this.log()};
    this.$("pause").onclick=()=>{
      this.paused=!this.paused;
      this.$("pause").textContent=this.paused?"Resume":"Pause";
      this.log();
    };
    this.manager=new Management(editor);
    this.terminal=new Terminal(this.manager);
    this.show("modes");
  }
  show(tab){
    this.tab=tab;
    this.manager.show(tab);
    for(const t of ["device","events","settings","modes","files"]){
      this.$(t+"Tab").setAttribute("aria-pressed",t===tab);
      this.$(t+"Page").hidden=t!==tab;
    }
    if(tab!=="files"){this.manager.releasePreview?.();this.$("filesPage").replaceChildren()}
    if(tab==="files"&&this.manager.id)showFiles(this.manager);
    if(tab==="device")this.sync();
    if(tab==="events")this.log();
  }
  stop(closeConsole=true){
    this.manager.releasePreview?.();
    if(closeConsole)this.terminal.close();
    ++this.epoch;
    clearInterval(this.interval);
    for(const cancel of this.cleanups.splice(0))Promise.resolve().then(cancel).catch(()=>{});
    for(const timer of this.pending.values())clearTimeout(timer);
    this.pending.clear();
    this.syncing=false;
  }
  async start(display){
    const changed=this.d?.entry_id!==display.entry_id;
    this.stop(changed);
    const epoch=this.epoch;
    this.d=display;
    this.manager.attach(display);
    if(this.tab==="files")showFiles(this.manager);
    if(changed){
      this.terminal.reset();
      this.history=[];this.modes=defaults;this.signature=null;
      this.$("result").textContent="No commands sent from this panel.";
      this.$("log").replaceChildren();
    }
    this.render();
    this.interval=setInterval(()=>{if(this.tab==="device"&&!document.hidden)this.sync()},5000);
    this.$("stream").textContent="Connecting…";
    try{
      for(const [topic,kind] of [["epaper_display_event","Event"],["epaper_display_action_result","Result"]]){
        const off=await this.editor.h.connection.subscribeEvents(event=>{
          if(this.epoch!==epoch||event.data.entry_id!==display.entry_id)return;
          this.receive(event,kind);
        },topic);
        if(this.epoch!==epoch){await off();return}
        this.cleanups.push(off);
      }
      this.$("stream").textContent="Listening · last 100 messages";
    }catch(err){
      if(epoch===this.epoch)this.$("stream").textContent="Subscription failed. Reload the panel.";
    }
  }
  receive(event,kind){
    const {name,data}=event.data;
    const time=new Date(event.time_fired||Date.now()).toLocaleTimeString();
    const label=kind==="Result"?data?.name||name:name;
    this.history.unshift({time,kind,label,value:pretty(data)});
    this.history.length=Math.min(100,this.history.length);
    if(this.tab==="events")this.log();
    if(kind==="Result"&&this.pending.has(data?.request_id)){
      clearTimeout(this.pending.get(data.request_id));this.pending.delete(data.request_id);
      if(data.request_id===this.latest){
        this.$("result").textContent=label+" · "+(data.success?"Completed":"Failed")+"\n"+
          (data.success?(data.result_unavailable?"Result unavailable":JSON.stringify(data.result,null,2)??""):data.error||"Unknown error");
      }
      if(label==="mode_status"&&Array.isArray(data.result?.available_modes)){
        this.modes=data.result.available_modes.filter(m=>typeof m==="string");
        if(this.$("action").value==="mode_set")this.fields();
      }
      if(this.tab==="device")this.sync();
    }
  }
  async sync(){
    if(!this.d||this.syncing)return;
    const epoch=this.epoch;
    this.syncing=true;
    try{
      const {response}=await this.editor.api("get_status",{topic_root:this.d.topic_root},true);
      if(epoch!==this.epoch)return;
      this.d=response;this.render();
    }catch(err){
      if(epoch===this.epoch){this.$("seen").textContent="Status unavailable · "+(err.message||err);this.lock(true)}
    }finally{if(epoch===this.epoch)this.syncing=false}
  }
  lock(disabled){
    this.$("run").disabled=disabled;

  }
  render(){
    const d=this.d,s=d.states||{};
    this.$("status").textContent="Last reported "+d.availability;
    this.$("seen").textContent=d.last_message_at?"Last message "+new Date(d.last_message_at).toLocaleTimeString():"Waiting for MQTT";
    this.$("modeText").textContent=(s.mode_current||"No active mode")+(s.mode_switching?" → "+(s.mode_requested_name||"stopping"):"");
    const catalog=Array.isArray(d.available_actions)?d.available_actions.filter(a=>typeof a?.name==="string"&&Array.isArray(a.parameters)):[];
    this.actions=Array.isArray(d.available_actions)?catalog:fallback;
    this.$("catalog").textContent=this.actions===fallback?"Using the uploaded Pi defaults until its action list arrives.":catalog.length+" actions advertised by the Pi";
    const sig=JSON.stringify(this.actions);
    this.$("actionForm").hidden=!this.actions.length;
    if(!this.actions.length)this.signature=null;
    if(this.actions.length&&this.signature!==sig){
      this.signature=sig;
      const select=this.$("action"),old=select.value;
      select.replaceChildren(...this.actions.map(a=>new Option(a.name,a.name)));
      select.value=this.actions.some(a=>a.name===old)?old:this.actions.some(a=>a.name==="mode_status")?"mode_status":this.actions[0].name;
      this.fields();
    }
    this.lock(d.availability!=="online");
    this.states();
  }
  fields(){
    const a=this.actions.find(x=>x.name===this.$("action").value);
    const form=this.$("params");form.replaceChildren();this.inputs=[];
    this.$("help").textContent=a.description||"";
    for(const p of a.parameters){
      const key=p.name,type=String(p.type||"");
      const label=node("label",(labels[key]||key)+(p.required?" *":""));
      const bool=type.includes("bool")||key==="wait";
      const choices=key==="led_id"?leds:key==="mode_name"?this.modes:bool?["true","false"]:null;
      const f=node(choices?"select":"input");
      f.required=!!p.required;
      if(choices){
        f.isBool=bool;
        f.add(new Option(p.required?"Choose…":"Default"+(p.default!=null?" ("+p.default+")":""),""));
        for(const v of choices)f.add(new Option(v,v));
      }else{
        if(/float|int/.test(type)||["frequency","duration","volume","cycles","on_time","off_time","start_delay"].includes(key)){
          f.type="number";f.step=type.includes("int")||key==="cycles"?"1":"any";
          if(key==="volume"){f.min="0";f.max="1"}
          if(key==="cycles"){f.min="1";f.value="3"}
          if(key==="start_delay")f.min="0";
          if(["duration","frequency","on_time","off_time"].includes(key))f.min="0.000001";
        }
        f.placeholder=key==="cycles"?"Blank = continuous":String(p.default??(p.required?"Required":"Pi default"));
      }
      this.inputs.push([key,f]);label.append(f);form.append(label);paramPicker(this.manager,form,a.name,p,f);
    }
    if(a.name==="led_blink")this.$("help").textContent+=" Clear cycles for continuous blinking. Use led_turn_off to stop.";
  }
  async send(name,args){
    if(!this.d||this.d.availability!=="online")return;
    if(this.pending.size>=8){this.$("result").textContent="Waiting for eight replies. Try again later.";return}
    if(name==="mode_set"&&!confirm("Send raw mode_set without applying any draft settings?"))return;
    const id=Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,"0")).join("");
    this.latest=id;
    const out=this.$("result");
    out.textContent=name+" · Waiting for Pi…";
    this.pending.set(id,setTimeout(()=>{
      this.pending.delete(id);
      if(id===this.latest)out.textContent=name+" · No reply within 150 seconds. Execution is unconfirmed. Check Events before repeating.";
    },150000));
    try{
      await this.editor.api("send_action",{topic_root:this.d.topic_root,name,arguments:args,request_id:id});
    }catch(err){
      if(!this.pending.has(id))return;
      clearTimeout(this.pending.get(id));this.pending.delete(id);
      if(id===this.latest)out.textContent=err.message||String(err);
    }
  }
  states(){
    const q=this.$("stateFilter").value.toLowerCase();
    const rows=[];
    for(const [key,value] of Object.entries(this.d?.states||{}).sort(([a],[b])=>a.localeCompare(b))){
      if(!(key+" "+pretty(value)).toLowerCase().includes(q))continue;
      const row=node("div");row.append(node("span",key),node("strong",pretty(value)));rows.push(row);
    }
    this.$("stateList").replaceChildren(...(rows.length?rows:[node("small","No matching states")]));
  }
  log(){
    if(this.paused)return;
    const q=this.$("searchEvents").value.toLowerCase(),filter=this.$("kind").value;
    const rows=this.history.filter(x=>(!filter||filter===x.kind)&&(x.label+" "+x.value).toLowerCase().includes(q)).map(x=>{
      const row=node("div");row.append(node("small",x.time+" · "+x.kind),node("strong",x.label),node("code",x.value));return row;
    });
    this.$("log").replaceChildren(...(rows.length?rows:[node("small","No matching activity yet. Try a physical button or a mode change.")]));
  }
}
