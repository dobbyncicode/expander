(function () {
    "use strict";

    const EX = globalThis.EX;
    if (!EX || !EX.trigger || !EX.template) return;
    if (document.documentElement.hasAttribute("data-expand-app")) return;

    const KEY = "expand.db.v1";

    let snippets = [];
    let index = EX.trigger.buildIndex([]);
    let settings = { excludedHosts: "" };
    let formOpen = false;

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
        settings = Object.assign({ excludedHosts: "" }, db.settings || {});
        index = EX.trigger.buildIndex(snippets);
    }

    function resolveBody(abbr) {
        const wanted = String(abbr).toLowerCase();
        const hit = snippets.find((s) => s.abbr.toLowerCase() === wanted);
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

    function onKeydown(event) {
        if (event.defaultPrevented || event.isComposing) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (formOpen) return;

        const delimiter = EX.trigger.delimiterFromEvent(event);
        if (delimiter == null) return;

        const target = event.target;
        if (!EX.trigger.isEditable(target)) return;
        if (EX.trigger.hostBlocked(location.hostname, settings.excludedHosts)) return;

        const isField = target.tagName === "INPUT" || target.tagName === "TEXTAREA";
        const before = isField ? EX.trigger.fieldTextBefore(target) : EX.trigger.editableTextBefore();
        if (!before || !before.word) return;

        const snippet = EX.trigger.lookup(index, before.word);
        if (!snippet) return;

        event.preventDefault();
        event.stopPropagation();

        const anchor = EX.trigger.caretRect();
        start(target, before, snippet, delimiter, anchor).catch((err) => console.warn("[Expand] expansion failed", err));
    }

    async function start(target, before, snippet, delimiter, anchor) {
        let defs = [];
        try {
            defs = EX.template.fillDefs(snippet.body, resolveBody);
        } catch (err) {
            console.warn("[Expand] " + err.message);
            return;
        }

        let fills = {};
        if (defs.length) {
            fills = await fillForm(defs, snippet, anchor);
            if (fills == null) return;
        }

        await insert(target, before, snippet, delimiter, fills);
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

        const result = EX.template.render(snippet.body, { fills: fills, clipboard: clipboard, resolve: resolveBody });
        if (!result.ok) {
            console.warn("[Expand] " + result.error);
            return;
        }

        if (!target.isConnected) return;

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
            if (at >= 0) EX.trigger.moveCaretBack(tail.length + 1);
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

    window.addEventListener("keydown", onKeydown, true);
})();
