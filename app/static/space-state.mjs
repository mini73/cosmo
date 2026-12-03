export const camera=()=>({x:0,y:0,z:0,yaw:0,pitch:.12,radius:58});
export function matches(path,state){
  return !state.hidden.includes(path[0]) && state.path.every((part,i)=>part===path[i]);
}
export function visible(docs,state){
  const q=state.query.trim().toLowerCase();
  return docs.filter(d=>d.paths.some(p=>matches(p,state)) &&
    (!q || [d.title,d.id,d.format,...d.paths.flat()].join(" ").toLowerCase().includes(q)));
}
export class Navigation{
  constructor(saved){
    this.state=saved || {path:[],selected:null,query:"",hidden:[],camera:camera(),history:[]};
    this.serial=0;this.pending=null;this.free=null;
  }
  snapshot(){const {history,...view}=this.state;return structuredClone(view);}
  begin(path){
    this.cancel();this.exitFree();
    this.pending={id:++this.serial,path,before:this.snapshot()};
    return this.serial;
  }
  finish(id,pose=camera()){
    if(this.pending?.id!==id)return false;
    const {path,before}=this.pending;
    this.state.history.push(before);this.state.path=path;this.state.selected=null;this.state.camera=pose;
    this.pending=null;return true;
  }
  cancel(){if(this.pending){Object.assign(this.state,this.pending.before);this.pending=null;this.serial++;}}
  back(){this.cancel();this.exitFree();const old=this.state.history.pop();if(old)Object.assign(this.state,old);}
  enterFree(){this.cancel();if(!this.free)this.free=structuredClone(this.state.camera);}
  exitFree(){if(this.free){this.state.camera=this.free;this.free=null;}}
}

export function selectionNeighbors(selected,edges){
  const neighbors=new Set();
  if(!selected)return neighbors;
  neighbors.add(selected);
  for(const edge of edges){
    if(edge.source===selected)neighbors.add(edge.target);
    if(edge.target===selected)neighbors.add(edge.source);
  }
  return neighbors;
}

// Interpolate only the orbit center and distance, preserving the user's viewing angle.
export function documentFocus({x,y,z,radius}, [targetX,targetY,targetZ]){
  const distance=Math.min(radius,18);
  return progress=>{
    const t=Math.max(0,Math.min(1,progress));
    const ease=t*t*(3-2*t);
    return {x:x+(targetX-x)*ease,y:y+(targetY-y)*ease,z:z+(targetZ-z)*ease,
      radius:radius+(distance-radius)*ease};
  };
}

export function framePositions(points,orientation,aspect){
  if(!points.length)return {...orientation};
  const low=[...points[0]],high=[...points[0]];
  for(const point of points)for(let i=0;i<3;i++){
    low[i]=Math.min(low[i],point[i]);
    high[i]=Math.max(high[i],point[i]);
  }
  const [x,y,z]=low.map((v,i)=>(v+high[i])/2);
  let bound=0;
  for(const [px,py,pz] of points)bound=Math.max(bound,Math.hypot(px-x,py-y,pz-z));
  const halfAngle=Math.atan(Math.tan(25*Math.PI/180)*Math.min(1,Math.max(.1,aspect)));
  return {...orientation,x,y,z,radius:Math.max(18,(bound+4)/Math.sin(halfAngle))};
}
