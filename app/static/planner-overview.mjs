export function pendingProposals(data){
  return data.proposals.filter(proposal=>proposal.state==="discovered");
}

export function localQuestionAllowed(domain,source){
  return ["공부","과제","업무","개인"].includes(domain) && (!source || source.allowed);
}

export function nextDeadline(items,today){
  const next=items.map(item=>item.fields).filter(f=>f.kind==="deadline" && !f.done && f.date && f.date>=today)
    .sort((a,b)=>a.date.localeCompare(b.date))[0];
  return next?{title:next.title,date:next.date,days:(Date.parse(next.date)-Date.parse(today))/86400000}:null;
}

export function approvalResult(items,proposalId,receipt){
  const item=items.find(row=>row.proposal===proposalId);
  return item?{item,confirmedByRequest:item.id===receipt}:null;
}
