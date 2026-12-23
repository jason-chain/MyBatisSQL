'use strict';
chrome.runtime.onInstalled.addListener(()=>{
  chrome.contextMenus.removeAll(()=>{
    chrome.contextMenus.create({id:'restore',title:'还原 MyBatis SQL',contexts:['selection']});
  });
});
chrome.action.onClicked.addListener(tab=>chrome.sidePanel.open({windowId:tab.windowId}));
chrome.contextMenus.onClicked.addListener(async(info,tab)=>{
  if(info.menuItemId!=='restore'||!info.selectionText)return;
  const key='inbox'+tab.windowId;
  const panel=chrome.sidePanel.open({windowId:tab.windowId}).catch(()=>false);
  // Some context menus collapse line breaks. Read only the current selection.
  let text=info.selectionText;
  try{
    const [selection]=await chrome.scripting.executeScript({
      target:{tabId:tab.id,frameIds:[info.frameId??0]},
      func:()=>window.getSelection()?.toString()
    });
    const clean=s=>s.replace(/\s+/g,'');
    if(selection?.result && clean(selection.result)===clean(text))text=selection.result;
  }catch{} // Restricted pages still provide the context menu text.
  await chrome.storage.session.set({[key]:{text,id:crypto.randomUUID()}});
  if(await panel===false)await chrome.tabs.create({url:chrome.runtime.getURL('index.html#'+key)});
});
