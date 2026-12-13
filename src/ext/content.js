(function () {
    "use strict";

    const EX = globalThis.EX;
    if (!EX || !EX.trigger || !EX.template) return;
    if (document.documentElement.hasAttribute("data-expand-app")) return;

    const KEY = "expand.db.v1";

    let snippets = [];
    let folders = [];
    let index = EX.trigger.buildIndex([]);
    let settings = { excludedHosts: "", suggest: true, theme: "system", timezone: "", globals: {} };
    let formOpen = false;
    let panel = null;
    let suppressOnce = false;

    function apply(raw) {
        if (!raw) return;
        let db;
        try {
            db = typeof raw === "string" ? JSON.parse(raw) : raw;
        } catch (err) {
            return;
        }
        if (!db || !Array.isArray(db.snippets)) return;
        snippets = db.snippets.filter((s) => s && s.abbr && s.body);
        folders = Array.isArray(db.folders) ? db.folders : [];
        settings = Object.assign({ excludedHosts: "", suggest: true, theme: "system", timezone: "", globals: {} }, db.settings || {});
        index = EX.trigger.buildIndex(snippets);
    }

    /* --- [ i ] - sites retarget events to the shadow host; always use the real inner target - */
    function deepTarget(event) {
        if (event.composedPath) {
            const path = event.composedPath();
            if (path.length) return path[0];
        }
        return event.target;
    }

    function deepActive() {
        let node = document.activeElement;
        while (node && node.shadowRoot && node.shadowRoot.activeElement) node = node.shadowRoot.activeElement;
        return node;
    }

    function resolveBody(abbr) {
        const hit = EX.trigger.matchAbbr(snippets, abbr);
        return hit ? hit.body : null;
    }

    try {
        chrome.storage.local.get(KEY).then((result) => apply(result && result[KEY]));
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === "local" && changes[KEY]) apply(changes[KEY].newValue);
        });
    } catch (err) {
        console.warn("[Expand] storage unavailable", err);
    }

    const SUGGEST_CSS = `
        :host { all: initial; }
        * { box-sizing: border-box; }
        .wrap {
            width: 316px;
            overflow: hidden;
            border: 1px solid #c2bbaf;
            border-radius: 4px;
            background: #fbfaf7;
            color: #1b1a18;
            font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            box-shadow: 0 10px 28px rgb(0 0 0 / 0.18);
        }
        .head {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 4px 8px;
            border-bottom: 1px solid #e6e1d8;
            color: #6d675f;
            font-size: 10px;
            letter-spacing: 0.05em;
            text-transform: uppercase;
        }
        .head b { color: #b8461b; font-weight: 600; margin-left: auto; }
        .tabs {
            display: flex;
            gap: 2px;
            overflow-x: auto;
            scrollbar-width: none;
            min-width: 0;
        }
        .tabs::-webkit-scrollbar { display: none; }
        .tab {
            flex: none;
            padding: 2px 6px;
            border-radius: 2px;
            color: #6d675f;
            white-space: nowrap;
            cursor: pointer;
        }
        .tab[data-on] { background: #f7e4da; color: #b8461b; font-weight: 600; }
        .list { max-height: 232px; overflow: auto; padding: 3px; }
        .item {
            display: flex;
            align-items: baseline;
            gap: 8px;
            padding: 5px 7px;
            border-radius: 3px;
            cursor: pointer;
        }
        .item[data-on] { background: #f7e4da; }
        .abbr {
            flex: none;
            min-width: 62px;
            color: #b8461b;
            font: 11.5px/1.5 ui-monospace, "SFMono-Regular", "Cascadia Mono", Menlo, monospace;
        }
        .name {
            color: #1b1a18;
            font-size: 12.5px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .foot {
            padding: 4px 10px 5px;
            border-top: 1px solid #e6e1d8;
            color: #6d675f;
            font-size: 10.5px;
        }
        :host([data-theme="dark"]) .wrap {
            background: #1a1917;
            color: #eae6df;
            border-color: #4a453f;
            box-shadow: 0 10px 30px rgb(0 0 0 / 0.45);
        }
        :host([data-theme="dark"]) .head { color: #9a938a; border-color: #322f2b; }
        :host([data-theme="dark"]) .head b,
        :host([data-theme="dark"]) .abbr { color: #e2703d; }
        :host([data-theme="dark"]) .tab[data-on] { background: #2c1d15; color: #e2703d; }
        :host([data-theme="dark"]) .item[data-on] { background: #2c1d15; }
        :host([data-theme="dark"]) .name { color: #eae6df; }
        :host([data-theme="dark"]) .foot { color: #9a938a; border-color: #322f2b; }
    `;

    function isDark() {
        const pref = settings.theme || "system";
        return pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    }

    function ensurePanel() {
        if (panel) return panel;

        const host = document.createElement("div");
        host.id = "expand-suggest-host";
        host.style.position = "fixed";
        host.style.zIndex = "2147483647";
        host.style.left = "0";
        host.style.top = "0";
        if (isDark()) host.dataset.theme = "dark";

        const shadow = host.attachShadow({ mode: "open" });
        let styleNode = null;

        try {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(SUGGEST_CSS);
            shadow.adoptedStyleSheets = [sheet];
        } catch (err) {
            styleNode = document.createElement("style");
            styleNode.textContent = SUGGEST_CSS;
        }

        const wrap = document.createElement("div");
        wrap.className = "wrap";
        const head = document.createElement("div");
        head.className = "head";
        const tabs = document.createElement("div");
        tabs.className = "tabs";
        const count = document.createElement("b");
        head.append(tabs, count);
        const list = document.createElement("div");
        list.className = "list";
        const foot = document.createElement("div");
        foot.className = "foot";
        foot.textContent = "Tab insert \u00b7 \u2191\u2193 pick \u00b7 Esc close";

        wrap.append(head, list, foot);
        shadow.append(wrap);
        if (styleNode) shadow.prepend(styleNode);
        document.documentElement.append(host);

        panel = { host: host, wrap: wrap, list: list, count: count, tabs: tabs, head: head, foot: foot, items: [], active: 0, state: null };
        return panel;
    }

    function hideSuggest() {
        if (!panel) return;
        panel.host.style.display = "none";
        panel.state = null;
        panel.active = 0;
    }

    function placePanel(target) {
        const wrap = panel.wrap.getBoundingClientRect();
        const rect = EX.trigger.caretRectFor(target);
        const gap = 6;

        let left = rect ? rect.left : 12;
        let top = rect ? rect.bottom + gap : 12;
        left = Math.max(8, Math.min(left, window.innerWidth - wrap.width - 8));
        if (top + wrap.height > window.innerHeight - 8) {
            top = Math.max(8, (rect ? rect.top : 0) - wrap.height - gap);
        }

        panel.host.style.left = Math.round(left) + "px";
        panel.host.style.top = Math.round(top) + "px";
    }

    function panelGroups() {
        const groups = [{ name: "All", test: () => true }];
        for (const folder of folders) {
            groups.push({ name: folder.name || "Folder", test: (s) => s.folderId === folder.id });
        }
        return groups;
    }

    function itemsFor(group, query) {
        return EX.trigger.suggest(snippets.filter(group.test), query, 6).map((s) => ({ kind: "snippet", snippet: s }));
    }

    /* --- [ i ] - only tabs with matches for the current query are shown - */
    function visibleGroups(query) {
        const groups = panelGroups();
        const visible = [{ name: groups[0].name, group: groups[0], items: itemsFor(groups[0], query) }];
        for (let i = 1; i < groups.length; i++) {
            const items = itemsFor(groups[i], query);
            if (items.length) visible.push({ name: groups[i].name, group: groups[i], items: items });
        }
        return visible;
    }

    function setActive(index) {
        if (!panel || !panel.state) return;
        const count = panel.state.items.length;
        if (!count) return;
        panel.active = ((index % count) + count) % count;
        panel.items.forEach((row, i) => row.toggleAttribute("data-on", i === panel.active));
        const row = panel.items[panel.active];
        if (row && row.scrollIntoView) row.scrollIntoView({ block: "nearest" });
    }

    function paintRows(items) {
        const p = panel;
        p.items = [];
        p.list.textContent = "";

        items.forEach((item, i) => {
            const row = document.createElement("div");
            row.className = "item";
            if (i === 0) row.setAttribute("data-on", "");

            const abbr = document.createElement("span");
            abbr.className = "abbr";
            abbr.textContent = item.snippet.abbr;

            const name = document.createElement("span");
            name.className = "name";
            name.textContent = item.snippet.name || "Untitled snippet";

            row.append(abbr, name);
            row.setAttribute("data-expand-row", "1");
            row.addEventListener("mousemove", () => setActive(i));
            row.addEventListener("mousedown", (event) => {
                event.preventDefault();
                event.stopPropagation();
                choose(i);
            });

            p.list.append(row);
            p.items.push(row);
        });

        p.count.textContent = items.length + (items.length === 1 ? " match" : " matches");
    }

    function paintTabs(groups, groupIndex) {
        const p = panel;
        p.tabs.textContent = "";
        if (groups.length < 2) {
            p.head.style.display = "none";
            return;
        }
        p.head.style.display = "";
        groups.forEach((group, i) => {
            const tab = document.createElement("div");
            tab.className = "tab";
            if (i === groupIndex) tab.setAttribute("data-on", "");
            tab.textContent = group.name;
            tab.addEventListener("mousedown", (event) => {
                event.preventDefault();
                event.stopPropagation();
                switchTab(i);
            });
            p.tabs.append(tab);
        });
    }

    function showSuggest(target, before, visible, groupIndex) {
        const p = ensurePanel();
        if (isDark() !== (p.host.dataset.theme === "dark")) {
            if (isDark()) p.host.dataset.theme = "dark";
            else delete p.host.dataset.theme;
        }

        const groups = visible.map((entry) => entry.group);
        p.state = { target: target, before: before, items: visible[groupIndex].items, groups: groups, groupIndex: groupIndex, query: before.word || "" };
        p.active = 0;
        paintTabs(groups, groupIndex);
        paintRows(p.state.items);
        p.foot.textContent = groups.length > 1 ? "Tab insert \u00b7 \u2191\u2193 pick \u00b7 \u2190\u2192 tabs \u00b7 Esc close" : "Tab insert \u00b7 \u2191\u2193 pick \u00b7 Esc close";
        p.host.style.display = "";
        placePanel(target);
    }

    function refresh(target) {
        if (formOpen || settings.suggest === false) {
            hideSuggest();
            return;
        }
        if (suppressOnce) {
            suppressOnce = false;
            hideSuggest();
            return;
        }
        if (!target || !target.isConnected || !EX.trigger.isEditable(target)) {
            hideSuggest();
            return;
        }
        if (EX.trigger.hostBlocked(location.hostname, settings.excludedHosts)) {
            hideSuggest();
            return;
        }

        const isField = target.tagName === "INPUT" || target.tagName === "TEXTAREA";
        const before = isField ? EX.trigger.fieldTextBefore(target) : EX.trigger.editableTextBefore();
        if (!before || !before.word) {
            hideSuggest();
            return;
        }

        const win = EX.trigger.triggerWindow(before);
        const visible = visibleGroups(win.query);
        const activeName = panel && panel.state ? panel.state.groups[panel.state.groupIndex].name : "All";
        let groupIndex = visible.findIndex((entry) => entry.name === activeName);
        if (groupIndex < 0) groupIndex = 0;

        const items = visible[groupIndex].items;
        if (!items.length && !win.anchored) {
            hideSuggest();
            return;
        }

        before.start = win.start;
        before.word = win.query;
        showSuggest(target, before, visible, groupIndex);
    }

    function switchTab(index) {
        if (!panel || !panel.state) return;
        const state = panel.state;
        if (state.groups.length < 2 || index === state.groupIndex) return;
        state.groupIndex = index;

        const items = itemsFor(state.groups[state.groupIndex], state.query);
        state.items = items;
        panel.active = 0;
        paintTabs(state.groups, state.groupIndex);
        paintRows(items);
        placePanel(state.target);
    }

    function cycleGroup(dir) {
        if (!panel || !panel.state) return;
        const state = panel.state;
        const count = state.groups.length;
        if (count < 2) return;
        switchTab(((state.groupIndex + dir) % count + count) % count);
    }

    async function choose(index) {
        if (!panel || !panel.state) return;
        const state = panel.state;
        const item = state.items[index];
        if (!item) return;

        suppressOnce = true;
        const anchor = EX.trigger.caretRectFor(state.target);
        hideSuggest();

        try {
            await start(state.target, state.before, item.snippet, "", anchor);
        } catch (err) {
            console.warn("[Expand] expansion failed", err);
        }
    }

    function onKeydown(event) {
        if (event.defaultPrevented || event.isComposing) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (formOpen) return;

        const target = deepTarget(event);
        const open = !!(panel && panel.state);
        if (!open && !EX.trigger.isEditable(target)) return;
        if (!open && EX.trigger.hostBlocked(location.hostname, settings.excludedHosts)) return;

        if (open) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                event.stopPropagation();
                setActive(panel.active + (event.key === "ArrowDown" ? 1 : -1));
                return;
            }
            if (event.key === "Tab" && !event.shiftKey) {
                event.preventDefault();
                event.stopPropagation();
                choose(panel.active);
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                hideSuggest();
                return;
            }
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                if (panel.state.groups.length > 1) {
                    event.preventDefault();
                    event.stopPropagation();
                    cycleGroup(event.key === "ArrowRight" ? 1 : -1);
                } else {
                    hideSuggest();
                }
                return;
            }
            if (event.key === "Home" || event.key === "End") {
                hideSuggest();
                return;
            }
        }

        const delimiter = EX.trigger.delimiterFromEvent(event);
        if (delimiter == null) return;

        const isField = target.tagName === "INPUT" || target.tagName === "TEXTAREA";
        const before = isField ? EX.trigger.fieldTextBefore(target) : EX.trigger.editableTextBefore();
        if (!before || !before.word) {
            if (open) hideSuggest();
            return;
        }

        const snippet = EX.trigger.lookup(index, before.word);
        if (!snippet) {
            if (open) hideSuggest();
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        hideSuggest();
        suppressOnce = true;

        const anchor = EX.trigger.caretRect();
        start(target, before, snippet, delimiter, anchor).catch((err) => console.warn("[Expand] expansion failed", err));
    }

    window.addEventListener("keydown", onKeydown, true);

    window.addEventListener("input", (event) => {
        if (event.isComposing) return;
        refresh(deepTarget(event));
    }, true);

    window.addEventListener("mousedown", (event) => {
        if (!panel || !panel.state) return;
        if (event.composedPath().includes(panel.host)) return;
        hideSuggest();
    }, true);

    window.addEventListener("focusout", () => {
        setTimeout(() => {
            if (!panel || !panel.state) return;
            if (!EX.trigger.isEditable(deepActive())) hideSuggest();
        }, 0);
    }, true);

    window.addEventListener("scroll", () => {
        if (panel && panel.state) hideSuggest();
    }, true);

    function templateEnv() {
        return EX.template.envFromSettings(settings);
    }

    async function start(target, before, snippet, delimiter, anchor) {
        let defs = [];
        try {
            defs = EX.template.fillDefs(snippet.body, resolveBody, templateEnv().globals);
        } catch (err) {
            console.warn("[Expand] " + err.message);
            return;
        }

        let fills = {};
        if (defs.length) {
            fills = await fillForm(defs, snippet, anchor);
            if (fills == null) {
                refocus(target, before);
                return;
            }
        }

        await insert(target, before, snippet, delimiter, fills);
    }

    /* --- [ ! ] - the fill form steals focus; without this the caret position is set but invisible - */
    function focusEditable(node) {
        let el = node && node.nodeType === 3 ? node.parentElement : node;
        while (el && !el.isContentEditable) el = el.parentElement;
        if (el) el.focus();
    }

    function refocus(target, before) {
        if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") target.focus();
        else focusEditable(before && before.node);
    }

    async function insert(target, before, snippet, delimiter, fills) {
        let clipboard = null;
        if (snippet.body.includes("{{clipboard}}")) {
            try {
                clipboard = await navigator.clipboard.readText();
            } catch (err) {
                clipboard = "";
            }
        }

        const result = EX.template.render(snippet.body, Object.assign({}, templateEnv(), { fills: fills, clipboard: clipboard, resolve: resolveBody }));
        if (!result.ok) {
            console.warn("[Expand] " + result.error);
            return;
        }

        if (!target.isConnected) return;
        refocus(target, before);

        const marker = EX.template.cursorMark;
        const isField = target.tagName === "INPUT" || target.tagName === "TEXTAREA";

        if (isField) {
            let text = snippet.html ? EX.trigger.htmlToText(result.text) : result.text;
            if (target.tagName === "INPUT") text = EX.trigger.flattenMarked(text, marker);
            const cursorAt = text.indexOf(marker);
            if (cursorAt >= 0) text = text.split(marker).join("");
            text += delimiter;

            EX.trigger.insertIntoField(target, before.start, before.end, text);
            if (cursorAt >= 0) {
                const caret = before.start + cursorAt;
                try {
                    target.setSelectionRange(caret, caret);
                } catch (err) {
                    /* some inputs disallow selection */
                }
            }
            return;
        }

        if (snippet.html) {
            const html = result.text;
            const at = html.indexOf(marker);
            const tail = at >= 0 ? EX.trigger.htmlToText(html.slice(at + marker.length)) : "";
            const body = at >= 0 ? html.split(marker).join("") : html;
            const mark = delimiter === "\n" ? "<br>" : EX.trigger.escapeHTML(delimiter);
            EX.trigger.insertIntoEditable(before.node, before.start, before.end, body + mark, true);
            if (at >= 0) EX.trigger.moveCaretBack(tail.length + (delimiter ? 1 : 0));
            return;
        }

        const cursorAt = result.text.indexOf(marker);
        const text = (cursorAt >= 0 ? result.text.split(marker).join("") : result.text) + delimiter;
        EX.trigger.insertIntoEditable(before.node, before.start, before.end, text);
        if (cursorAt >= 0) EX.trigger.moveCaretBack(text.length - cursorAt);
    }

    const FORM_CSS = `
        :host { all: initial; }
        * { box-sizing: border-box; }
        .wrap {
            width: 300px;
            padding: 12px;
            border: 1px solid #c2bbaf;
            border-radius: 4px;
            background: #fbfaf7;
            color: #1b1a18;
            font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            box-shadow: 0 8px 24px rgb(0 0 0 / 0.18);
        }
        .title {
            margin-bottom: 10px;
            font-size: 11px;
            font-weight: 600;
            color: #6d675f;
            letter-spacing: 0.04em;
            text-transform: uppercase;
        }
        .fields { display: flex; flex-direction: column; gap: 9px; }
        label { display: flex; flex-direction: column; gap: 3px; }
        label.check { flex-direction: row; align-items: center; gap: 8px; }
        label > span { font-size: 11.5px; color: #6d675f; }
        label.check > span { order: 2; color: #1b1a18; }
        input[type="text"], input[type="date"], select {
            width: 100%;
            padding: 5px 7px;
            border: 1px solid #ddd8d0;
            border-radius: 3px;
            background: #f3f1ec;
            color: #1b1a18;
            font: inherit;
        }
        input[type="checkbox"] { width: 14px; height: 14px; margin: 0; accent-color: #b8461b; }
        input:focus, select:focus { outline: 1px solid #b8461b; border-color: #b8461b; }
        .foot { display: flex; justify-content: flex-end; gap: 6px; margin-top: 12px; }
        button {
            padding: 4px 9px;
            border: 1px solid #ddd8d0;
            border-radius: 3px;
            background: #ece8e1;
            color: #1b1a18;
            font: inherit;
            font-size: 12px;
            cursor: pointer;
        }
        button:hover { border-color: #c2bbaf; }
        button.ok { background: #b8461b; border-color: #b8461b; color: #fff8f4; font-weight: 500; }
        :host([data-theme="dark"]) .wrap {
            background: #1a1917;
            color: #eae6df;
            border-color: #4a453f;
            box-shadow: 0 8px 28px rgb(0 0 0 / 0.4);
        }
        :host([data-theme="dark"]) .title,
        :host([data-theme="dark"]) label > span { color: #9a938a; }
        :host([data-theme="dark"]) label.check > span { color: #eae6df; }
        :host([data-theme="dark"]) input[type="text"],
        :host([data-theme="dark"]) input[type="date"],
        :host([data-theme="dark"]) select { background: #121110; color: #eae6df; border-color: #4a453f; }
        :host([data-theme="dark"]) input:focus,
        :host([data-theme="dark"]) select:focus { outline-color: #e2703d; border-color: #e2703d; }
        :host([data-theme="dark"]) input[type="checkbox"] { accent-color: #e2703d; }
        :host([data-theme="dark"]) button { background: #242220; color: #eae6df; border-color: #4a453f; }
        :host([data-theme="dark"]) button:hover { border-color: #5b554e; }
        :host([data-theme="dark"]) button.ok { background: #e2703d; border-color: #e2703d; color: #161310; }
    `;

    function fillForm(defs, snippet, anchor) {
        return new Promise((done) => {
            formOpen = true;

            const host = document.createElement("div");
            host.id = "expand-fill-host";
            host.style.position = "fixed";
            host.style.zIndex = "2147483647";
            host.style.left = "0";
            host.style.top = "0";

            const pref = settings.theme || "system";
            const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
            if (dark) host.dataset.theme = "dark";

            const shadow = host.attachShadow({ mode: "open" });
            let styleNode = null;

            try {
                const sheet = new CSSStyleSheet();
                sheet.replaceSync(FORM_CSS);
                shadow.adoptedStyleSheets = [sheet];
            } catch (err) {
                styleNode = document.createElement("style");
                styleNode.textContent = FORM_CSS;
            }

            const wrap = document.createElement("div");
            wrap.className = "wrap";

            const title = document.createElement("div");
            title.className = "title";
            title.textContent = "Fill in \u2014 " + (snippet.abbr || snippet.name);

            const fields = document.createElement("div");
            fields.className = "fields";

            const inputs = [];

            for (const def of defs) {
                const label = document.createElement("label");
                if (def.type === "checkbox") label.className = "check";

                const caption = document.createElement("span");
                caption.textContent = def.name;

                let input;
                if (def.type === "select") {
                    input = document.createElement("select");
                    for (const option of def.options) {
                        const opt = document.createElement("option");
                        opt.value = option;
                        opt.textContent = option;
                        input.append(opt);
                    }
                } else if (def.type === "checkbox") {
                    input = document.createElement("input");
                    input.type = "checkbox";
                } else if (def.type === "date") {
                    input = document.createElement("input");
                    input.type = "date";
                    input.value = new Date().toISOString().slice(0, 10);
                } else {
                    input = document.createElement("input");
                    input.type = "text";
                    input.value = def.def || "";
                }

                input.addEventListener("keydown", (event) => {
                    if (event.key === "Enter") {
                        event.preventDefault();
                        submit();
                    }
                });

                label.append(caption, input);
                fields.append(label);
                inputs.push({ def: def, input: input });
            }

            const foot = document.createElement("div");
            foot.className = "foot";
            const cancelBtn = document.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.textContent = "Cancel";
            const okBtn = document.createElement("button");
            okBtn.type = "button";
            okBtn.className = "ok";
            okBtn.textContent = "Insert";
            foot.append(cancelBtn, okBtn);

            wrap.append(title, fields, foot);
            shadow.append(wrap);
            if (styleNode) shadow.prepend(styleNode);
            document.documentElement.append(host);

            const width = 324;
            let left = anchor ? anchor.left : window.innerWidth / 2 - width / 2;
            let top = anchor ? anchor.bottom + 6 : 120;
            left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
            if (top + 260 > window.innerHeight) {
                top = Math.max(8, (anchor ? anchor.top : 360) - 260);
            }
            host.style.left = Math.round(left) + "px";
            host.style.top = Math.round(top) + "px";

            let closed = false;

            function cleanup() {
                if (closed) return;
                closed = true;
                formOpen = false;
                host.remove();
                window.removeEventListener("keydown", onKey, true);
                window.removeEventListener("mousedown", onOutside, true);
            }

            function settle(value) {
                cleanup();
                done(value);
            }

            function submit() {
                const values = {};
                for (const item of inputs) {
                    values[item.def.name] = item.def.type === "checkbox" ? (item.input.checked ? "x" : "") : item.input.value;
                }
                settle(values);
            }

            function onKey(event) {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                settle(null);
            }

            function onOutside(event) {
                if (event.composedPath().includes(host)) return;
                settle(null);
            }

            cancelBtn.addEventListener("click", () => settle(null));
            okBtn.addEventListener("click", submit);
            window.addEventListener("keydown", onKey, true);
            window.addEventListener("mousedown", onOutside, true);

            const first = fields.querySelector("input:not([type=checkbox]), select");
            if (first) setTimeout(() => first.focus(), 0);
        });
    }
})();
