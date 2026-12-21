const el=(tag,text="")=>Object.assign(document.createElement(tag),{textContent:text});
function button(title,fn){
  const b=el("button",title); b.type="button"; b.onclick=fn; return b;
}
const size=n=>n>=1048576?(n/1048576).toFixed(1)+" MiB":Math.ceil(n/1024)+" KiB";
const CHUNK=192*1024;
const pending=new WeakMap();
function catalog(manager){
  const old=pending.get(manager);
  if(old?.id===manager.id)return old.promise;
  const job={id:manager.id,promise:manager.request("files").finally(()=>{
    if(pending.get(manager)===job)pending.delete(manager);
  })};
  pending.set(manager,job);return job.promise;
}
export function picker(manager,kind,input,override=false){
  const box=el("div"),select=el("select"),prefix=kind==="picture"?"images/":kind+"/";
  box.className="actions wide";select.setAttribute("aria-label","Choose "+kind);
  const load=async()=>{
    select.disabled=true;select.replaceChildren(new Option("Reading library…",""));
    try{
      const data=await catalog(manager);
      const rows=data.rows.filter(r=>r.key.startsWith(prefix)&&(kind!=="images"||!r.key.toLowerCase().endsWith(".json")));
      select.replaceChildren(new Option(rows.length?"Choose "+kind+"…":"No files available",""));
      for(const row of rows){
        const name=row.key.slice(prefix.length);
        select.add(new Option(name+" · "+row.state,name));
      }
      select.disabled=!rows.length;
      if(rows.some(r=>r.key===prefix+input.value))select.value=input.value;
      select.title=data.warning||"Files are copied when you save or preview";
    }catch(e){select.replaceChildren(new Option(e.message||"List unavailable",""))}
  };
  select.onchange=()=>{
    if(!select.value)return;
    if(override){
      try{
        const obj=JSON.parse(input.value||"{}");
        if(!obj||typeof obj!=="object"||Array.isArray(obj))throw Error();
        input.value=JSON.stringify({...obj,picture_image:select.value});
      }catch{alert("Enter a JSON object in overrides first.");return}
    }else input.value=select.value;
    for(const type of ["input","change"])input.dispatchEvent(new Event(type,{bubbles:true}));
  };
  box.append(select,button("Refresh",load));load();return box;
}
export function paramPicker(manager,container,action,p,f){
  const kind=p.file_kind||(action==="audio_play_sound"&&p.name==="filename"?"audio":
      action==="mode_temporary"&&p.name==="audio"?"audio":
      action==="mode_temporary"&&p.name==="overrides"?"picture":null);
  if(kind)container.append(picker(manager,kind,f,p.name==="overrides"));
}
function encode(bytes){
  let raw="";
  for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(raw);
}
export function showFiles(m){
  const page=m.$("filesPage"),id=m.id;
  m.releasePreview?.();
  let url,rows=[],busy=false;
  m.releasePreview=()=>{if(url)URL.revokeObjectURL(url);url=null};
  const section=el("section"),bar=el("div"),filter=el("input"),kind=el("select"),file=el("input"),
        list=el("div"),status=el("p"),preview=el("div"),folder=el("input");
  status.setAttribute("role","status");bar.className="actions";
  kind.setAttribute("aria-label","Filter by file type");
  kind.add(new Option("All files",""));
  const hint=el("small"),count=el("small");
  count.setAttribute("aria-live","polite");
  const imageName=name=>/\.(png|jpe?g|bmp|webp|gif)$/i.test(name);
  async function destination(f){
    if(imageName(f.name))return "images";
    if(/\.(mp3|wav|flac|ogg|aiff)$/i.test(f.name))return "audio";
    if(/\.json$/i.test(f.name)&&f.size<=1048576){
      const text=await f.text();
      try{
        const slides=JSON.parse(text)?.images;
        if(Array.isArray(slides)&&slides.length>0&&slides.length<=500&&slides.every(name=>
          typeof name==="string"&&imageName(name)&&name.length<=255&&!/[\\:]/.test(name)&&
          name.split("/").every(part=>part&&!part.startsWith("."))))return "images";
      }catch{ /* Unrecognized JSON stays in Other files. */ }
    }
    return "files";
  }
  kind.onchange=()=>{
    m.releasePreview();preview.replaceChildren();draw();
  };
  for(const [k,v] of [["images","Images & slideshows"],["audio","Audio"],["files","Other files"]])kind.add(new Option(v,k));
  filter.placeholder="Filter by filename";filter.type="search";filter.oninput=()=>draw();
  folder.placeholder="Optional subfolder";file.type="file";file.multiple=true;
  const request=(op,args)=>{
    if(m.id!==id||!section.isConnected)throw Error("Display changed");
    return m.request(op,args);
  };
  async function run(fn){
    if(busy)return;
    busy=true;bar.inert=list.inert=true;status.className="";
    try{await fn()}catch(e){status.className="danger";status.textContent=e.message||String(e)}
    finally{busy=false;bar.inert=list.inert=false}
  }
  async function reload(){
    status.textContent="Checking HA and Pi…";
    const data=await request("files");rows=data.rows;
    status.textContent=rows.length+" files · "+(data.warning?"Pi unavailable · "+data.warning:size(data.free)+" free on Pi");
    draw();
  }
  async function upload(){
    if(!file.files.length)throw Error("Choose a local file first");
    const uploaded=[];
    for(const f of file.files){
      const dir=folder.value.trim().replace(/\/+$/,"");
      const key=(await destination(f))+"/"+(dir?dir+"/":"")+f.name;
      if(!f.size||f.size>64*1024*1024)throw Error("Choose a file up to 64 MiB");
      const previous=rows.find(r=>r.key===key)?.ha?.sha;
      if(previous&&!confirm("Replace "+key+" on HA? Linked Pi copies will update on sync."))continue;
      let uid;
      for(let offset=0;offset<f.size;offset+=CHUNK){
        status.textContent="Uploading "+f.name+" · "+Math.floor(100*offset/f.size)+"%";
        const chunk=encode(new Uint8Array(await f.slice(offset,offset+CHUNK).arrayBuffer()));
        uid=await request("upload",{key,uid,chunk,offset,previous,last:offset+CHUNK>=f.size});
      }
      uploaded.push(key);
    }
    file.value="";await reload();
    if(uploaded.length){
      hint.textContent="Uploaded to "+uploaded.slice(0,4).join(", ")+(uploaded.length>4?" and "+(uploaded.length-4)+" more":"");
      if(uploaded.some(key=>(kind.value&&!key.startsWith(kind.value+"/"))||
          !key.toLowerCase().includes(filter.value.trim().toLowerCase()))){
        hint.append(" · ",button("Show all files",()=>{kind.value="";filter.value="";kind.onchange()}));
      }
    }
  }
  async function sample(row){
    m.releasePreview();preview.replaceChildren();
    const parts=[],isAudio=row.key.startsWith("audio/");
    for(let offset=0;offset<row.ha.size;offset+=CHUNK){
      status.textContent="Reading "+row.key+"…";
      const part=atob(await request("sample",{key:row.key,offset}));
      if(!part)throw Error("File changed. Refresh files.");
      parts.push(Uint8Array.from(part,c=>c.charCodeAt(0)));
    }
    const media=el(isAudio?"audio":"img");media.controls=true;
    media.style.cssText="max-height:300px;max-width:100%;display:block";
    const ext=row.key.split(".").pop().toLowerCase();
    url=URL.createObjectURL(new Blob(parts,{type:(isAudio?"audio/":"image/")+({mp3:"mpeg",jpg:"jpeg"}[ext]||ext)}));
    media.src=url;media.alt=row.key;
    preview.append(media,button("Close",()=>{preview.replaceChildren();m.releasePreview()}));status.textContent=row.key;
  }
  function draw(){
    list.replaceChildren();
    const query=filter.value.trim().toLowerCase();
    const matches=rows.filter(r=>(!kind.value||r.key.startsWith(kind.value+"/"))&&r.key.toLowerCase().includes(query));
    count.textContent=matches.length+" of "+rows.length+" files";
    hint.textContent="Uploads are sorted automatically by file type.";
    if(!matches.length)list.append(el("p",rows.length?"No matching files.":"No files available."));
    for(const r of matches){
      const row=el("div"),info=el("div");row.className="actions ruleRow";info.style.flex="1 1 240px";
      info.style.overflowWrap="anywhere";
      info.append(el("strong",r.key),el("br"),el("small",size((r.ha||r.pi).size)+" · "+r.state+
        (r.used.length?" · "+r.used.join(", "):"")));
      row.append(info);
      if(r.ha&&!r.key.startsWith("files/")&&!r.key.toLowerCase().endsWith(".json"))
        row.append(button("Preview",()=>run(()=>sample(r))));
      if(r.ha&&r.state!=="Pi unknown")row.append(button(r.state==="Conflict"?"Replace Pi copy":"Sync to Pi",()=>run(async()=>{
        if(r.state==="Conflict"&&!confirm("Overwrite the different Pi copy of "+r.key+"?"))return;
        status.textContent="Syncing "+r.key+"…";await request("copy",{key:r.key});await reload();
      })));
      if(r.pi&&!r.used.length)row.append(button("Remove from Pi",()=>run(async()=>{
        if(!confirm("Delete "+r.key+" from Pi? "+(!r.ha?"This is the only known copy.":"The HA copy will remain.")))return;
        await request("remove",{key:r.key,previous:r.pi.sha});await reload();
      })));
      list.append(row);
    }
  }
  bar.append(file,folder,button("Upload to HA",()=>run(upload)),button("Refresh",()=>run(reload)),
    button("Sync used & updated",()=>run(async()=>{status.textContent="Syncing…";await request("sync");await reload()})));
  const filters=el("div");filters.className="actions";filters.append(kind,filter,count);
  section.append(el("h2","Files"),el("p","Upload to /media/epaper or add files over Samba. Choosing a file in a rule or layout copies it to the Pi on save."),
    bar,hint,status,preview,filters,list);
  page.replaceChildren(section);run(reload);
}
