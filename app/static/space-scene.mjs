import {selectionNeighbors} from "./space-state.mjs";
const T=globalThis.THREE;
function hash(s){let n=2166136261;for(const c of s)n=Math.imul(n^c.charCodeAt(0),16777619);return n>>>0;}
export function groupColor(name){return "hsl("+hash(name)%360+",56%,47%)";}
export function formatMark(doc){return doc.link?"URL":(doc.format||"파일").toUpperCase();}
function cluster(path){
  const k=path.join("/"),a=hash("angle"+k)*.00001,r=10+hash("radius"+k)%9;
  return [Math.cos(a)*r,(hash("height"+k)%100)/9-5,Math.sin(a)*r];
}
export function filePosition(doc,flat){
  const center=cluster(doc.paths[0] || []);
  return doc.position.map((n,i)=>flat && i===2?0:center[i]+n*.74);
}
export function createScene(canvas,onSelect,onLoss){
  if(!T)throw new Error("로컬 3D 라이브러리를 읽지 못했습니다.");
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(50,1,.1,1500);
  scene.background=new T.Color(0x0d1020);
  scene.add(new T.HemisphereLight(0xffffff,0x8899bb,2));
  const root=new T.Group();scene.add(root);
  const documentSphere=new T.SphereGeometry(.72,48,32);
  const labelUp=new T.Vector3();
  let picks=[],locations=new Map(),segments=0,ring=null,selectedLabel=null;
  function clear(){
    root.traverse(o=>{if(o.geometry!==documentSphere)o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose();});
    root.clear();picks=[];locations=new Map();segments=0;ring=null;selectedLabel=null;
  }
  function mark(key,p,color,size,group,label,dim){
    const geo=group?new T.IcosahedronGeometry(size,1):documentSphere;
    const m=new T.Mesh(geo,new T.MeshStandardMaterial({color:dim?0x343d61:color}));
    m.position.fromArray(p);m.userData.key=key;root.add(m);picks.push(m);locations.set(key,m.position);
    const c=document.createElement("canvas");c.width=512;c.height=80;
    const ctx=c.getContext("2d");if(!group){ctx.fillStyle="#181c35";ctx.fillRect(0,0,c.width,c.height);}
    ctx.fillStyle="#ffffff";ctx.font=group?"32px sans-serif":"32px sans-serif";ctx.textAlign="center";ctx.fillText(label,c.width/2,54,c.width-4);
    const sprite=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c),depthTest:false,transparent:true,opacity:dim ? .36 : 1}));
    sprite.position.copy(m.position);sprite.position.y+=size+1;sprite.scale.set(group?14:10,group?2.2:1.55,1);root.add(sprite);
    return sprite;
  }
  function build(docs,edges,selected,path,flat){
    clear();
    const neighbors=selectionNeighbors(selected,edges);
    const dim=key=>!!selected && !neighbors.has(key);
    for(const d of docs){
      const parent=d.paths[0] || [];
      const inCategory=d.paths.some(p=>path.every((part,i)=>part===p[i]));
      const label=mark(d.id,filePosition(d,flat),d.id===selected?0xf2c66d:groupColor(parent[0]||"미분류"),1,false,d.title,dim(d.id)||!inCategory);
      label.visible=inCategory || d.id===selected;
      if(d.id===selected)selectedLabel=label;
    }
    if(flat){for(const obj of root.children)obj.position.z=0;}
    for(const edge of edges){
      const a=locations.get(edge.source),b=locations.get(edge.target);if(!a||!b)continue;
      const inferred=edge.kind==="similar",membership=edge.kind==="membership";
      const ambient=selected && edge.source!==selected && edge.target!==selected;
      const color=ambient?0x353e61:membership?0x78c9a2:0xf2c66d;
      const material=inferred?new T.LineDashedMaterial({color:ambient?0x353e61:0xb4a8ff,dashSize:.5,gapSize:.35}):
        new T.LineBasicMaterial({color});
      const line=new T.Line(new T.BufferGeometry().setFromPoints([a,b]),material);line.computeLineDistances();root.add(line);segments++;
      if(edge.kind==="reference"){
        const dir=new T.Vector3().subVectors(b,a).normalize();
        root.add(new T.ArrowHelper(dir,b.clone().addScaledVector(dir,-1.3),1.1,color,.7,.5));
      }
    }
    const pos=locations.get(selected);
    if(pos){
      ring=new T.Mesh(new T.TorusGeometry(1.04,.055,8,96),new T.MeshBasicMaterial({color:0xf2c66d}));
      ring.position.copy(pos);root.add(ring);
    }
    canvas.dataset.nodes=String(picks.length);canvas.dataset.selected=pos?selected:"";canvas.dataset.edges=String(segments);
  }
  function render(c){
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
    if(renderer.domElement.width!==Math.floor(w*renderer.getPixelRatio()) || renderer.domElement.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false);
    camera.aspect=w/h;camera.updateProjectionMatrix();
    camera.position.set(c.x+c.radius*Math.cos(c.pitch)*Math.sin(c.yaw),c.y+c.radius*Math.sin(c.pitch),c.z+c.radius*Math.cos(c.pitch)*Math.cos(c.yaw));
    camera.lookAt(c.x,c.y,c.z);
    if(ring){
      ring.quaternion.copy(camera.quaternion);
      if(selectedLabel){
        // Keep the format just above the ring, including at the closest camera distance.
        const worldPerPixel=2*camera.position.distanceTo(ring.position)*Math.tan(camera.fov*Math.PI/360)/h;
        const height=Math.min(1.9,34*worldPerPixel);
        selectedLabel.scale.set(6.4*height,height,1);
        selectedLabel.position.copy(ring.position).addScaledVector(labelUp.set(0,1,0).applyQuaternion(camera.quaternion),1.1+height/2+3*worldPerPixel);
      }
    }
    renderer.render(scene,camera);
  }
  const ray=new T.Raycaster();
  function pick(x,y){
    const r=canvas.getBoundingClientRect();ray.setFromCamera({x:(x-r.left)/r.width*2-1,y:1-(y-r.top)/r.height*2},camera);
    const hit=ray.intersectObjects(picks)[0];if(hit)onSelect(hit.object.userData.key);
  }
  canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();onLoss("WebGL 컨텍스트가 중단됐습니다.");},{once:true});
  return {build,render,pick,position:key=>locations.get(key)?.toArray(),dispose(){clear();documentSphere.dispose();renderer.dispose();}};
}
