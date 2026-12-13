(function () {
    "use strict";

    const EX = globalThis.EX;
    if (!EX || !EX.trigger || !EX.template) return;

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
        let text = result.text;
        const cursorAt = text.indexOf(marker);
        if (cursorAt >= 0) text = text.split(marker).join("");
        text += delimiter;

        if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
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

        EX.trigger.insertIntoEditable(before.node, before.start, before.end, text);
        if (cursorAt >= 0) EX.trigger.moveCaretBack(text.length - cursorAt);
    }

    const FORM_CSS = `
        :host { all: initial; }
        * { box-sizing: border-box; }
        .wrap {
            width: 300px;
            padding: 12px;
            border: 1px solid #4a453f;
            border-radius: 4px;
            background: #1a1917;
            color: #eae6df;
            font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            box-shadow: 0 8px 28px rgb(0 0 0 / 0.35);
        }
        .title {
            margin-bottom: 10px;
            font-size: 12px;
            font-weight: 600;
            color: #9a938a;
            letter-spacing: 0.03em;
            text-transform: uppercase;
        }
        .fields { display: flex; flex-direction: column; gap: 9px; }
        label { display: flex; flex-direction: column; gap: 3px; }
        label.check { flex-direction: row; align-items: center; gap: 8px; }
        label > span { font-size: 11.5px; color: #9a938a; }
        label.check > span { order: 2; color: #eae6df; }
        input[type="text"], input[type="date"], select {
            width: 100%;
            padding: 5px 7px;
            border: 1px solid #4a453f;
            border-radius: 3px;
            background: #121110;
            color: #eae6df;
            font: inherit;
        }
        input[type="checkbox"] { width: 14px; height: 14px; margin: 0; accent-color: #e2703d; }
        input:focus, select:focus { outline: 1px solid #e2703d; border-color: #e2703d; }
        .foot { display: flex; justify-content: flex-end; gap: 6px; margin-top: 12px; }
        button {
            padding: 4px 9px;
            border: 1px solid #4a453f;
            border-radius: 3px;
            background: #242220;
            color: #eae6df;
            font: inherit;
            font-size: 12px;
            cursor: pointer;
        }
        button.ok { background: #e2703d; border-color: #e2703d; color: #161310; font-weight: 500; }
        @media (prefers-color-scheme: light) {
            .wrap { background: #fbfaf7; color: #1b1a18; border-color: #c2bbaf; }
            .title, label > span { color: #6d675f; }
            label.check > span { color: #1b1a18; }
            input[type="text"], input[type="date"], select { background: #f3f1ec; color: #1b1a18; border-color: #ddd8d0; }
            button { background: #ece8e1; color: #1b1a18; border-color: #ddd8d0; }
            button.ok { background: #b8461b; border-color: #b8461b; color: #fff8f4; }
        }
    `;

    function fillForm(defs, snippet, anchor) {
        return new Promise((done) => {
            formOpen = true;

            const host = document.createElement("div");
            host.style.position = "fixed";
            host.style.zIndex = "2147483647";
            host.style.left = "0";
            host.style.top = "0";

            const shadow = host.attachShadow({ mode: "closed" });
            const style = document.createElement("style");
            style.textContent = FORM_CSS;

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
            shadow.append(style, wrap);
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
                window.removeEventListener("scroll", cleanup, true);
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
            window.addEventListener("scroll", cleanup, true);

            const first = fields.querySelector("input:not([type=checkbox]), select");
            if (first) setTimeout(() => first.focus(), 0);
        });
    }

    window.addEventListener("keydown", onKeydown, true);
})();
