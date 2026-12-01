import * as THREE from 'three';
import { OrbitControls } from './OrbitControls.js';

const azimuths = [0,45,90,135,180,225,270,315];
const elevations = [-30,0,30,60];
const distances = [.6,1,1.8];
const nearest = (v, values) => values.reduce((a,b) => Math.abs(v-b)<Math.abs(v-a)?b:a);

export function shotCoordinates(pose){
  const az=THREE.MathUtils.degToRad(pose.azimuth),el=THREE.MathUtils.degToRad(pose.elevation),radius=2.25*pose.distance;
  return {x:radius*Math.sin(az)*Math.cos(el),y:radius*Math.sin(el),z:radius*Math.cos(az)*Math.cos(el)};
}

export function closestShot(position){
  let closest, best=Infinity;
  for(const azimuth of azimuths)for(const elevation of elevations)for(const distance of distances){
    const candidate={azimuth,elevation,distance};
    const {x,y,z}=shotCoordinates(candidate);
    const error=(x-position.x)**2+(y-position.y)**2+(z-position.z)**2;
    if(error<best){best=error;closest=candidate;}
  }
  return closest;
}

export function createCameraRig(host, onChange, onZoom = () => {}) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x15141d, 12, 25);
  const view = new THREE.PerspectiveCamera(43, 1, .1, 40);
  const center = new THREE.Vector3(0,1.05,0);
  const defaultDistance = 7.6;
  const defaultDirection = new THREE.Vector3(4,2.8,5.2).normalize();
  view.position.copy(center).addScaledVector(defaultDirection,defaultDistance);
  const renderer = new THREE.WebGLRenderer({antialias:true, alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.setClearColor(0,0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.tabIndex=0;
  renderer.domElement.setAttribute('aria-label','Camera rig. Arrow keys change the shot. Page Up and Page Down change shot distance. Plus and minus zoom the preview.');
  host.prepend(renderer.domElement);
  const controls = new OrbitControls(view,renderer.domElement);
  controls.target.copy(center);
  controls.enableDamping = true;
  controls.dampingFactor = .12;
  controls.minDistance = 2.8;
  controls.maxDistance = 17;
  controls.mouseButtons.LEFT = null;
  controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
  controls.touches.ONE = null;
  controls.minPolarAngle = .04;
  controls.maxPolarAngle = Math.PI-.04;
  controls.update();
  let lastZoom;
  const reportZoom=()=>{const zoom=Math.round(defaultDistance/view.position.distanceTo(controls.target)*100);if(zoom!==lastZoom){lastZoom=zoom;onZoom(zoom);}};
  controls.addEventListener('change',reportZoom);
  scene.add(new THREE.AmbientLight(0xffffff,2));
  const light = new THREE.DirectionalLight(0xe4d9ff,3);
  light.position.set(3,8,4);scene.add(light);
  const grid = new THREE.GridHelper(18,36,0x555065,0x373243);
  grid.material.transparent = true;grid.material.opacity=.35;scene.add(grid);
  const axisOrigin=new THREE.Vector3(0,.14,0);
  scene.add(new THREE.ArrowHelper(new THREE.Vector3(1,0,0),axisOrigin,1.3,0xe797a6,.16,.1));
  scene.add(new THREE.ArrowHelper(new THREE.Vector3(0,1,0),axisOrigin,2.35,0x92d1ad,.16,.1));
  scene.add(new THREE.ArrowHelper(new THREE.Vector3(0,0,1),axisOrigin,1.3,0x9bbbe9,.16,.1));
  const base = new THREE.Mesh(new THREE.CylinderGeometry(.92,1.05,.1,64),new THREE.MeshStandardMaterial({color:0x302a41,roughness:.8}));
  base.position.y=.04;scene.add(base);
  function placeholder() {
    const canvas = document.createElement('canvas');canvas.width=canvas.height=512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle='#272237';ctx.fillRect(0,0,512,512);
    ctx.strokeStyle='#605078';ctx.lineWidth=2;
    ctx.strokeRect(24,24,464,464);
    ctx.beginPath();ctx.arc(256,222,65,0,Math.PI*2);ctx.stroke();
    ctx.beginPath();ctx.ellipse(256,222,113,39,-.55,0,Math.PI*2);ctx.stroke();
    ctx.fillStyle='#e2d7ff';ctx.font='25px Segoe UI';ctx.textAlign='center';ctx.fillText('YOUR SUBJECT',256,355);
    const texture = new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
  }
  const planeMaterial = new THREE.MeshBasicMaterial({map:placeholder(), side:THREE.DoubleSide});
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.7,1.7),planeMaterial);
  plane.position.copy(center);scene.add(plane);
  const border = new THREE.LineSegments(new THREE.EdgesGeometry(plane.geometry),new THREE.LineBasicMaterial({color:0xa68bff}));
  plane.add(border);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6,.014,8,120),new THREE.MeshBasicMaterial({color:0x8b5cf6}));
  ring.rotation.x=Math.PI/2;ring.position.y=.13;scene.add(ring);
  const clickables=[];
  azimuths.forEach(az=>{
    const dot=new THREE.Mesh(new THREE.SphereGeometry(.065,12,8),new THREE.MeshBasicMaterial({color:0x67538d}));
    const rad=THREE.MathUtils.degToRad(az);dot.position.set(2.6*Math.sin(rad),.13,2.6*Math.cos(rad));
    dot.userData={type:'azimuth-point',az};scene.add(dot);clickables.push(dot);
  });
  const azHandle = new THREE.Mesh(new THREE.SphereGeometry(.13,20,14),new THREE.MeshStandardMaterial({color:0xb79bff,emissive:0x553288,emissiveIntensity:.5}));
  azHandle.userData.type='azimuth';scene.add(azHandle);clickables.push(azHandle);
  const arcPoints=[];
  for(let i=-30;i<=60;i+=2) {const rad=THREE.MathUtils.degToRad(i);arcPoints.push(new THREE.Vector3(-2.0,center.y+1.6*Math.sin(rad),1.6*Math.cos(rad)));}
  const arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(arcPoints),new THREE.LineBasicMaterial({color:0xbe91dc}));scene.add(arc);
  const elHandle=new THREE.Mesh(new THREE.SphereGeometry(.11,16,12),new THREE.MeshStandardMaterial({color:0xd3a8eb,emissive:0x462557}));
  elHandle.userData.type='elevation';scene.add(elHandle);clickables.push(elHandle);
  const cameraRig = new THREE.Group();
  const bodyMaterial = new THREE.MeshStandardMaterial({color:0xddccff,metalness:.4,roughness:.32});
  cameraRig.add(new THREE.Mesh(new THREE.BoxGeometry(.42,.3,.25),bodyMaterial));
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(.095,.13,.21,24),new THREE.MeshStandardMaterial({color:0x947dba,metalness:.65,roughness:.22}));
  lens.rotation.x=Math.PI/2;lens.position.z=.22;cameraRig.add(lens);
  const glass=new THREE.Mesh(new THREE.CircleGeometry(.085,24),new THREE.MeshBasicMaterial({color:0x33244b,side:THREE.DoubleSide}));glass.position.z=.33;cameraRig.add(glass);
  const top=new THREE.Mesh(new THREE.BoxGeometry(.17,.08,.16),bodyMaterial);top.position.set(.02,.18,0);cameraRig.add(top);
  cameraRig.userData.type='azimuth';cameraRig.children.forEach(child=>{child.userData.type='azimuth';clickables.push(child);});scene.add(cameraRig);
  const distanceLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([center,center]),new THREE.LineBasicMaterial({color:0xc59b71,transparent:true,opacity:.7}));scene.add(distanceLine);
  const distHandle=new THREE.Mesh(new THREE.SphereGeometry(.09,16,12),new THREE.MeshStandardMaterial({color:0xefbd87,emissive:0x54331b}));
  distHandle.userData.type='distance';scene.add(distHandle);clickables.push(distHandle);
  const frustumGeometry=new THREE.BufferGeometry();
  frustumGeometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(24),3));
  const frustum=new THREE.LineSegments(frustumGeometry,new THREE.LineBasicMaterial({color:0xbaa0fc,transparent:true,opacity:.32}));scene.add(frustum);
  frustum.frustumCulled=false;
  distanceLine.frustumCulled=false;
  let pose={azimuth:0,elevation:0,distance:1};
  const displayed={...pose};
  const updateLine=(attribute,index,vector)=>attribute.setXYZ(index,vector.x,vector.y,vector.z);
  function setPose(next) {
    pose={...next};
    for(const dot of clickables)if(dot.userData.type==='azimuth-point')dot.material.color.setHex(dot.userData.az===pose.azimuth?0xe5d6ff:0x67538d);
  }
  function drawRig() {
    const az=THREE.MathUtils.degToRad(displayed.azimuth),el=THREE.MathUtils.degToRad(displayed.elevation);
    const {x,y,z}=shotCoordinates(displayed);
    cameraRig.position.set(x,center.y+y,z);cameraRig.lookAt(center);
    azHandle.position.set(2.6*Math.sin(az),.13,2.6*Math.cos(az));
    elHandle.position.set(-2,center.y+1.6*Math.sin(el),1.6*Math.cos(el));
    distHandle.position.copy(center).lerp(cameraRig.position,.68);
    const distancePositions=distanceLine.geometry.attributes.position;
    updateLine(distancePositions,1,cameraRig.position);distancePositions.needsUpdate=true;
    const frustumPositions=frustumGeometry.attributes.position;
    let index=0;
    for(const corner of [[-.7,-.7],[.7,-.7],[.7,.7],[-.7,.7]]) {
      updateLine(frustumPositions,index++,cameraRig.position);
      frustumPositions.setXYZ(index++,corner[0]*plane.scale.x,center.y+corner[1]*plane.scale.y,0);
    }
    frustumPositions.needsUpdate=true;
  }
  const raycaster=new THREE.Raycaster(), pointer=new THREE.Vector2();
  let drag=null, dragMode='shot';
  function setDragMode(mode){
    drag=null;dragMode=mode;
    controls.mouseButtons.LEFT=mode==='inspect'?THREE.MOUSE.ROTATE:null;
    controls.touches.ONE=mode==='inspect'?THREE.TOUCH.ROTATE:null;
  }
  renderer.domElement.addEventListener('pointerdown',event=>{
    if(dragMode!=='shot'||event.button!==0||!event.isPrimary)return;
    const rect=renderer.domElement.getBoundingClientRect();pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);
    raycaster.setFromCamera(pointer,view);const hit=raycaster.intersectObjects(clickables,false)[0];
    if(hit?.object.userData.type==='azimuth-point') {const next={...pose,azimuth:hit.object.userData.az};setPose(next);onChange(next);return;}
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,pose:{...pose},type:hit?.object.userData.type||'orbit'};
    renderer.domElement.setPointerCapture(event.pointerId);renderer.domElement.style.cursor='grabbing';
  });
  renderer.domElement.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;const next={...drag.pose};
    if(['orbit','azimuth'].includes(drag.type))next.azimuth=(Math.round((drag.pose.azimuth+dx*.65)/45)*45%360+360)%360;
    if(['orbit','elevation'].includes(drag.type))next.elevation=nearest(drag.pose.elevation-dy*.55,elevations);
    if(drag.type==='distance')next.distance=nearest(drag.pose.distance+(dx-dy)*.012,distances);
    if(next.azimuth!==pose.azimuth||next.elevation!==pose.elevation||next.distance!==pose.distance){setPose(next);onChange(next);}
  });
  const endDrag=event=>{if(drag?.id===event.pointerId){drag=null;renderer.domElement.style.cursor='grab';}};
  renderer.domElement.addEventListener('pointerup',endDrag);renderer.domElement.addEventListener('pointercancel',endDrag);
  renderer.domElement.addEventListener('lostpointercapture',endDrag);
  const offset=new THREE.Vector3();
  function zoom(factor){
    offset.subVectors(view.position,controls.target);
    const length=THREE.MathUtils.clamp(offset.length()*factor,controls.minDistance,controls.maxDistance);
    view.position.copy(controls.target).add(offset.setLength(length));controls.update();reportZoom();
  }
  renderer.domElement.addEventListener('keydown',event=>{
    if(['+','=','-'].includes(event.key)){
      event.preventDefault();zoom(event.key==='-'?1.22:1/1.22);return;
    }
    const next={...pose};
    const step=(value, values, direction)=>values[THREE.MathUtils.clamp(values.indexOf(value)+direction,0,values.length-1)];
    switch(event.key){
      case 'ArrowLeft': next.azimuth=(pose.azimuth+315)%360; break;
      case 'ArrowRight': next.azimuth=(pose.azimuth+45)%360; break;
      case 'ArrowUp': next.elevation=step(pose.elevation,elevations,1); break;
      case 'ArrowDown': next.elevation=step(pose.elevation,elevations,-1); break;
      case 'PageUp': next.distance=step(pose.distance,distances,-1); break;
      case 'PageDown': next.distance=step(pose.distance,distances,1); break;
      default: return;
    }
    event.preventDefault();
    setPose(next);onChange(next);
  });
  renderer.domElement.style.cursor='grab';
  const resize = new ResizeObserver(()=>{
    const {clientWidth:width,clientHeight:height}=host;
    if(!width||!height)return;
    view.aspect=width/height;
    view.updateProjectionMatrix();
    renderer.setSize(width,height,false);
  });
  resize.observe(host);
  let textureVersion=0;
  function setImage(url){
    const version=++textureVersion;
    new THREE.TextureLoader().load(url,texture=>{
      if(version!==textureVersion){texture.dispose();return;}
      texture.colorSpace=THREE.SRGBColorSpace;planeMaterial.map.dispose();planeMaterial.map=texture;planeMaterial.needsUpdate=true;
      const aspect=texture.image.width/texture.image.height;
      plane.scale.set(aspect>1?1:aspect,aspect>1?1/aspect:1,1);
      drawRig();
    });
  }
  let lastFrame;
  function animate(now){
    requestAnimationFrame(animate);if(document.hidden||host.hidden||window.creativeWorkbenchHidden)return;
    const easing=1-Math.exp(-Math.min(now-(lastFrame??now),50)/60);lastFrame=now;
    const azimuthDelta=((pose.azimuth-displayed.azimuth+540)%360+360)%360-180;
    if(Math.abs(azimuthDelta)>1e-6||displayed.elevation!==pose.elevation||displayed.distance!==pose.distance){
      displayed.azimuth+=Math.abs(azimuthDelta)<.02?azimuthDelta:azimuthDelta*easing;
      for(const key of ['elevation','distance']){
        const delta=pose[key]-displayed[key];displayed[key]+=Math.abs(delta)<.001?delta:delta*easing;
      }
      drawRig();
    }
    controls.update();renderer.render(scene,view);
  }
  drawRig();setPose(pose);reportZoom();requestAnimationFrame(animate);
  function resetView(axis){
    const direction=axis==='x'?new THREE.Vector3(1,0,0):axis==='y'?new THREE.Vector3(0,1,.04):axis==='z'?new THREE.Vector3(0,0,1):defaultDirection;
    // Clear residual orbit damping before setting an exact view.
    controls.enableDamping=false;controls.update();
    controls.target.copy(center);view.position.copy(center).addScaledVector(direction.normalize(),defaultDistance);
    controls.update();controls.enableDamping=true;reportZoom();
  }
  return {setPose,setImage,setDragMode,zoom,resetView};
}
