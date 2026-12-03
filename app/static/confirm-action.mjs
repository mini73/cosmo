// Resolve only after the user chooses. Escape and dismissal preserve the current item.
export function confirmAction(question, action) {
  const dialog=document.createElement("dialog");
  const title=document.createElement("h2"), form=document.createElement("form");
  title.textContent=question;
  title.id="confirm-"+crypto.randomUUID();
  dialog.setAttribute("aria-labelledby",title.id);
  dialog.className="action-confirm";
  form.method="dialog";
  const cancel=document.createElement("button");
  cancel.value="cancel";cancel.textContent="취소";cancel.autofocus=true;
  const confirm=document.createElement("button");
  confirm.value="confirm";confirm.textContent=action;
  form.append(cancel,confirm);dialog.append(title,form);
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.addEventListener("close",()=>{
      const accepted=dialog.returnValue==="confirm";
      dialog.remove();resolve(accepted);
    },{once:true});
    dialog.showModal();
  });
}
