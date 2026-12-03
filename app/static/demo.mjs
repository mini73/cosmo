import {createScene} from "./space-scene.mjs";
import {camera} from "./space-state.mjs";
const el=id=>document.getElementById(id),key="gyeol-demo-v1";
const defaults=()=>({sample:false,ai:false,failure:false,points:0});
let state=defaults(),scene;
try{Object.assign(state,JSON.parse(localStorage.getItem(key)||"{}"));}catch{}
function render(action=""){
 const examples=state.sample?["네트워크 보안 강의","실습 과제 안내","개인 메모"]:[];
 el("ai").checked=state.ai;el("failure").checked=state.failure;el("points").value=state.points;
 el("records").replaceChildren(...examples.map(t=>{const li=document.createElement("li");const category=t.includes("과제")?"과제":t.includes("강의")?"공부":"개인";li.textContent=t+(state.ai?" · 규칙 분류 · "+category:"");return li;}));
 el("proposal-state").textContent=state.sample && state.ai?"실습 과제 안내 검토 · 모의 제안 1건":"0건";
 let limit="";
 if(!state.failure){
  try{
   scene??=createScene(el("canvas"),()=>{},()=>{scene=null;el("canvas").hidden=true;el("map-state").textContent=state.points+"점 · 3D 중단 · 목록 보기";el("status").textContent="3D 중단 · 예시 목록을 이용하세요.";});
   const docs=Array.from({length:state.points},(_,i)=>({id:"demo-"+i,title:"시험 점",paths:[["시험"]],position:[Math.sin(i)*12,Math.cos(i*.7)*12,(i%31)-15]}));
   scene.build([],docs,[],null,[],false);el("canvas").hidden=false;scene.render(camera());
  }catch{limit=" · 3D 사용 불가 · 목록 보기";el("canvas").hidden=true;}
 }else{el("canvas").hidden=true;limit=" · 모의 3D 실패 · 목록 보기";}
 el("doc-state").textContent=examples.length+"건";el("ai-state").textContent=state.ai?"로컬 규칙 켜짐":"꺼짐";el("map-state").textContent=state.points+"점"+limit;
 localStorage.setItem(key,JSON.stringify(state));el("status").textContent=action+" 예시 "+examples.length+"건 · 지도 시험 점 "+state.points+"개"+limit;
}
el("sample").onclick=()=>{state.sample=true;render("추가했습니다.");};
for(const id of ["ai","failure","points"])el(id).onchange=e=>{state[id]=id==="points"?Number(e.target.value):e.target.checked;render();};
el("reset").onclick=()=>{el("confirm").returnValue="";el("confirm").showModal();};
el("confirm").onclose=()=>{if(el("confirm").returnValue==="reset"){state=defaults();render("초기화했습니다.");}};
render();
