export function preparedCount(item) {
  const checks = item.fields.checks ?? [];
  return {ready: checks.filter(check => check.done).length, total: checks.length};
}

export function orderAssignments(items) {
  function hasPending(item) {
    return !item.fields.done && item.fields.checks?.some(check => !check.done);
  }
  return [...items].sort((a,b) =>
    Number(Boolean(hasPending(b))) - Number(Boolean(hasPending(a))) ||
    (a.fields.date ?? "9999-12-31").localeCompare(b.fields.date ?? "9999-12-31")
  );
}

export function savePreparation(item,index,done,save) {
  const checks = item.fields.checks.map((check,i) => i === index ? {...check,done} : check);
  return save("/items/"+item.id+"/edit",{revision:item.revision,fields:{...item.fields,checks}});
}
