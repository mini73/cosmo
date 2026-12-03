// Use the top layer so a picker also works in an open editor or a scrolling card.
export function pickerPanel(anchor, name, role, alignTo = anchor) {
  const panel = document.createElement("div");
  panel.className = "cosmo-picker";
  panel.popover = "auto";
  panel.setAttribute("role", role);
  panel.setAttribute("aria-label", name);
  panel.id = "picker-" + crypto.randomUUID();
  anchor.setAttribute("aria-controls", panel.id);
  anchor.setAttribute("aria-haspopup", role);
  anchor.setAttribute("aria-expanded", "false");
  function place() {
    const box = alignTo.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    const below = height - box.bottom - 10, above = box.top - 10;
    const up = below < panel.scrollHeight && above > below;
    panel.style.maxHeight = Math.max(44, up ? above : below) + "px";
    panel.style.minWidth = Math.min(box.width, width - 16) + "px";
    panel.style.left = Math.max(8, Math.min(box.left, width - panel.offsetWidth - 8)) + "px";
    panel.style.top = (up ? Math.max(4, box.top - panel.offsetHeight - 4) : box.bottom + 4) + "px";
  }
  let listeners;
  panel.addEventListener("beforetoggle", e => {
    const open = e.newState === "open";
    anchor.setAttribute("aria-expanded", String(open));
    listeners?.abort();
    if (open) {
      listeners = new AbortController();
      window.addEventListener("resize", place, {signal:listeners.signal});
      document.addEventListener("scroll", event => {
        if (!panel.contains(event.target)) place();
      }, {capture:true,signal:listeners.signal});
    }
  });
  function show() {
    panel.showPopover({source:anchor});
    place();
  }
  return {panel, show, place};
}

export function formatSuggestions(input) {
  const list = input.list;
  if (!list || !HTMLElement.prototype.showPopover) return;
  const {panel, show} = pickerPanel(input, "파일 형식 추천", "listbox");
  input.removeAttribute("list");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  document.body.append(panel);
  let index = -1;
  function highlight(next) {
    index = next;
    for (const [i, row] of [...panel.children].entries()) row.toggleAttribute("data-active", i === index);
    const row = panel.children[index];
    if (row) {
      input.setAttribute("aria-activedescendant", row.id);
      row.scrollIntoView({block:"nearest"});
    } else input.removeAttribute("aria-activedescendant");
  }
  function commit(row) {
    input.value = row.textContent;
    input.dispatchEvent(new Event("input", {bubbles:true}));
    input.dispatchEvent(new Event("change", {bubbles:true}));
    panel.hidePopover();
  }
  function open() {
    const matches = [...list.options].filter(o => o.value.toLowerCase().includes(input.value.trim().toLowerCase()));
    highlight(-1);
    panel.replaceChildren(...matches.map((option, i) => {
      const row = document.createElement("div");
      row.textContent = option.value;
      row.id = panel.id + "-" + i;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(input.value === option.value));
      row.onpointerdown = e => e.preventDefault();
      row.onclick = () => commit(row);
      return row;
    }));
    if (matches.length) show();
    else panel.hidePopover();
  }
  input.addEventListener("click", open);
  input.addEventListener("input", open);
  input.addEventListener("blur", () => panel.hidePopover());
  panel.addEventListener("beforetoggle", e => { if (e.newState === "closed") highlight(-1); });
  input.addEventListener("keydown", e => {
    if (e.isComposing) return;
    if (["ArrowDown","ArrowUp"].includes(e.key)) {
      e.preventDefault();
      if (!panel.matches(":popover-open")) open();
      if (panel.children.length) highlight(e.key === "ArrowDown" ? Math.min(index+1,panel.children.length-1) : index < 0 ? panel.children.length-1 : Math.max(0,index-1));
    } else if (panel.matches(":popover-open") && e.key === "Enter" && index >= 0) {
      e.preventDefault(); commit(panel.children[index]);
    } else if (panel.matches(":popover-open") && e.key === "Escape") {
      e.preventDefault(); panel.hidePopover();
    }
  });
}

const iso = date => date.toISOString().slice(0,10);
function shifted(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}
function control(text, name, action) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = text;
  b.setAttribute("aria-label", name); b.onclick = action;
  return b;
}

function temporalPanel(input, caption, open) {
  const label = input.labels[0];
  const name = label.textContent.trim();
  const wrapper = document.createElement("div");
  wrapper.className = "date-field";
  const trigger = control("", name+" "+caption+" 열기", open);
  trigger.className = "date-trigger";
  trigger.dataset.kind = input.type;
  label.before(wrapper); wrapper.append(label, trigger);
  const picker = pickerPanel(trigger, name+" 선택", "dialog",input);
  (input.closest("dialog") || document.body).append(picker.panel);
  function dismiss(){
    picker.panel.hidePopover();
    if(trigger.isConnected)trigger.focus();
  }
  picker.panel.addEventListener("keydown",e=>{
    if(e.key!=="Escape")return;
    e.stopPropagation();
    // Let the browser dismiss the nested month/hour picker first.
    if(picker.panel.querySelector("select:open"))return;
    e.preventDefault();dismiss();
  });
  input.addEventListener("keydown",e=>{
    if(e.altKey&&e.key==="ArrowDown"){e.preventDefault();open();}
  });
  function commit(value) {
    if(input.disabled||input.readOnly)return;
    input.value=value;
    input.dispatchEvent(new Event("input",{bubbles:true}));
    input.dispatchEvent(new Event("change",{bubbles:true}));
    dismiss();
  }
  return {...picker,commit};
}

