chrome.action.onClicked.addListener(async () => {
    const url = chrome.runtime.getURL("index.html");
    const tabs = await chrome.tabs.query({ url: url });
    if (tabs.length) {
        await chrome.tabs.update(tabs[0].id, { active: true });
        await chrome.windows.update(tabs[0].windowId, { focused: true });
        return;
    }
    await chrome.tabs.create({ url: url });
});
