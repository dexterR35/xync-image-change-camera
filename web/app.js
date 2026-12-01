import { createCameraRig } from './camera.js';

const $ = id => document.getElementById(id);
const {el, button, confirm, store} = window.UI;
const AZ = ['front view','front-right quarter view','right side view','back-right quarter view','back view','back-left quarter view','left side view','front-left quarter view'];
const EL = {'-30':'low-angle shot','0':'eye-level shot','30':'elevated shot','60':'high-angle shot'};
const DIST = {'0.6':'close-up','1':'medium shot','1.8':'wide shot'};
const STORAGE = 'orbit-camera-studio-v1';
const clientId = sessionStorage.orbitClientId ||= crypto.randomUUID();
let config, model, rig, pose = {azimuth:0,elevation:0,distance:1}, mode='single', shots=[], source=null;
let results=[], active=null, busy=false, stopping=false, socket, toastTimer, manualPrompt=false;
let selectedResult=null, lockSource=false, renderStage=0, renderPercent=0, startedAt=0;
let clock, revealTimer, cancelRequest, restoring=true;
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const cameraPrompt = p => `<sks> ${AZ[p.azimuth/45]} ${EL[p.elevation]} ${DIST[String(p.distance)]}`;
const title = p => AZ[p.azimuth/45].replace(/^./,c=>c.toUpperCase());
const shotDetail = p => `${EL[p.elevation].replace(' shot','')} · ${DIST[String(p.distance)]}`;
const imageURL = (image,type='output') => '/view?'+new URLSearchParams({filename:image.filename||image.name,subfolder:image.subfolder||'',type:image.type||type});

function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,5000);}
function status(message, detail='', isError=false){
  $('status').textContent=message;
  $('status').title=detail;
  $('status').hidden=!message;
  $('status').classList.toggle('error', isError);
  if(isError && detail)$('status').textContent=message+' · '+detail;
}

function updateProgress(stage, percent, message, detail=''){
  renderStage=stage;
  renderPercent=Math.max(renderPercent, Math.round(percent));
  const overlay=$('canvas-progress');
  overlay.classList.toggle('waiting', stage===1);
  $('render-percent').textContent=renderPercent+'%';
  $('ring-fg').style.strokeDashoffset=String(276.5*(1-renderPercent/100));
  $('render-stage').textContent=message;
  $('render-detail').textContent=detail;
  overlay.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', renderPercent);
  overlay.querySelectorAll('li').forEach((item, index)=>{
    item.classList.toggle('active', index===stage);
    item.classList.toggle('done', index<stage);
  });
  const caption=$('queue-list').querySelector('[data-current] small');
  if(caption)caption.textContent=stage===1?'Waiting for ComfyUI':message+' · '+renderPercent+'%';
}