export function datePicker(input) {
  if (!HTMLElement.prototype.showPopover || input.type !== "date" || !input.labels?.length) return;
  const {panel,show,place,commit} = temporalPanel(input,"달력",open);
  panel.classList.add("date-picker");
  const header = document.createElement("div"), grid = document.createElement("div"), footer = document.createElement("div");
  header.className="date-head"; grid.className="date-grid"; footer.className="date-foot";
  const month=document.createElement("select"), year=document.createElement("input");
  month.setAttribute("aria-label","월"); year.type="number"; year.min="1"; year.max="9999";
  year.setAttribute("aria-label","연도");
  for(let i=1;i<=12;i++)month.add(new Option(i+"월",String(i-1)));
  let cursor, today;
  year.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();setMonth();grid.querySelector('button[tabindex="0"]')?.focus();}};
  function inRange(value){return (!input.min || value>=input.min) && (!input.max || value<=input.max);}
  function select(value) {
    if (input.disabled || input.readOnly || (value && !inRange(value))) return;
    commit(value);
  }
  function display(focusDay=false) {
    const m=cursor.getUTCMonth(), first=new Date(cursor);
    first.setUTCDate(1); month.value=String(m);year.value=String(cursor.getUTCFullYear());
    grid.replaceChildren();
    for(const w of "월화수목금토일"){
      const label=document.createElement("span");label.textContent=w;label.setAttribute("aria-hidden","true");grid.append(label);
    }
    for(let i=0;i<(first.getUTCDay()+6)%7;i++)grid.append(document.createElement("i"));
    for(let d=first;d.getUTCMonth()===m;d=shifted(d,1)){
      const value=iso(d), day=control(String(d.getUTCDate()),value,()=>select(value));
      day.dataset.date=value; day.disabled=!inRange(value);
      day.tabIndex=value===iso(cursor)?0:-1;
      day.setAttribute("aria-pressed",String(value===input.value));
      if(value===today)day.setAttribute("aria-current","date");
      grid.append(day);
    }
    if(panel.matches(":popover-open"))place();
    if(focusDay)grid.querySelector('button[tabindex="0"]')?.focus();
  }
  function moveMonth(delta) {
    const first=new Date(cursor);first.setUTCDate(1);first.setUTCMonth(first.getUTCMonth()+delta);
    if(first.getUTCFullYear()<1||first.getUTCFullYear()>9999)return;
    cursor=first;display();
  }
  const prev=control("‹","이전 달",()=>moveMonth(-1)), next=control("›","다음 달",()=>moveMonth(1));
  header.append(prev,year,month,next);
  function setMonth(){
    if(!year.value || !year.validity.valid)return;
    cursor.setUTCFullYear(Number(year.value),Number(month.value),1);display();
  }
  month.onchange=setMonth;year.onchange=setMonth;
  const todayButton=control("오늘","오늘",()=>select(today));
  footer.append(control("지우기","날짜 지우기",()=>select("")),todayButton);
  panel.append(header,grid,footer);
  grid.onkeydown=e=>{
    const steps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    if(!(e.key in steps)||!e.target.dataset.date)return;
    e.preventDefault();
    const dest=shifted(new Date(e.target.dataset.date+"T00:00:00Z"),steps[e.key]);
    if(dest.getUTCFullYear()<1||dest.getUTCFullYear()>9999||!inRange(iso(dest)))return;
    cursor=dest;display(true);
  };
  function open(){
    if(input.disabled||input.readOnly)return;
    if(panel.matches(":popover-open")){panel.hidePopover();return;}
    today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date());
    let value=input.value||today;
    if(input.min&&value<input.min)value=input.min;
    if(input.max&&value>input.max)value=input.max;
    cursor=new Date(value+"T00:00:00Z");todayButton.disabled=!inRange(today);
    display();show();grid.querySelector('button[tabindex="0"]')?.focus();
  }
}

export function timePicker(input) {
  if (!HTMLElement.prototype.showPopover || input.type !== "time" || !input.labels?.length) return;
  const {panel,show,commit} = temporalPanel(input,"시각",open);
  panel.classList.add("time-picker");
  function unit(name,count) {
    const list=document.createElement("select");
    list.setAttribute("aria-label",name);
    for(let i=0;i<count;i++){
      const number=String(i).padStart(2,"0");
      list.add(new Option(number+name,number));
    }
    return list;
  }
  const hour=unit("시",24), minute=unit("분",60);
  const footer=document.createElement("div");
  footer.className="date-foot";
  footer.append(control("지우기","시각 지우기",()=>commit("")),
    control("적용","시각 적용",()=>commit(hour.value+":"+minute.value)));
  panel.append(hour,minute,footer);
  function open() {
    if(input.disabled||input.readOnly)return;
    if(panel.matches(":popover-open")){panel.hidePopover();return;}
    [hour.value,minute.value]=(input.value||"00:00").split(":");
    show();hour.focus();
  }
}
