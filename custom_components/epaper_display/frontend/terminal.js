export class Terminal {
  constructor(manager){
    this.manager=manager;
    this.$=manager.$;
    this.reset();
    this.$("toggleConsole").onclick=()=>this.session?this.close():this.open();
    this.$("commandForm").onsubmit=e=>{e.preventDefault();this.send()};
    this.$("line").onkeydown=e=>{
      if(!["ArrowUp","ArrowDown"].includes(e.key)||!this.lines.length)return;
      e.preventDefault();
      if(this.pos===this.lines.length)this.partial=e.target.value;
      this.pos=Math.min(this.lines.length,Math.max(0,this.pos+(e.key==="ArrowUp"?-1:1)));
      e.target.value=this.lines[this.pos]??this.partial;
    };
    this.leave=()=>this.close();
  }
  reset(){
    this.lines=[];this.pos=0;
    this.$("line").value="";this.$("terminal").textContent="";
    this.$("consoleBody").hidden=true;
    this.$("toggleConsole").textContent="Open console";
  }
  write(text){
    if(!text)return;
    const out=this.$("terminal"),bottom=out.scrollHeight-out.scrollTop-out.clientHeight<30;
    out.textContent=(out.textContent+text).slice(-60000);
    if(bottom)out.scrollTop=out.scrollHeight;
  }
  open(){
    if(!this.manager.id||this.session)return;
    const session=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
    this.reset();
    this.session={session,cursor:0,turn:0};
    this.$("consoleBody").hidden=false;
    this.$("toggleConsole").textContent="Close console";
    this.ready(null);
    window.addEventListener("pagehide",this.leave);
    return this.exchange(this.session,{action:"open"});
  }
  ready(prompt){
    this.$("prompt").textContent=prompt??"Waiting…";
    this.$("line").disabled=this.$("sendLine").disabled=prompt==null;
  }
  send(){
    const s=this.session;
    if(!s||this.$("sendLine").disabled)return;
    const line=this.$("line").value;
    if(s.prompt==="> "&&/^(settings|rules)\s*$/.test(line.trim()))this.manager.consoleEdit=true;
    if(line){this.lines.push(line);if(this.lines.length>60)this.lines.shift()}
    this.pos=this.lines.length;this.$("line").value="";
    this.ready(null);
    clearTimeout(s.timer);
    s.queued={action:"input",line};
    if(!s.busy)return this.exchange(s);
  }
  async exchange(s,request){
    if(this.session!==s)return;
    s.busy=true;
    const data=request||s.queued||{action:"poll"};
    s.queued=null;
    try{
      const answer=await this.manager.request("console",{session:s.session,cursor:s.cursor,turn:s.turn,...data});
      if(this.session!==s)return;
      s.cursor=answer.cursor;s.turn=answer.turn;s.prompt=answer.prompt;
      if(answer.skipped)this.write("\n… Earlier output skipped …\n");
      this.write(answer.text);
      if(answer.done){this.close(true);return}
      if(!s.queued){
        const focus=this.$("line").disabled;
        this.ready(answer.prompt);
        if(focus&&answer.prompt!=null&&this.manager.tab==="device")this.$("line").focus();
      }
      s.busy=false;
      if(s.queued)return this.exchange(s);
      s.timer=setTimeout(()=>this.exchange(s),answer.prompt==null?300:this.manager.tab==="device"?1100:9000);
    }catch(err){
      if(this.session!==s)return;
      this.write("\n"+(err.message||err)+"\n");
      this.close(true);
    }
  }
  close(keep=false){
    const s=this.session;
    if(!s)return;
    this.session=null;clearTimeout(s.timer);
    window.removeEventListener("pagehide",this.leave);
    this.manager.request("console",{session:s.session,action:"close"}).catch(()=>{});
    this.$("toggleConsole").textContent="Open console";
    this.ready(null);this.$("prompt").textContent="Closed";
    this.$("consoleBody").hidden=!keep;
  }
}