function tickClock(){
  const seconds=Math.max(0, Math.floor((Date.now()-startedAt)/1000));
  $('render-time').textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
function save(){
  if(restoring)return;
  try {localStorage.setItem(STORAGE,JSON.stringify({pose,mode,shots,source,results,active,settings:settings(),manualPrompt,prompt:$('prompt').value}));}
  catch(error){console.warn('Could not save studio state',error);}
}
function readState(){
  try{return JSON.parse(localStorage.getItem(STORAGE)||'null');}
  catch{return null;}
}
async function api(url,body){
  const response=await fetch(url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const text=await response.text();
  let data;try{data=text.trim()?JSON.parse(text):{};}catch{throw new Error(`ComfyUI returned an unexpected response (${response.status}).`);}
  if(!response.ok){
    const errors=Object.values(data.node_errors||{}).flatMap(node=>node.errors||[]).map(error=>error.details||error.message).join('; ');
    throw new Error(errors||data.error?.message||data.error||`Request failed (${response.status}).`);
  }
  return data;
}
function settings(){
  return {
    width:+$('width').value,height:+$('height').value,steps:+$('steps').value,cfg:+$('cfg').value,
    lora_strength:+$('lora-strength').value,lightning:$('lightning').checked,lightning_strength:+$('lightning-strength').value,
    seed:+$('seed').value,randomize:$('randomize').checked,seed_strategy:$('seed-strategy').value,
    sampler:'euler',scheduler:'simple',denoise:+$('denoise').value,shift:3.1,
    cfg_norm:1,negative_prompt:$('negative-prompt').value||' ',model,clip:config?.defaults.clip,vae:config?.defaults.vae,
    dequant_dtype:'default',patch_on_device:false,
    extra_prompt:$('extra-prompt').value,match_aspect:$('match-aspect').checked,variations:+$('variations').value,
  };
}
function restoreSettings(values){
  if(values?.model&&(!config||config.models.includes(values.model)))model=values.model;
  const mapping={lora_strength:'lora-strength',lightning_strength:'lightning-strength',seed_strategy:'seed-strategy',negative_prompt:'negative-prompt',extra_prompt:'extra-prompt',match_aspect:'match-aspect'};
  for(const [key,value] of Object.entries(values||{})){
    const element=$(mapping[key]||key);if(!element)continue;
    if(element.type==='checkbox')element.checked=Boolean(value);else if(element.tagName!=='SELECT'||[...element.options].some(o=>o.value===String(value)))element.value=value;
  }
  syncSettings();
}
function syncSettings(){
  const fast=$('lightning').checked;
  document.querySelectorAll('[data-profile]').forEach(button=>button.setAttribute('aria-pressed',String((button.dataset.profile==='lightning')===fast)));
  const longSide=Math.max(+$('width').value,+$('height').value);
  document.querySelectorAll('[data-resolution]').forEach(button=>button.setAttribute('aria-pressed',String(+button.dataset.resolution===longSide)));
  $('target-size').textContent=source?`${$('width').value} × ${$('height').value} · PNG`:'No image selected';
  renderButton();
}
function setProfile(profile){
  const fast=profile==='lightning';$('lightning').checked=fast;$('steps').value=fast?4:40;$('cfg').value=fast?1:4;$('lora-strength').value=fast?1:.9;
  syncSettings();save();
}
function setPose(next){
  pose={azimuth:+next.azimuth,elevation:+next.elevation,distance:+next.distance};
  $('shot-title').textContent=title(pose);$('shot-detail').textContent=shotDetail(pose);
  if(!manualPrompt)$('prompt').value=cameraPrompt(pose);
  rig?.setPose(pose);
  $('dimensions').textContent=`${title(pose)} · ${shotDetail(pose)}`;
  $('dimensions').hidden=false;
  save();
}
function setMode(next){
  mode=next;
  document.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
  $('multi-panel').hidden=mode!=='multi';
  $('variation-field').hidden=mode!=='single';
  renderButton();save();
}
function renderButton(){
  const variations=+$('variations').value;
  const label=mode==='multi'?(shots.length?`Generate ${shots.length} angle${shots.length===1?'':'s'}`:'Generate angles'):
    (variations===1?'Generate angle':`Generate ${variations} variations`);
  const needsModel=!config||config.missing.some(name=>$('lightning').checked||!name.includes('Lightning-4steps'));
  $('render').textContent=busy?'Generating…':active?'Resume generation':label;
  $('render').disabled=busy||lockSource||needsModel||(!active&&(!source||(mode==='multi'&&!shots.length)));
  $('render').classList.toggle('busy',busy);
  $('canvas-progress').hidden=!busy;
  document.querySelector('.preview').classList.toggle('is-rendering',busy);
  $('stop').disabled=stopping;
  $('export').disabled=busy||lockSource||!source||needsModel;
  $('image-file').disabled=busy||lockSource;
  $('sample').disabled=busy||lockSource;
  $('reuse-image').disabled=busy||lockSource;
  $('reuse-settings').disabled=busy;
  $('clear-results').disabled=busy||!results.length;
  $('clear-shots').disabled=busy;
  $('add-shot').disabled=busy;
}
function renderShots(){
  $('shot-count').textContent=shots.length+' shots';
  $('shot-list').replaceChildren(...shots.map((shot,index)=>el('li',{},
    el('span',{text:`${title(shot)} · ${shot.elevation}° · ${shot.distance}×`}),
    button({icon:'x',variant:'ghost icon',title:'Remove '+title(shot),onClick:()=>{
      if(busy)return;
      shots.splice(index,1);
      renderShots();
    }}))));
  renderButton();save();
}
function addShot(next=pose){
  if(shots.some(p=>p.azimuth===next.azimuth&&p.elevation===next.elevation&&p.distance===next.distance))return;
  shots.push({...next});
}
function preset(name){
  shots=[];
  if(name==='quarters'||name==='orbit'){for(let az=0;az<360;az+=name==='quarters'?90:45)addShot({...pose,azimuth:az});}
  if(name==='elevations')for(const elevation of [-30,0,30,60])addShot({...pose,elevation});
  if(name==='all')for(const distance of [.6,1,1.8])for(const elevation of [-30,0,30,60])for(let azimuth=0;azimuth<360;azimuth+=45)addShot({azimuth,elevation,distance});
  renderShots();
}
function fitDimensions(longSide=1024){
  let width=longSide,height=longSide;
  if($('match-aspect').checked&&source?.width&&source?.height){const ratio=source.width/source.height;if(ratio>=1)height=Math.max(256,Math.round(longSide/ratio/16)*16);else width=Math.max(256,Math.round(longSide*ratio/16)*16);}
  $('width').value=width;$('height').value=height;
  syncSettings();save();
}
async function setSource(image,fit=true){
  const url=imageURL(image,'input');
  const loaded=new Image();loaded.src=url;await loaded.decode();
  source={...image,filename:image.filename||image.name,width:loaded.naturalWidth,height:loaded.naturalHeight};
  $('source-thumb').style.backgroundImage=`url("${url}")`;
  $('source-thumb').classList.add('has-image');
  $('file-name').textContent=source.displayName||source.filename;
  $('file-name').title=$('file-name').textContent;
  $('source-detail').textContent=`${source.width} × ${source.height}`;
  rig?.setImage(url);
  if(fit)fitDimensions(Math.max(+$('width').value,+$('height').value));
  if(!busy)status('');
  syncSettings();save();
}
async function upload(file){
  if(!file)return;if(busy||lockSource){toast('Wait for the current render before changing the source.');return;}
  if(file.type ? !file.type.startsWith('image/') : !/\.(png|jpe?g|webp|bmp)$/i.test(file.name)){toast('Choose an image file.');return;}
  await loadSource(()=>uploadImage(file,file.name),file.name);
  $('image-file').value='';
}
async function uploadImage(file,name){
  const form=new FormData();
  form.append('image',file,crypto.randomUUID()+'_'+name.replace(/[^a-zA-Z0-9._-]/g,'_'));
  form.append('subfolder','camera_studio');form.append('type','input');
  const response=await fetch('/upload/image',{method:'POST',body:form});
  if(!response.ok)throw new Error('Image upload failed.');
  return {...await response.json(),displayName:name};
}
async function loadSource(read, name){
  if(busy||lockSource)return;
  lockSource=true;renderButton();status('Uploading source image',name);
  try{
    await setSource(await read());
  }catch(error){status('Upload failed',error.message,true);}
  finally{lockSource=false;renderButton();}
}
function renderResults(){
  $('download-all').disabled=!results.length;
  $('clear-results').disabled=busy||!results.length;
  const tiles=results.slice().reverse().map((result,index)=>{
    const label=resultLabel(result);
    const tile=el('button',{type:'button',class:'history-item',dataset:{id:result.id},
      title:label+' · '+shotDetail(result.pose),'aria-label':'Compare '+label,'aria-haspopup':'dialog',onClick:()=>openResult(result)},
      el('img',{src:imageURL(result.image),loading:'lazy',decoding:'async',alt:'',
        onLoad:event=>event.target.classList.add('loaded')}));
    return el('li',{style:{'--d':Math.min(index,8)*.04+'s'}},
      el('div',{class:'history-frame'},tile),
      el('span',{class:'history-cap',text:label}));
  });
  $('history-list').replaceChildren(...(tiles.length?tiles:[
    el('li',{class:'history-empty',text:'Completed renders appear here.'})
  ]));
  markSelected();
}
function resultLabel(result){
  return title(result.pose)+(result.variation?' · '+result.variation:'');
}
function markSelected(){
  for(const tile of $('history-list').querySelectorAll('[data-id]')){
    tile.classList.toggle('current',tile.dataset.id===selectedResult?.id);
  }
}
function openResult(result){
  selectedResult=result;
  const url=imageURL(result.image);
  $('compare-result').src=url;
  $('compare-original').src=imageURL(result.source,'input');
  $('download').href=url;
  $('download').download=result.image.filename;
  $('result-title').textContent=resultLabel(result)+' · Before and after';
  $('compare-slider').value=50;
  updateCompare();
  markSelected();
  $('result-dialog').showModal();
}
function updateCompare(){
  const slider=$('compare-slider');
  const value=Number(slider.value);
  $('comparison-frame').style.setProperty('--split',value+'%');
  slider.style.setProperty('--fill',value+'%');
  slider.setAttribute('aria-valuetext',`${value}% before, ${100-value}% after`);
}
function setPanel(panel){
  const queue=panel==='queue';
  $('queue-panel').hidden=!queue;
  $('history-scroll').hidden=queue;
  $('queue-tab').setAttribute('aria-pressed',String(queue));
  $('history-tab').setAttribute('aria-pressed',String(!queue));
}
function showHistory(open){
  document.querySelector('.workbench').classList.toggle('no-history',!open);
  $('history-toggle').setAttribute('aria-pressed',String(open));
  $('history').inert=!open;
  store.set('camera.history',open);
}
function renderQueue(){
  const jobs=active?.jobs||[];
  $('queue-count').textContent=jobs.filter(job=>!job.complete).length;
  const rows=jobs.flatMap((job,index)=>{
    if(job.complete)return [];
    const current=busy&&index===active.index;
    const caption=current?(renderStage===1?'Waiting for ComfyUI':'Generating · '+renderPercent+'%'):
      (busy?'Queued':index===active.index?'Ready to resume':'Pending');
    return [el('li',{class:'card queue-job','data-current':current},
      el('img',{src:imageURL(active.source,'input'),alt:'',loading:'lazy'}),
      el('span',{class:'queue-caption'},el('span',{text:resultLabel(job)+' · '+shotDetail(job.pose)}),el('small',{text:caption})))];
  });
  $('queue-list').replaceChildren(...(rows.length?rows:[el('li',{class:'history-empty',text:'The queue is empty.'})]));
}
function validation(){
  const invalid=document.querySelector('input:invalid,textarea:invalid,select:invalid');if(invalid){invalid.closest('details')?.setAttribute('open','');invalid.reportValidity();return false;}return true;
}
function shotBody(shot,snapshot=active?.settings){
  return {...snapshot,...shot.pose,distance:String(shot.pose.distance),image:(active?.source||source).subfolder?`${(active?.source||source).subfolder}/${(active?.source||source).filename}`:(active?.source||source).filename,
    seed:shot.seed,prompt_override:shot.override||''};
}
async function waitForResult(job,index){
  let failures=0,missing=0;
  while(true){
    if(stopping)throw new Error('Render stopped.');
    try{
      const history=await api('/history/'+job.promptId);const item=history[job.promptId];
      if(stopping)throw Object.assign(new Error('Generation canceled.'),{renderFailure:true});
      if(item){
        if(item.status?.status_str!=='success'){
          const error=item.status?.messages?.find(message=>message[0]==='execution_error')?.[1];
          throw Object.assign(new Error(error?.exception_message||'ComfyUI could not finish this render. Check its console for details.'),{renderFailure:true});
        }
        const image=item.outputs?.['17']?.images?.[0];if(!image)throw Object.assign(new Error('The render finished without an output image.'),{renderFailure:true});
        return image;
      }
      const queue=await api('/queue');const running=queue.queue_running?.some(item=>item[1]===job.promptId),pending=queue.queue_pending?.some(item=>item[1]===job.promptId);
      failures=0;
      if(!running&&!pending){if(++missing>=12)throw Object.assign(new Error('This render is no longer in the ComfyUI queue. It may have been cleared or the server restarted.'),{renderFailure:true});}
      else missing=0;
      if(!stopping&&pending&&renderStage<2)updateProgress(1,renderPercent,`Shot ${index+1} of ${active.jobs.length} queued`,'Waiting for ComfyUI');
      if(!stopping&&running&&renderStage<2)updateProgress(2,renderPercent,`Generating shot ${index+1} of ${active.jobs.length}`,'Loading models and encoding the source');
    }catch(error){
      if(error.renderFailure)throw error;
      if(++failures>20)throw new Error('ComfyUI is unreachable. Start ComfyUI and refresh this page to reconnect.');
      if(!stopping)updateProgress(renderStage,renderPercent,'Reconnecting to ComfyUI',`Connection attempt ${failures}`);
    }
    await sleep(1500);
  }
}
async function runJobs(){
  if(busy||!active)return;
  const plan=active;
  busy=true;stopping=false;renderPercent=0;
  cancelRequest=null;
  plan.startedAt||=Date.now();
  startedAt=plan.startedAt;
  tickClock();clock=setInterval(tickClock,1000);
  status('');
  if(!$('history').inert)setPanel('queue');
  renderButton();
  try{
    for(let i=0;i<plan.jobs.length;i++){
      const job=plan.jobs[i];if(job.complete)continue;
      plan.index=i;
      updateProgress(job.promptId?1:0,i/plan.jobs.length*100,`Preparing shot ${i+1} of ${plan.jobs.length}`,title(job.pose));
      renderQueue();save();
      if(stopping)break;
      if(!job.promptId){
        const graph=await api('/camera-studio/api/graph',shotBody(job));job.cameraPrompt=graph.camera_prompt;
        if(stopping)break;
        job.promptId=crypto.randomUUID();job.submitting=true;save();
        await api('/prompt',{prompt_id:job.promptId,prompt:graph.prompt,client_id:clientId,extra_data:{camera_studio:{pose:job.pose,seed:job.seed,source:plan.source.filename}}});
      }
      job.submitting=false;save();
      if(stopping)break;
      const image=await waitForResult(job,i);
      if(!results.some(result=>result.id===job.promptId))results.push({id:job.promptId,image,pose:job.pose,variation:job.variation,source:plan.source,prompt:job.cameraPrompt,settings:{...plan.settings,seed:job.seed},created:new Date().toISOString()});
      job.complete=true;renderResults();save();
      if(stopping)break;
    }
    if(!stopping){
      updateProgress(3,100,'Generation complete');
      if(!$('result-dialog').open){
        selectedResult=results.at(-1)||null;
        markSelected();
      }
      setPanel('history');
      const canvas=$('dropzone');
      clearTimeout(revealTimer);
      canvas.classList.add('revealed');
      revealTimer=setTimeout(()=>canvas.classList.remove('revealed'),900);
      status(plan.jobs.length===1?'Angle ready':`${plan.jobs.length} angles ready`);
    }else status('Generation canceled');
    active=null;
  }catch(error){
    if(stopping)status('Generation canceled');
    else status('Generation failed',error.message,true);
    // Keep a disconnected job available for recovery after a refresh.
    if(!error.message.includes('unreachable'))active=null;
  }finally{
    if(stopping)await cancelJob(plan.jobs[plan.index]);
    clearInterval(clock);
    busy=false;stopping=false;renderButton();renderQueue();save();
  }
}
async function start(){
  if(busy||lockSource||$('render').disabled)return;
  if(active){await runJobs();return;}
  if(!source||!validation())return;
  const chosen=mode==='single'?Array.from({length:+$('variations').value},()=>({...pose})):shots.map(shot=>({...shot}));
  if(!chosen.length){toast('Add at least one angle.');return;}
  const snapshot=settings();const baseSeed=snapshot.randomize?Math.floor(Math.random()*2147483647):snapshot.seed;
  $('seed').value=baseSeed;snapshot.seed=baseSeed;
  const jobs=chosen.map((shot,index)=>{
    const variation=mode==='single'&&chosen.length>1 ? index+1 : null;
    const increment=variation||snapshot.seed_strategy==='increment' ? index : 0;
    const seed=mode==='multi'&&snapshot.seed_strategy==='random' ? Math.floor(Math.random()*2147483647) :
      Number((BigInt(baseSeed)+BigInt(increment))%9007199254740992n);
    return {pose:shot,seed,variation,override:mode==='single'&&manualPrompt?$('prompt').value:''};
  });
  active={source:{...source},settings:snapshot,jobs,index:0};save();await runJobs();
}
function stop(){
  if(!active||stopping)return;
  stopping=true;renderButton();
  updateProgress(renderStage,renderPercent,'Canceling generation');
  const job=active.jobs[active.index];
  if(!job?.submitting)void cancelJob(job);
}
function cancelJob(job){
  if(!job?.promptId||job.complete)return;
  return cancelRequest??=(async()=>{
    try{
      await api('/queue',{delete:[job.promptId]});
      await api('/interrupt',{prompt_id:job.promptId});
    }catch(error){toast(error.message);}
  })();
}
function connectSocket(){
  socket=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/ws?clientId=${clientId}`);
  socket.binaryType='arraybuffer';
  socket.onclose=()=>setTimeout(connectSocket,2500);
  socket.onerror=()=>socket.close();
  socket.onmessage=event=>{
    if(typeof event.data!=='string'||!busy||!active||stopping)return;
    const message=JSON.parse(event.data),data=message.data;
    const job=active.jobs[active.index];if(data?.prompt_id&&data.prompt_id!==job?.promptId)return;
    const label=`Generating shot ${active.index+1} of ${active.jobs.length}`;
    if(message.type==='progress'){
      if(data.max>0){
        const fraction=Math.min(1,Math.max(0,data.value/data.max));
        const progress=(active.index+fraction*.98)/active.jobs.length*100;
        updateProgress(2,progress,label,`${title(job.pose)} · Sampling step ${data.value} / ${data.max}`);
      }
    }
    if(message.type==='executing'&&data.node){
      const names={'1':'Loading the image model','2':'Applying camera LoRA','3':'Applying Lightning LoRA','6':'Loading the text encoder','7':'Loading the VAE','10':'Encoding the camera prompt and source','11':'Encoding the negative prompt','14':'Encoding source image','15':'Sampling the new viewpoint','16':'Decoding your image','17':'Saving your render'};
      if(names[data.node])updateProgress(['16','17'].includes(String(data.node))?3:2,renderPercent,label,names[data.node]);
    }
  };
}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
async function exportWorkflow(){
  if(!source||!validation())return;
  try{
    const graph=await api('/camera-studio/api/graph',{...settings(),...pose,distance:String(pose.distance),image:source.subfolder?`${source.subfolder}/${source.filename}`:source.filename,prompt_override:manualPrompt?$('prompt').value:''});
    downloadBlob(new Blob([JSON.stringify(graph.prompt,null,2)],{type:'application/json'}),'xync-camera-workflow-api.json');
    toast('API workflow exported. It can also be loaded in ComfyUI.');
  }catch(error){toast(error.message);}
}
async function downloadAll(){
  try{
    $('download-all').disabled=true;const response=await fetch('/camera-studio/api/zip',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({images:results.map(result=>result.image)})});
    if(!response.ok){const data=await response.json();throw new Error(data.error||'Could not create ZIP.');}
    downloadBlob(await response.blob(),'xync-camera-renders.zip');
  }catch(error){toast(error.message);}finally{$('download-all').disabled=!results.length;}
}

function bind(){
  $('image-file').addEventListener('change',event=>upload(event.target.files[0]));
  for(const zone of [$('dropzone'),$('settings')]){
    zone.addEventListener('dragover',event=>{
      if(!event.dataTransfer.types.includes('Files'))return;
      event.preventDefault();
      event.dataTransfer.dropEffect=busy||lockSource?'none':'copy';
      if(!busy&&!lockSource)zone.classList.add('dragging');
    });
    zone.addEventListener('dragleave',event=>{
      if(!zone.contains(event.relatedTarget))zone.classList.remove('dragging');
    });
    zone.addEventListener('drop',event=>{
      event.preventDefault();
      zone.classList.remove('dragging');
      upload(event.dataTransfer.files[0]);
    });
  }
  $('sample').onclick=()=>loadSource(()=>api('/camera-studio/api/example',{}),'Sample image');
  document.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>setMode(button.dataset.mode));
  document.querySelectorAll('[data-profile]').forEach(button=>button.onclick=()=>setProfile(button.dataset.profile));
  document.querySelectorAll('[data-resolution]').forEach(button=>button.onclick=()=>fitDimensions(+button.dataset.resolution));
  document.querySelectorAll('[data-rig-mode]').forEach(button=>button.onclick=()=>{
    rig?.setDragMode(button.dataset.rigMode);
    document.querySelectorAll('[data-rig-mode]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
  });
  document.querySelectorAll('[data-rig-axis]').forEach(button=>button.onclick=()=>rig?.resetView(button.dataset.rigAxis));
  document.querySelectorAll('[data-rig-zoom]').forEach(button=>button.onclick=()=>rig?.zoom(button.dataset.rigZoom==='in'?1/1.22:1.22));
  $('rig-fit').onclick=()=>rig?.resetView();
  $('reset-camera').onclick=()=>{manualPrompt=false;setPose({azimuth:0,elevation:0,distance:1});rig?.resetView();};
  $('rig-fullscreen').hidden=!document.fullscreenEnabled;
  $('rig-fullscreen').onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await $('dropzone').requestFullscreen();
    }catch(error){toast(error.message);}
  };
  document.addEventListener('fullscreenchange',()=>{
    const full=document.fullscreenElement===$('dropzone');
    $('rig-fullscreen').setAttribute('aria-pressed',String(full));
    $('rig-fullscreen').textContent=full?'Exit full screen':'Full screen';
  });
  $('add-shot').onclick=()=>{addShot();renderShots();};
  document.querySelectorAll('[data-preset]').forEach(button=>button.onclick=()=>{if(!busy)preset(button.dataset.preset);});
  $('clear-shots').onclick=()=>{shots=[];renderShots();};
  $('prompt').oninput=()=>{manualPrompt=true;save();};$('auto-prompt').onclick=()=>{manualPrompt=false;setPose(pose);};
  $('match-aspect').onchange=()=>fitDimensions(Math.max(+$('width').value,+$('height').value));
  $('settings').addEventListener('change',event=>{
    if(event.target.id==='image-file')return;
    syncSettings();save();
  });
  $('settings-reset').onclick=()=>{
    $('settings').reset();
    model=config?.defaults.model;
    manualPrompt=false;setPose(pose);fitDimensions();syncSettings();save();
  };
  $('settings').noValidate=true;
  $('settings').onsubmit=event=>{event.preventDefault();void start();};
  $('stop').onclick=stop;$('export').onclick=exportWorkflow;$('download-all').onclick=downloadAll;
  $('queue-tab').onclick=()=>setPanel('queue');
  $('history-tab').onclick=()=>setPanel('history');
  $('history-toggle').onclick=()=>showHistory($('history-toggle').getAttribute('aria-pressed')!=='true');
  $('history-refresh').onclick=()=>{
    if(!busy&&!lockSource){
      const saved=readState();
      if(saved?.results)results=saved.results;
      if(selectedResult&&!results.some(result=>result.id===selectedResult.id)){
        selectedResult=null;
      }
    }
    renderResults();renderQueue();
  };
  $('clear-results').onclick=async()=>{
    const accepted=await confirm($('history').querySelector('.history-head'),{
      message:'Clear render history?',confirmLabel:'Clear',danger:true,popover:true
    });
    if(!accepted||busy)return;
    results=[];selectedResult=null;
    renderResults();save();
  };
  $('result-close').onclick=()=>$('result-dialog').close();
  $('reuse-image').onclick=()=>{
    const result=selectedResult;
    $('result-dialog').close();
    return loadSource(async()=>{
      const response=await fetch(imageURL(result.image));
      if(!response.ok)throw new Error('Render image unavailable.');
      return uploadImage(await response.blob(),result.image.filename);
    },result.image.filename);
  };
  $('reuse-settings').onclick=()=>{
    if(!selectedResult||busy)return;
    restoreSettings(selectedResult.settings);
    manualPrompt=false;setPose(selectedResult.pose);
    $('result-dialog').close();
    toast('Camera and generation settings restored.');
  };
  $('compare-slider').oninput=updateCompare;
}

async function loadConfig(){
  config=await api('/camera-studio/api/config');
  if(!config.models.includes(model))model=config.defaults.model;
  renderButton();
}

async function init(){
  const stored=readState();
  try{
    rig=createCameraRig($('viewport'),setPose,zoom=>{$('rig-zoom-value').textContent=zoom+'%';});
  }catch(error){
    console.warn(error);
    $('stage').hidden=true;
    $('view-tools').hidden=true;
    $('placeholder').hidden=false;
  }
  bind();
  showHistory(store.get('camera.history',true));
  shots=stored?.shots||[];
  results=stored?.results||[];
  selectedResult=results.at(-1)||null;
  active=stored?.active||null;
  restoreSettings(stored?.settings);
  manualPrompt=Boolean(stored?.manualPrompt);
  if(manualPrompt)$('prompt').value=stored.prompt;
  lockSource=Boolean(stored?.source);
  setPose(stored?.pose||pose);setMode(stored?.mode||'single');
  renderShots();renderResults();renderQueue();renderButton();
  let restoreSource;
  if(stored?.source){
    restoreSource=setSource(stored.source,false).catch(error=>status('Source image unavailable',error.message,true))
      .finally(()=>{
        lockSource=false;
        restoring=false;
        renderButton();
      });
  }else{
    restoring=false;
  }
  connectSocket();
  while(!config){
    try{await loadConfig();}
    catch(error){
      status('Connecting to ComfyUI',error.message);
      await sleep(2500);
    }
  }
  document.addEventListener('camera-config-changed',()=>loadConfig().catch(()=>{}));
  await restoreSource;
  if($('status').textContent==='Connecting to ComfyUI')status('');
  if(active&&!$('render').disabled)void runJobs();
}
init();
