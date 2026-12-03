// Keep a selection only until the extension's confirmation page consumes it.
const pending = new Map();
chrome.action.onClicked.addListener(async tab => {
  const key = crypto.randomUUID();
  let value;
  try {
    if (!/^https?:\/\//.test(tab.url || "")) throw Error("웹 페이지에서 실행해 주세요.");
    const [{result}] = await chrome.scripting.executeScript({target:{tabId:tab.id},
      func:() => ({title:document.title, url:location.href, text:String(getSelection())})});
    if (result.text.length > 100000) throw Error("선택 본문을 10만 자 이하로 줄여 주세요.");
    value = result;
  } catch (error) { value = {error:error.message}; }
  pending.set(key,value);
  setTimeout(() => pending.delete(key),30000);
  await chrome.tabs.create({url:chrome.runtime.getURL("popup.html#"+key)});
});
chrome.runtime.onMessage.addListener((message,sender,reply) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("popup.html#"+message.key)) return;
  const value=pending.get(message.key);
  pending.delete(message.key);
  reply(value || {error:"선택 내용이 만료되었습니다."});
});
