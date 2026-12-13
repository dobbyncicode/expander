(function () {
    "use strict";

    const EX = globalThis.EX;

    const state = {
        selectedId: null,
        filter: "all",
        search: "",
        sort: "recent",
        addingFolder: false,
        view: "library",
    };

    const $ = (selector, scope) => (scope || document).querySelector(selector);

    function el(tag, attrs, ...children) {
        const node = document.createElement(tag);

        if (attrs) {
            for (const [key, value] of Object.entries(attrs)) {
                if (value == null || value === false) continue;
                if (key === "class") node.className = value;
                else if (key === "text") node.textContent = value;
                else if (key === "value") node.value = value;
                else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
                else if (value === true) node.setAttribute(key, "");
                else node.setAttribute(key, value);
            }
        }

        for (const child of children.flat()) {
            if (child == null || child === false) continue;
            node.append(child.nodeType ? child : document.createTextNode(String(child)));
        }

        return node;
    }

    function button(label, onClick, extraClass) {
        return el("button", { class: "btn" + (extraClass ? " " + extraClass : ""), type: "button", text: label, onclick: onClick });
    }

    function plainPreview(body) {
        return String(body || "")
            .replace(/\{\{[\s\S]*?\}\}/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    function resolveBody(abbr) {
        const found = EX.store.byAbbr(abbr);
        return found ? found.body : null;
    }

    function abbrError(value, currentId) {
        const abbr = String(value || "").trim();
        if (!abbr) return "Needs an abbreviation to expand.";
        if (/\s/.test(abbr)) return "No spaces in an abbreviation.";
        const clash = EX.store.snippets().find((s) => s.id !== currentId && s.abbr.toLowerCase() === abbr.toLowerCase());
        if (clash) return "Already used by \u201c" + clash.name + "\u201d.";
        return "";
    }

    /* ---------- theme ---------- */

    function applyTheme() {
        const pref = EX.store.settings().theme || "system";
        const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
        document.documentElement.dataset.theme = dark ? "dark" : "light";
        const button = $("#toggle-theme");
        button.textContent = dark ? "\u2600" : "\u263e";
        button.title = dark ? "Switch to light" : "Switch to dark";
        button.setAttribute("aria-label", button.title);
    }

    /* ---------- sidebar ---------- */

    function navRow(id, label, count) {
        const active = state.view === "library" && state.filter === id;
        const row = el("button", { class: "nav-row" + (active ? " active" : ""), type: "button" });
        row.dataset.filter = id;
        row.append(el("span", { class: "nav-name", text: label }), el("span", { class: "nav-count", text: String(count) }));
        row.addEventListener("click", () => {
            /* --- [ ! ] - rebuilding the nav here breaks double-click rename - */
            const backFromDocs = state.view === "docs";
            state.filter = id;
            state.view = "library";
            if (backFromDocs) renderAll();
            else {
                paintActiveFilter();
                renderList();
            }
        });
        return row;
    }

    function paintActiveFilter() {
        for (const row of document.querySelectorAll("#folders .nav-row")) {
            row.classList.toggle("active", row.dataset.filter === state.filter);
        }
    }

    function renderFolders() {
        const host = $("#folders");
        const snippets = EX.store.snippets();
        host.textContent = "";

        host.append(navRow("all", "All snippets", snippets.length));
        host.append(navRow("fav", "Favorites", snippets.filter((s) => s.favorite).length));

        for (const folder of EX.store.folders()) {
            const row = navRow(folder.id, folder.name, snippets.filter((s) => s.folderId === folder.id).length);
            const del = el("button", { class: "nav-del", type: "button", title: "Delete folder", "aria-label": "Delete folder " + folder.name, text: "\u00d7" });
            del.addEventListener("click", (event) => {
                event.stopPropagation();
                if (!window.confirm('Delete folder "' + folder.name + '"? Snippets inside stay in the library.')) return;
                if (state.filter === folder.id) state.filter = "all";
                EX.store.deleteFolder(folder.id);
            });
            row.append(del);
            row.addEventListener("dblclick", () => beginRenameFolder(folder, row));
            host.append(row);
        }

        if (state.addingFolder) {
            const input = el("input", { class: "nav-input", type: "text", placeholder: "Folder name", "aria-label": "New folder name" });
            host.append(input);
            input.focus();
            input.addEventListener("keydown", (event) => {
                if (event.key === "Enter") {
                    const name = input.value.trim();
                    if (name) EX.store.createFolder(name);
                    state.addingFolder = false;
                    renderFolders();
                    renderList();
                } else if (event.key === "Escape") {
                    state.addingFolder = false;
                    renderFolders();
                }
            });
            input.addEventListener("blur", () => {
                if (!state.addingFolder) return;
                state.addingFolder = false;
                renderFolders();
            });
        }
    }

    function beginRenameFolder(folder, row) {
        const nameNode = $(".nav-name", row);
        if (!nameNode) return;
        const input = el("input", { class: "nav-input", type: "text", value: folder.name, "aria-label": "Rename folder" });
        nameNode.replaceWith(input);
        input.focus();
        input.select();

        const commit = () => {
            const name = input.value.trim();
            if (name && name !== folder.name) EX.store.renameFolder(folder.id, name);
            else renderFolders();
        };

        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") {
                input.value = folder.name;
                renderFolders();
            }
        });
        input.addEventListener("blur", commit);
    }

    /* ---------- list ---------- */

    function visibleSnippets() {
        let items = EX.store.snippets();

        if (state.filter === "fav") items = items.filter((s) => s.favorite);
        else if (state.filter !== "all") items = items.filter((s) => s.folderId === state.filter);

        const query = state.search.trim().toLowerCase();
        if (query) {
            items = items.filter((s) => [s.name, s.abbr, s.desc, s.body].join("\n").toLowerCase().includes(query));
        }

        if (state.sort === "name") items.sort((a, b) => a.name.localeCompare(b.name));
        else if (state.sort === "abbr") items.sort((a, b) => a.abbr.localeCompare(b.abbr));
        else items.sort((a, b) => b.createdAt - a.createdAt);

        return items;
    }

    function renderList() {
        const host = $("#list");
        const items = visibleSnippets();
        $("#list-count").textContent = String(items.length);
        host.textContent = "";

        if (!items.length) {
            const message = state.search ? "Nothing matches that search." : state.filter === "fav" ? "No favourites yet." : "No snippets here yet.";
            host.append(el("div", { class: "empty-list", text: message }));
            return;
        }

        for (const snippet of items) {
            const row = el("div", {
                class: "list-row" + (snippet.id === state.selectedId ? " active" : ""),
                role: "listitem",
                tabindex: "0",
            });

            const star = el("span", {
                class: "star-btn" + (snippet.favorite ? " on" : ""),
                role: "button",
                tabindex: "0",
                title: "Favourite",
                "aria-label": "Toggle favourite",
                text: snippet.favorite ? "\u2605" : "\u2606",
            });

            const toggleFav = (event) => {
                event.stopPropagation();
                EX.store.updateSnippet(snippet.id, { favorite: !snippet.favorite });
            };
            star.addEventListener("click", toggleFav);
            star.addEventListener("keydown", (event) => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    toggleFav(event);
                }
            });

            const meta = el(
                "div",
                { class: "row-meta" },
                el("span", { class: "abbr-chip", text: snippet.abbr || "no abbr" }),
                el("span", { class: "row-hint", text: plainPreview(snippet.body) || snippet.desc || "Empty body" })
            );

            row.append(star, el("div", { class: "row-main" }, el("div", { class: "row-name", text: snippet.name || "Untitled snippet" }), meta));

            row.addEventListener("click", () => selectSnippet(snippet.id));
            row.addEventListener("keydown", (event) => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    selectSnippet(snippet.id);
                }
            });

            host.append(row);
        }
    }

    /* ---------- detail ---------- */

    function selectSnippet(id) {
        state.selectedId = id;
        renderList();
        renderDetail();
    }

    function renderDetail() {
        const root = $("#detail");
        root.textContent = "";

        const snippet = state.selectedId ? EX.store.getSnippet(state.selectedId) : null;
        if (!snippet) {
            root.append(
                el(
                    "div",
                    { class: "detail-empty" },
                    el("strong", { text: "No snippet selected" }),
                    el("span", { text: "Pick one from the list, or start a new one with Ctrl/Cmd + N." })
                )
            );
            return;
        }

        const fav = el("button", {
            class: "fav-btn" + (snippet.favorite ? " on" : ""),
            type: "button",
            title: "Favourite",
            "aria-label": "Toggle favourite",
            text: snippet.favorite ? "\u2605" : "\u2606",
        });
        fav.addEventListener("click", () => EX.store.updateSnippet(snippet.id, { favorite: !snippet.favorite }));

        const name = el("input", {
            class: "name-input",
            type: "text",
            value: snippet.name,
            "aria-label": "Snippet name",
            spellcheck: "false",
        });
        name.addEventListener("input", () => {
            EX.store.updateSnippet(snippet.id, { name: name.value });
        });

        const actions = el("div", { class: "row-actions" });

        const copyBtn = button("Copy", async () => {
            if (snippet.html && typeof ClipboardItem !== "undefined" && navigator.clipboard && navigator.clipboard.write) {
                try {
                    const html = EX.trigger.sanitizeHTML(snippet.body);
                    await navigator.clipboard.write([
                        new ClipboardItem({
                            "text/html": new Blob([html], { type: "text/html" }),
                            "text/plain": new Blob([EX.trigger.htmlToText(html)], { type: "text/plain" }),
                        }),
                    ]);
                    flash("Formatted body copied");
                    return;
                } catch (err) {
                    /* fall back to plain text */
                }
            }

            try {
                await navigator.clipboard.writeText(snippet.body);
                flash("Body copied");
            } catch (err) {
                flash("Clipboard blocked");
            }
        });
        copyBtn.classList.add("opt");

        const dupeBtn = button("Duplicate", () => {
            const copy = EX.store.duplicateSnippet(snippet.id);
            if (copy) selectSnippet(copy.id);
        });
        dupeBtn.classList.add("opt");

        const deleteBtn = button(
            "Delete",
            () => {
                if (!window.confirm('Delete "' + (snippet.name || "this snippet") + '"?')) return;
                EX.store.deleteSnippet(snippet.id);
                selectSnippet((visibleSnippets()[0] || {}).id || null);
            },
            "danger"
        );

        actions.append(copyBtn, dupeBtn, deleteBtn);

        const head = el("div", { class: "detail-head" }, fav, name, actions);

        const editor = el("textarea", {
            class: "editor",
            spellcheck: "false",
            "aria-label": "Snippet body",
        });
        editor.value = snippet.body;

        function wrapTags(open, close, placeholder) {
            const start = editor.selectionStart;
            const end = editor.selectionEnd;
            const picked = editor.value.slice(start, end) || placeholder;
            editor.setRangeText(open + picked + close, start, end, "end");
            editor.dispatchEvent(new Event("input", { bubbles: true }));
            editor.focus();
            if (start === end) editor.setSelectionRange(start + open.length, start + open.length + picked.length);
        }

        function insertTag(tag) {
            const at = editor.selectionStart;
            editor.setRangeText(tag, at, editor.selectionEnd, "end");
            editor.dispatchEvent(new Event("input", { bubbles: true }));
            editor.focus();
        }

        const toolbar = el("div", { class: "body-tools" });
        const tools = [
            ["Bold", () => wrapTags("<strong>", "</strong>", "bold")],
            ["Italic", () => wrapTags("<em>", "</em>", "italic")],
            ["Underline", () => wrapTags("<u>", "</u>", "underlined")],
            ["Link", () => wrapTags('<a href="https://">', "</a>", "link text")],
            ["Bullets", () => wrapTags("<ul>\n<li>", "</li>\n</ul>", "first item")],
            ["Break", () => insertTag("<br>")],
        ];
        for (const [label, run] of tools) {
            toolbar.append(el("button", { class: "tool-btn", type: "button", text: label, onclick: run }));
        }

        const previewText = el("pre", { class: "preview-text" });
        const previewBox = el("div", { class: "preview-box" }, previewText);

        const tryInput = el("textarea", {
            class: "try-input",
            rows: "1",
            placeholder: "Type part of an abbr — Tab inserts, arrows pick, Esc cancels",
            spellcheck: "false",
            "aria-label": "Try an expansion",
        });

        const tryRow = el(
            "div",
            { class: "try-row" },
            el("span", { class: "try-label", text: "Try it" }),
            tryInput
        );

        previewBox.append(tryRow);


        function paintPreview() {
            let fills = {};
            const env = EX.template.envFromSettings(EX.store.settings());
            try {
                const defs = EX.template.fillDefs(editor.value, resolveBody, env.globals);
                for (const def of defs) {
                    if (def.type === "checkbox") fills[def.name] = "x";
                    else if (def.type === "date") fills[def.name] = new Date().toISOString().slice(0, 10);
                    else fills[def.name] = def.def !== "" ? def.def : "[" + def.name + "]";
                }
            } catch (err) {
                previewText.textContent = "Template error: " + err.message;
                previewText.classList.add("preview-error");
                return;
            }

            const result = EX.template.render(editor.value, Object.assign({}, env, { fills: fills, dryRun: true, cursorMark: "\u25ae", resolve: resolveBody }));
            previewText.classList.toggle("preview-error", !result.ok);

            if (!result.ok) {
                previewText.classList.remove("html");
                previewText.textContent = "Template error: " + result.error;
                return;
            }

            if (snippet.html) {
                previewText.classList.add("html");
                previewText.innerHTML = EX.trigger.sanitizeHTML(result.text || "<em>(empty)</em>");
            } else {
                previewText.classList.remove("html");
                previewText.textContent = result.text || "(empty)";
            }
        }

        let previewTimer = null;
        function schedulePreview() {
            clearTimeout(previewTimer);
            previewTimer = setTimeout(paintPreview, 120);
        }

        function paintMode() {
            const formatted = !!snippet.html;
            toolbar.hidden = !formatted;
            previewNote.textContent = formatted ? "rendered as formatted HTML" : "defaults, blanks as [field]";
            paintPreview();
        }

        editor.addEventListener("input", () => {
            EX.store.updateSnippet(snippet.id, { body: editor.value });
            schedulePreview();
        });

        const htmlToggle = el("input", { type: "checkbox", title: "Formatted snippets emit HTML, so bold and bullets survive in rich editors." });
        htmlToggle.checked = !!snippet.html;
        htmlToggle.addEventListener("change", () => {
            EX.store.updateSnippet(snippet.id, { html: htmlToggle.checked });
            paintMode();
        });

        const htmlField = el("label", { class: "field check" }, el("span", { text: "Formatted" }), htmlToggle);

        const syncLabel = el(
            "div",
            { class: "section-label" },
            el("span", { text: "Body" }),
            el(
                "div",
                { class: "label-right" },
                htmlField,
                el("button", { class: "link-btn", type: "button", text: "syntax guide", onclick: openHelp })
            )
        );

        const previewNote = el("span", { class: "mono-note", text: "defaults, blanks as [field]" });

        const previewLabel = el("div", { class: "section-label" }, el("span", { text: "Preview" }), previewNote);

        const abbrInput = el("input", {
            type: "text",
            value: snippet.abbr,
            placeholder: ";abbr",
            spellcheck: "false",
            "aria-label": "Abbreviation",
        });
        const abbrNote = el("div", { class: "field-error", text: abbrError(snippet.abbr, snippet.id) });

        abbrInput.addEventListener("input", () => {
            const clean = abbrInput.value.replace(/\s+/g, "");
            if (clean !== abbrInput.value) abbrInput.value = clean;
            abbrNote.textContent = abbrError(clean, snippet.id);
            EX.store.updateSnippet(snippet.id, { abbr: clean });
        });

        const folderSelect = el("select", { "aria-label": "Folder" }, el("option", { value: "", text: "No folder" }));
        for (const folder of EX.store.folders()) {
            folderSelect.append(el("option", { value: folder.id, text: folder.name }));
        }
        folderSelect.value = snippet.folderId || "";
        folderSelect.addEventListener("change", () => {
            EX.store.updateSnippet(snippet.id, { folderId: folderSelect.value || null });
        });

        const caseSelect = el(
            "select",
            { "aria-label": "Case sensitivity" },
            el("option", { value: "any", text: "Any case" }),
            el("option", { value: "exact", text: "Match case" })
        );
        caseSelect.value = snippet.caseSensitive ? "exact" : "any";
        caseSelect.addEventListener("change", () => {
            EX.store.updateSnippet(snippet.id, { caseSensitive: caseSelect.value === "exact" });
        });

        const descInput = el("textarea", { spellcheck: "false", "aria-label": "Description", placeholder: "What this snippet is for, when to reach for it." });
        descInput.value = snippet.desc || "";
        descInput.addEventListener("input", () => {
            EX.store.updateSnippet(snippet.id, { desc: descInput.value });
        });

        const props = el(
            "div",
            { class: "props" },
            el(
                "div",
                { class: "props-row" },
                el("label", { class: "field" }, el("span", { text: "Abbreviation" }), abbrInput, abbrNote),
                el("label", { class: "field" }, el("span", { text: "Folder" }), folderSelect),
                el("label", { class: "field" }, el("span", { text: "Case" }), caseSelect)
            ),
            el("label", { class: "field props-desc" }, el("span", { text: "Description" }), descInput)
        );

        root.append(
            head,
            el(
                "div",
                { class: "detail-body" },
                el("div", {}, syncLabel, toolbar, editor),
                el("div", {}, previewLabel, previewBox),
                props
            )
        );

        attachSuggest(tryInput, "expand");
        attachSuggest(editor, "author");

        paintMode();
    }

    /* ---------- expansion ---------- */

    function readClipboard(source) {
        if (!source.includes("{{clipboard}}")) return Promise.resolve(null);
        if (!navigator.clipboard || !navigator.clipboard.readText) return Promise.resolve("");
        return navigator.clipboard.readText().catch(() => "");
    }

    /* ---------- suggestion popups ---------- */

    function tokenContext(field) {
        const value = field.value || "";
        const caret = typeof field.selectionStart === "number" ? field.selectionStart : value.length;
        const head = value.slice(0, caret);
        const open = head.lastIndexOf("{{");
        if (open < 0) return null;
        const tail = head.slice(open);
        if (tail.includes("}}")) return null;
        const inner = head.slice(open + 2);

        if (inner.startsWith("=")) {
            const word = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(inner.slice(1));
            if (!word) return null;
            return { kind: "expr", query: word[1].toLowerCase(), start: caret - word[1].length, end: caret };
        }
        const include = /^snippet:(.*)$/i.exec(inner);
        if (include) return { kind: "include", query: include[1], start: caret - include[1].length, end: caret };
        return { kind: "token", query: inner.replace(/[^A-Za-z0-9]+$/, "").toLowerCase(), start: caret - inner.length, end: caret };
    }

    function insertRaw(field, before, text, back) {
        EX.trigger.insertIntoField(field, before.start, before.end, text);
        if (back) {
            const caret = before.start + text.length - back;
            try {
                field.setSelectionRange(caret, caret);
            } catch (err) {
                /* some inputs disallow selection */
            }
        }
    }

    let livePopups = [];

    function attachSuggest(target, mode) {
        livePopups = livePopups.filter((popup) => {
            if (popup.target.isConnected || !popup.host.isConnected) return popup.target.isConnected;
            popup.host.remove();
            return false;
        });

        const host = el("div", { class: "suggest-host", id: mode === "author" ? "suggest-author" : "suggest-expand", style: "display:none; position:fixed; z-index:1000;" });
        document.body.append(host);
        let state = null;
        let active = 0;
        let rows = [];
        let suppress = false;

        function expandGroups() {
            const list = [{ name: "All", test: () => true }];
            for (const folder of EX.store.folders()) list.push({ name: folder.name, test: (s) => s.folderId === folder.id });
            return list;
        }

        function expandItems(group, query) {
            const pool = EX.store.snippets().filter((s) => s && s.abbr && s.body && group.test(s));
            return EX.trigger.suggest(pool, query, 8).map((s) => ({ kind: "snippet", snippet: s }));
        }

        /* --- [ i ] - only tabs with matches for the current query are shown - */
        function visibleGroups(query) {
            const groups = expandGroups();
            const visible = [{ name: groups[0].name, group: groups[0], items: expandItems(groups[0], query) }];
            for (let i = 1; i < groups.length; i++) {
                const items = expandItems(groups[i], query);
                if (items.length) visible.push({ name: groups[i].name, group: groups[i], items: items });
            }
            return visible;
        }

        function authorItems(ctx) {
            /* inside "{{= ...", so close the token after the helper */
            if (ctx.kind === "expr") {
                return EX.template.matchHelpers(ctx.query, EX.template.FN_HELPERS).map((h) => ({
                    kind: "helper",
                    tag: h.tag,
                    label: h.label,
                    detail: h.detail,
                    text: h.text + "}}",
                    back: (h.back || 0) + 2,
                }));
            }
            if (ctx.kind === "include") {
                return EX.trigger
                    .suggest(EX.store.snippets(), ctx.query, 6)
                    .map((s) => ({ kind: "helper", tag: "include", label: s.abbr, detail: s.name || "Snippet", text: s.abbr, back: 0 }));
            }
            /* already inside "{{", so strip the opening braces and shift the caret offset */
            return EX.template.matchHelpers(ctx.query, EX.template.HELPERS).map((h) => ({
                kind: "helper",
                tag: h.tag,
                label: h.label,
                detail: h.detail,
                text: h.text.replace(/^\{\{/, ""),
                back: Math.max(0, (h.back || 0) - 2),
            }));
        }

        function position() {
            const rect = EX.trigger.caretRectFor(target);
            const hostRect = host.getBoundingClientRect();
            const gap = 4;
            let top = rect ? rect.bottom + gap : 12;
            let left = rect ? rect.left : 12;
            if (top + hostRect.height > window.innerHeight - 8) top = Math.max(8, (rect ? rect.top : 0) - hostRect.height - gap);
            left = Math.max(8, Math.min(left, window.innerWidth - hostRect.width - 8));
            host.style.top = Math.round(top) + "px";
            host.style.left = Math.round(left) + "px";
        }

        function paint(items) {
            rows = [];
            host.textContent = "";

            if (mode === "expand" && state && state.groups.length > 1) {
                const tabsRow = el("div", { class: "suggest-tabs" });
                state.groups.forEach((group, i) => {
                    const tab = el("div", { class: "suggest-tab" + (i === state.groupIndex ? " active" : ""), text: group.name });
                    tab.addEventListener("mousedown", (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        switchTab(i);
                    });
                    tabsRow.append(tab);
                });
                tabsRow.append(el("span", { class: "suggest-count", text: items.length + (items.length === 1 ? " match" : " matches") }));
                host.append(tabsRow);
            }

            items.forEach((item, i) => {
                const row = el("div", { class: "suggest-item" });
                const isHelper = item.kind === "helper";
                row.append(
                    el("span", { class: "suggest-abbr", text: isHelper ? item.tag : item.snippet.abbr }),
                    el("span", { class: "suggest-name", text: isHelper ? item.label : item.snippet.name || "Untitled" })
                );
                if (isHelper) row.title = item.label + " \u2014 " + item.detail;
                row.addEventListener("mousedown", (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    pick(item);
                });
                row.addEventListener("mouseenter", () => setActive(i));
                host.append(row);
                rows.push(row);
            });
            if (!items.length) host.append(el("div", { class: "suggest-empty", text: "no matches" }));
            if (rows[active]) rows[active].classList.add("active");
            host.style.display = "";
            position();
        }

        function setActive(idx) {
            if (!state || !rows.length) return;
            active = ((idx % rows.length) + rows.length) % rows.length;
            rows.forEach((row, i) => row.classList.toggle("active", i === active));
            if (rows[active]) rows[active].scrollIntoView({ block: "nearest" });
        }

        function hide() {
            host.style.display = "none";
            host.textContent = "";
            state = null;
            active = 0;
            rows = [];
        }

        function refresh() {
            if (!target.isConnected) {
                hide();
                return;
            }
            if (suppress) {
                suppress = false;
                hide();
                return;
            }

            if (mode === "author") {
                const ctx = tokenContext(target);
                if (!ctx) {
                    hide();
                    return;
                }
                const items = authorItems(ctx);
                if (!items.length) {
                    hide();
                    return;
                }
                state = { before: { start: ctx.start, end: ctx.end, node: null, word: ctx.query }, items: items, groupIndex: 0 };
                active = 0;
                paint(items);
                return;
            }

            const before = EX.trigger.fieldTextBefore(target);
            if (!before || !before.word) {
                hide();
                return;
            }
            const win = EX.trigger.triggerWindow(before);
            const visible = visibleGroups(win.query);
            const activeName = state ? state.groups[state.groupIndex].name : "All";
            let gi = visible.findIndex((entry) => entry.name === activeName);
            if (gi < 0) gi = 0;

            const items = visible[gi].items;
            if (!items.length && !win.anchored) {
                hide();
                return;
            }
            state = { before: Object.assign(before, { start: win.start, word: win.query }), items: items, groups: visible.map((entry) => entry.group), groupIndex: gi, query: win.query };
            active = 0;
            paint(items);
        }

        function switchTab(index) {
            if (!state || !state.groups || state.groups.length < 2 || index === state.groupIndex) return;
            state.groupIndex = index;
            const items = expandItems(state.groups[state.groupIndex], state.query);
            state.items = items;
            active = 0;
            paint(items);
        }

        function cycle(dir) {
            if (!state || !state.groups) return;
            const count = state.groups.length;
            if (count < 2) return;
            switchTab((((state.groupIndex + dir) % count) + count) % count);
        }

        function pick(item) {
            const before = state ? state.before : null;
            hide();
            suppress = true;

            if (item.kind === "helper") {
                if (before) insertRaw(target, before, item.text, item.back);
                return;
            }
            expandInto(target, before, item.snippet, "").then((done) => {
                if (done) flash("Expanded " + item.snippet.abbr);
            });
        }

        target.addEventListener("input", () => refresh());

        target.addEventListener("keydown", (event) => {
            if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;

            if (state) {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    setActive(active + (event.key === "ArrowDown" ? 1 : -1));
                    return;
                }
                if (event.key === "Tab" && !event.shiftKey) {
                    event.preventDefault();
                    const item = state.items[active];
                    if (item) pick(item);
                    return;
                }
                if (event.key === "Escape") {
                    event.preventDefault();
                    hide();
                    return;
                }
                if (mode === "expand" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
                    if (state.groups.length > 1) {
                        event.preventDefault();
                        cycle(event.key === "ArrowRight" ? 1 : -1);
                    } else {
                        hide();
                    }
                    return;
                }
                if (event.key === "Home" || event.key === "End") {
                    hide();
                    return;
                }
            }

            if (mode !== "expand") return;

            const delimiter = EX.trigger.delimiterFromEvent(event);
            if (delimiter == null) return;

            const before = EX.trigger.fieldTextBefore(target);
            if (!before || !before.word) {
                if (state) hide();
                return;
            }

            const pool = EX.store.snippets().filter((s) => s && s.abbr && s.body);
            const match = EX.trigger.lookup(EX.trigger.buildIndex(pool), before.word);
            if (!match) {
                if (state) hide();
                return;
            }

            event.preventDefault();
            hide();
            expandInto(target, before, match, delimiter).then((done) => {
                if (done) flash("Expanded " + match.abbr);
            });
        });

        document.addEventListener("mousedown", (event) => {
            if (state && !host.contains(event.target) && event.target !== target) hide();
        });

        const handle = { target: target, host: host, hide: hide };
        livePopups.push(handle);
        return handle;
    }

    async function expandInto(field, before, snippet, delimiter) {
        const env = EX.template.envFromSettings(EX.store.settings());
        let defs = [];
        try {
            defs = EX.template.fillDefs(snippet.body, resolveBody, env.globals);
        } catch (err) {
            flash("Template error: " + err.message);
            return false;
        }

        let fills = {};
        if (defs.length) {
            const answer = await askFills(defs, snippet);
            /* the modal stole focus; without it the caret position is set but invisible */
            field.focus();
            if (!answer) return false;
            fills = answer;
        }

        const clipboard = await readClipboard(snippet.body);
        const result = EX.template.render(snippet.body, Object.assign({}, env, { fills: fills, clipboard: clipboard, resolve: resolveBody }));
        if (!result.ok) {
            flash("Template error: " + result.error);
            return false;
        }

        const marker = EX.template.cursorMark;
        let text = result.text;
        if (snippet.html) text = EX.trigger.htmlToText(text);
        if (field.tagName === "INPUT") text = EX.trigger.flattenMarked(text, marker);
        const cursorAt = text.indexOf(marker);
        if (cursorAt >= 0) text = text.split(marker).join("");

        EX.trigger.insertIntoField(field, before.start, before.end, text + delimiter);

        if (cursorAt >= 0) {
            const caret = before.start + cursorAt;
            field.setSelectionRange(caret, caret);
        }

        return true;
    }

    function askFills(defs, snippet) {
        return new Promise((resolve) => {
            const fields = [];
            const content = el("div", { class: "fill-form" });
            let settled = false;

            const finish = (value) => {
                if (settled) return;
                settled = true;
                modal.close();
                resolve(value);
            };

            for (const def of defs) {
                const id = "fill-" + def.name.replace(/[^A-Za-z0-9]+/g, "-");
                let input;

                if (def.type === "select") {
                    input = el("select", { id: id });
                    for (const option of def.options) input.append(el("option", { value: option, text: option }));
                } else if (def.type === "checkbox") {
                    input = el("input", { id: id, type: "checkbox" });
                } else if (def.type === "date") {
                    input = el("input", { id: id, type: "date" });
                    input.value = new Date().toISOString().slice(0, 10);
                } else {
                    input = el("input", { id: id, type: "text", value: def.def || "", spellcheck: "false" });
                }

                input.className = "fill-input";
                const wrap = el("label", { class: "field" + (def.type === "checkbox" ? " check" : ""), for: id }, el("span", { text: def.name }), input);
                fields.push({ def: def, input: input });
                content.append(wrap);

                if (def.type !== "checkbox") {
                    input.addEventListener("keydown", (event) => {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            submit();
                        }
                    });
                }
            }

            const submit = () => {
                const values = {};
                for (const field of fields) {
                    values[field.def.name] = field.def.type === "checkbox" ? (field.input.checked ? "x" : "") : field.input.value;
                }
                finish(values);
            };

            const modal = openModal({
                title: "Fill in \u2014 " + (snippet.abbr || snippet.name),
                content: content,
                narrow: true,
                actions: [button("Cancel", () => finish(null)), el("button", { class: "primary-btn", type: "button", text: "Insert", onclick: submit })],
                onClose: () => {
                    if (!settled) {
                        settled = true;
                        resolve(null);
                    }
                },
            });
        });
    }

    /* ---------- modals ---------- */

    function openModal(options) {
        const root = $("#modal-root");
        const overlay = el("div", { class: "modal-overlay" });
        const dialog = el("div", {
            class: "modal" + (options.narrow ? " narrow" : "") + (options.wide ? " wide" : ""),
            role: "dialog",
            "aria-modal": "true",
            "aria-label": options.title,
        });

        const closeBtn = el("button", { class: "x-btn", type: "button", "aria-label": "Close", text: "\u00d7" });
        const head = el("div", { class: "modal-head" }, el("h2", { text: options.title }), closeBtn);
        const body = el("div", { class: "modal-body" });

        if (options.content) body.append(options.content);

        dialog.append(head, body);
        if (options.actions) dialog.append(el("div", { class: "modal-foot" }, ...options.actions));
        overlay.append(dialog);
        root.append(overlay);

        function close() {
            if (!overlay.isConnected) return;
            overlay.remove();
            document.removeEventListener("keydown", onKey, true);
            if (options.onClose) options.onClose();
        }

        function onKey(event) {
            if (event.key === "Escape") {
                event.stopPropagation();
                close();
            }
        }

        overlay.addEventListener("mousedown", (event) => {
            if (event.target === overlay) close();
        });
        closeBtn.addEventListener("click", close);
        document.addEventListener("keydown", onKey, true);

        const focusTarget = dialog.querySelector("input:not([type=checkbox]), select, textarea, button.primary-btn");
        if (focusTarget) setTimeout(() => focusTarget.focus(), 0);

        return { close: close, dialog: dialog, body: body };
    }

    function openSettings() {
        const content = el("div", {});

        const hosts = el("textarea", { spellcheck: "false", placeholder: "example.com\n*.example.org" });
        hosts.value = EX.store.settings().excludedHosts || "";
        hosts.addEventListener("input", () => EX.store.setSetting("excludedHosts", hosts.value));

        const suggestBox = el("input", { type: "checkbox" });
        suggestBox.checked = EX.store.settings().suggest !== false;
        suggestBox.addEventListener("change", () => EX.store.setSetting("suggest", suggestBox.checked));

        const settingsNow = () => EX.store.settings();

        let systemTz = "";
        try {
            systemTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        } catch (err) {
            systemTz = "";
        }

        const tzInput = el("input", { type: "text", spellcheck: "false", placeholder: systemTz ? "System default (" + systemTz + ")" : "System default" });
        tzInput.value = settingsNow().timezone || "";
        tzInput.addEventListener("change", () => {
            const v = tzInput.value.trim();
            if (v) {
                try {
                    new Intl.DateTimeFormat("en-US", { timeZone: v });
                } catch (err) {
                    tzInput.value = settingsNow().timezone || "";
                    flash("Unknown timezone: " + v);
                    return;
                }
            }
            EX.store.setSetting("timezone", v);
        });

        function fmtInput(key, placeholder) {
            const input = el("input", { type: "text", spellcheck: "false", placeholder: placeholder });
            input.value = (settingsNow().dateFormats || {})[key] || "";
            input.addEventListener("input", () => {
                const fmts = Object.assign({}, settingsNow().dateFormats);
                fmts[key] = input.value.trim();
                EX.store.setSetting("dateFormats", fmts);
            });
            return input;
        }

        const varsBox = el("div", { class: "settings-vars" });

        function saveGlobals() {
            const globals = {};
            for (const row of varsBox.querySelectorAll(".settings-var-row")) {
                const name = row.querySelector(".settings-var-name").value.trim();
                const value = row.querySelector(".settings-var-value").value;
                if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
                if (name === "true" || name === "false" || name === "null" || name === "undefined") continue;
                globals[name] = value;
            }
            EX.store.setSetting("globals", globals);
        }

        function varRow(name, value) {
            const nameIn = el("input", { class: "settings-var-name", type: "text", spellcheck: "false", placeholder: "name", value: name || "" });
            const valIn = el("input", { class: "settings-var-value", type: "text", spellcheck: "false", placeholder: "value", value: value == null ? "" : String(value) });
            nameIn.addEventListener("input", saveGlobals);
            valIn.addEventListener("input", saveGlobals);
            const row = el("div", { class: "settings-var-row" }, nameIn, valIn);
            const remove = button("×", () => {
                row.remove();
                saveGlobals();
            }, "icon-btn settings-var-remove");
            remove.title = "Remove variable";
            row.append(remove);
            return row;
        }

        for (const [gName, gValue] of Object.entries(settingsNow().globals || {})) varsBox.append(varRow(gName, gValue));

        const addVarBtn = button("+ Add variable", () => {
            varsBox.append(varRow("", ""));
            const last = varsBox.querySelector(".settings-var-row:last-child .settings-var-name");
            if (last) last.focus();
        });

        const file = el("input", { type: "file", accept: "application/json,.json", hidden: true });
        file.addEventListener("change", async () => {
            const picked = file.files && file.files[0];
            if (!picked) return;
            const text = await picked.text();
            try {
                EX.store.importJSON(text);
                state.selectedId = (EX.store.snippets()[0] || {}).id || null;
                state.filter = "all";
                renderAll();
                flash("Library imported");
            } catch (err) {
                window.alert("Import failed: " + err.message);
            }
        });

        const exportBtn = button("Export JSON", async () => {
            try {
                await navigator.clipboard.writeText(EX.store.exportJSON());
                flash("Library JSON copied");
            } catch (err) {
                const blob = new Blob([EX.store.exportJSON()], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const link = el("a", { href: url, download: "expand-library.json" });
                document.body.append(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
            }
        });

        const importBtn = button("Import JSON", () => file.click());

        const sectionLabel = (text) => el("div", { class: "settings-label", text: text });

        content.append(
            sectionLabel("Expansion \u00b7 extension"),
            el("label", { class: "field check settings-check" }, el("span", { text: "Suggest snippets while typing" }), suggestBox),
            el("label", { class: "field" }, el("span", { text: "Never expand on these sites" }), hosts),
            sectionLabel("Dates"),
            el("label", { class: "field" }, el("span", { text: "Timezone (blank = system)" }), tzInput),
            el("label", { class: "field" }, el("span", { text: "Short date format" }), fmtInput("short", "MM/DD/YY")),
            el("label", { class: "field" }, el("span", { text: "Long date format" }), fmtInput("long", "MMMM D, YYYY")),
            el("label", { class: "field" }, el("span", { text: "Time format" }), fmtInput("time", "HH:mm")),
            el("p", { class: "help-note", text: "Used by {{date:short}}, {{date:long}}, {{time}} and today(\"short\") in expressions. Format letters: YYYY YY MMMM MMM MM M DD D dddd ddd HH hh mm ss A a." }),
            sectionLabel("Global variables"),
            varsBox,
            el("div", { class: "row-actions" }, addVarBtn),
            el("p", { class: "help-note", text: "Any snippet can use these: {{= name}}, {{if num(age) >= 18}}. Values are text; a fill-in or {{set}} with the same name wins for that run. timezone, dateShort, dateLong and timeFormat are reserved for the date settings." }),
            sectionLabel("Library"),
            el("div", { class: "row-actions" }, exportBtn, importBtn, file)
        );

        const modal = openModal({
            title: "Settings",
            content: content,
            actions: [el("button", { class: "primary-btn", type: "button", text: "Done", onclick: () => modal.close() })],
        });
    }

    function openHelp() {
        const rows = [
            ["{{fill:Client}}", "Ask for a value. Blank answer renders empty."],
            ["{{fill:Client|Acme}}", "Text field with a default."],
            ["{{fill:Plan|select:Basic, Pro}}", "Menu; the first option is the default."],
            ["{{fill:Plan|select:Basic, Pro|hidden}}", "Ask and store, but print nothing at that spot. Use the answer later with {{= Plan}}, {{set}} or {{if}} — like piping it on instead of printing it."],
            ["{{fill:Rush|checkbox}}", "x when ticked, empty when not."],
            ["{{fill:Due|date}}", "Date picker, ISO value."],
            ["{{date:MMMM D, YYYY}}", "Date tokens: YYYY YY MMMM MMM MM M DD D ddd dddd HH hh mm ss A a."],
            ["{{time:HH:mm}}", "Clock time, same format tokens."],
            ["{{clipboard}}", "Whatever is on the clipboard when it expands."],
            ["{{cursor}}", "Where the caret lands after insertion."],
            ["{{uuid}} / {{random:a,b,c}}", "Fresh id, or one of the options."],
            ["{{snippet:abbr}}", "Inline another snippet by its abbreviation. The reference works with or without leading punctuation too."],
            ["{{set total = 2 + 3}}", "Store a variable for later tokens."],
            ["{{= total * 2}}", "Print an expression."],
            ["{{if hours > 20}} ... {{else}} ... {{/if}}", "Conditional blocks, {{elseif}} also works."],
            ["+ - * / % ** ( )", "Arithmetic, with comparisons == != < <= > >= and && || !."],
            ["num str upper lower cap trim len round floor ceil abs min max money pad2 contains startsWith endsWith replace repeat today addDays", "Helpers you can call inside {{= ...}} and {{set ...}}."],
            ["sig then space", "Finish the abbreviation and type the delimiter and it expands in any text field. A leading ; is an optional prefix some people use so everyday words do not trigger by accident \u2014 Expand does not require it. Case-sensitive matching is a per-snippet setting."],
            ["sig, Tab", "Matches also surface while you type: arrows pick, Tab inserts, Esc closes, left and right switch groups. Typing ; alone opens the full list too, if you use that prefix."],
            ["{{ in the body", "Typing {{ in the body editor opens token suggestions; inside {{= }} it lists expression helpers."],
            ["Formatted", "Tick it next to Body to treat the body as HTML: bold, links and bullets land formatted in rich editors, and flatten to text everywhere else."],
        ];

        const list = el("ul", { class: "help-list" });
        for (const [code, desc] of rows) {
            list.append(el("li", {}, el("code", { text: code }), el("span", { text: desc })));
        }

        const content = el(
            "div",
            {},
            el("h3", { class: "help-h", text: "Snippet language" }),
            list,
            el("h3", { class: "help-h", text: "Triggers" }),
            el("p", { class: "help-note", text: "Abbreviations expand on the delimiter that ends the word: space, tab, enter, or punctuation. No prefix is required: a leading ; (or similar) is only a suggestion people adopt so common words do not expand by accident later. Fill-ins show a small form, then the whole block lands. Case-sensitive matching is off unless a snippet says otherwise." }),
            el("p", { class: "help-note", text: "The long version \u2014 conditions, math, the toolbox \u2014 lives under Docs in the sidebar." })
        );

        const modal = openModal({ title: "Syntax guide", content: content, wide: true, actions: [button("Close", () => modal.close())] });
    }

    /* ---------- status ---------- */

    let flashTimer = null;

    function updateStatus() {
        const count = EX.store.snippets().length;
        const folders = EX.store.folders().length;
        $("#status-left").textContent = count + (count === 1 ? " snippet" : " snippets") + " \u00b7 " + folders + (folders === 1 ? " folder" : " folders");
        if (!flashTimer) $("#status-right").textContent = "";
    }

    function flash(message) {
        const node = $("#status-right");
        node.textContent = message;
        node.classList.add("flash");
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => {
            flashTimer = null;
            node.classList.remove("flash");
            node.textContent = "";
        }, 1600);
    }

    /* ---------- boot ---------- */

    function renderAll() {
        if (state.selectedId && !EX.store.getSnippet(state.selectedId)) state.selectedId = null;
        applyTheme();
        renderFolders();
        renderList();
        renderDetail();
        updateStatus();
        const docsMode = state.view === "docs";
        $(".shell").classList.toggle("docs-mode", docsMode);
        $("#docs").hidden = !docsMode;
        $("#open-docs").classList.toggle("active", docsMode);
    }

    function openDocs() {
        state.view = "docs";
        renderDocs();
        renderAll();
    }

    /* ---------- docs ---------- */

    let docsBuilt = false;

    function docsHTML() {
        const esc = (s) => EX.trigger.escapeHTML(s);
        const pre = (s) => "<pre>" + esc(s) + "</pre>";
        const pair = (leftLabel, left, rightLabel, right) =>
            '<div class="docs-pair">' +
            '<div><div class="docs-pair-label">' + leftLabel + "</div>" + pre(left) + "</div>" +
            '<div><div class="docs-pair-label">' + rightLabel + "</div>" + pre(right) + "</div>" +
            "</div>";
        const table = (head, rows) =>
            "<table><thead><tr>" + head.map((h) => "<th>" + esc(h) + "</th>").join("") + "</tr></thead><tbody>" +
            rows.map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>").join("") +
            "</tbody></table>";
        const code = (s) => "<code>" + esc(s) + "</code>";
        const bullets = (items) => "<ul>" + items.map((i) => "<li>" + i + "</li>").join("") + "</ul>";

        return [
            {
                id: "start",
                g: "Basics",
                h: "How expansion works",
                html:
                    "<p>Two ways to expand — same result:</p>" +
                    bullets([
                        "<strong>Delimiter:</strong> type the full abbreviation, then space / tab / enter / punctuation. Exact match required; case must match only if that snippet's <strong>Case sensitive</strong> is on.",
                        "<strong>Suggestion list:</strong> matches appear as you type (abbreviations, then snippet names). <kbd>↑</kbd><kbd>↓</kbd> move, <kbd>Tab</kbd> inserts, <kbd>Esc</kbd> closes, <kbd>←</kbd><kbd>→</kbd> switch folder tabs.",
                    ]) +
                    "<p><strong>Prefix is optional.</strong> Nothing requires a <code>;</code>. People add one (or any rare character) as a marker so ordinary words don't expand mid-sentence later — e.g. bare <code>date</code> would fire every time you write the word “date”. Typing <code>;</code> alone opens the full list; that browse shortcut is the only special behaviour.</p>" +
                    '<p class="tip">Runs in text inputs, textareas, rich editors, shadow DOM and iframes. Not in password/number/read-only fields, or sites blocked in Settings.</p>',
            },
            {
                id: "anatomy",
                g: "Basics",
                h: "What's in a body",
                html:
                    table(["In the body", "Kind", "Does"], [
                        ["Plain text", "Literal", "Copied exactly, newlines included"],
                        [code("{{fill:…}} {{date:…}} {{= …}} {{snippet:…}}"), "Output token", "Prints a value in place"],
                        [code("{{set x = …}}"), "Assignment", "Stores a value, prints nothing"],
                        [code("{{if}} {{elseif}} {{else}} {{/if}}"), "Control", "Keeps one section, drops the rest"],
                    ]) +
                    "<ol><li>Included snippets are pasted in first — their blanks and names become part of this body.</li>" +
                    "<li>The form is built from the <strong>whole</strong> body — untaken branches included.</li>" +
                    "<li>Body evaluates top to bottom: sets store, conditions choose, tokens print.</li>" +
                    "<li>Any error (unknown variable/function/snippet, unclosed tag) aborts — nothing is inserted.</li></ol>" +
                    '<p class="tip">There is no escape for literal <code>{{</code> in a body. Every <code>{{ … }}</code> is an instruction.</p>',
            },
            {
                id: "fills",
                g: "Values",
                h: "Blanks you fill in",
                html:
                    pre("{{fill:Name|modifier}}   Name = label + variable name  ·  modifier = field type") +
                    table(["Syntax", "Field", "Answer stored"], [
                        [code("{{fill:Client}}"), "Text, empty", "Typed text, or empty"],
                        [code("{{fill:Client|Acme}}"), "Text, default Acme", "Acme unless overwritten"],
                        [code("{{fill:Plan|select:Basic, Pro}}"), "Dropdown", "Chosen option (first preselected)"],
                        [code("{{fill:Paid|checkbox}}"), "Checkbox", code("x") + " if ticked, empty if not"],
                        [code("{{fill:Due|date}}"), "Date picker", code("YYYY-MM-DD") + " text, or empty"],
                    ]) +
                    bullets([
                        "<strong>Asked once:</strong> repeat the same name, first occurrence defines type + default. Later variants ignored.",
                        "<strong>Answers are text</strong> — even <code>10</code>. See Numbers for conversion.",
                        "<strong>Expression-only names get a field:</strong> <code>{{set r = num(Rate)}}</code> creates a <code>Rate</code> text field even though Rate never prints. Explicit <code>{{fill:Rate|120}}</code> anywhere upgrades it to a defaulted field.",
                        "<strong>Spaces in names</strong> (<code>{{fill:Next step}}</code>) work as labels only. A name used in expressions must be one word — see Variables.",
                        "<strong>Blank is allowed:</strong> prints empty; fed to <code>num()</code> it becomes 0.",
                        "<strong>Hidden answers (pipe, don’t print):</strong> end any fill spec with <code>|hidden</code> — <code>{{fill:Plan|select:Basic, Pro|hidden}}</code> asks on the form and stores the answer, but prints nothing where the tag sits. Use it later with <code>{{= Plan}}</code>, <code>{{set}}</code> or <code>{{if}}</code>. Works on text (<code>{{fill:Code|42|hidden}}</code>), checkbox and date fills too; a plain <code>{{fill:Plan}}</code> later in the body still prints the stored answer where you put it.",
                    ]) +
                    pair(
                        "Body",
                        "Hi {{fill:Name}},\nYour {{fill:Item|coffee grinder}} ships tomorrow.",
                        "Form answers: Dana / Enter",
                        "Hi Dana,\nYour coffee grinder ships tomorrow."
                    ),
            },
            {
                id: "tokens",
                g: "Values",
                h: "Blanks that fill themselves",
                html:
                    table(["Token", "Prints"], [
                        [code("{{date:YYYY-MM-DD}}"), "Today, in your shape"],
                        [code("{{date:short}} {{date:long}}"), "Your Short / Long formats from Settings (bare {{date}} stays ISO YYYY-MM-DD)"],
                        [code("{{time:HH:mm}}"), "Current time"],
                        [code("{{clipboard}}"), "Clipboard contents right now"],
                        [code("{{cursor}}"), "Nothing — caret lands here after inserting"],
                        [code("{{uuid}}"), "Fresh random id"],
                        [code("{{random:a,b,c}}"), "One option, random (comma-split, trimmed)"],
                    ]) +
                    "<h3>Date / time shapes — tokens are case-sensitive, longest match wins</h3>" +
                    table(["Token(s)", "Meaning | example (Mon 14 Dec 2026, 09:41:07 AM)"], [
                        [code("YYYY YY"), "Year | 2026 · 26"],
                        [code("MMMM MMM MM M"), "Month | December · Dec · 12 · 12"],
                        [code("DD D"), "Day of month | 14 · 14"],
                        [code("dddd ddd"), "Weekday | Monday · Mon"],
                        [code("HH H"), "Hour 24h | 09 · 9"],
                        [code("hh h"), "Hour 12h | 09 · 9"],
                        [code("mm ss"), "Minutes · seconds | 41 · 07"],
                        [code("A a"), "AM/PM | AM · am"],
                    ]) +
                    bullets([
                        "Non-token characters are literal: <code>{{date:MMM D, YYYY}}</code> → <code>Dec 14, 2026</code>.",
                        "<code>MM</code> = month, <code>mm</code> = minutes. The classic mix-up.",
                        "<code>{{cursor}}</code>: use one. Caret goes to the first; extras are removed.",
                        "<code>{{clipboard}}</code>: copy first, expand second. Try-it preview shows a placeholder.",
                    ]),
            },
            {
                id: "variables",
                g: "Values",
                h: "Names for values ({{set}})",
                html:
                    pre("{{set name = expression}}     store, prints nothing\n{{= name}}                    print it later") +
                    "<h3>Names</h3>" +
                    bullets([
                        "Pattern: starts with a letter or <code>_</code>, then letters/digits/<code>_</code>. No spaces, no leading digit.",
                        "<strong>Case-sensitive:</strong> <code>Hours</code> and <code>hours</code> are two different variables.",
                        "Avoid <code>true</code> / <code>false</code> / <code>null</code> as names — literals always win, your value is unreachable.",
                        "Avoid function names (<code>money</code>, <code>num</code>…): <code>{{= money}}</code> reads the variable, <code>{{= money(x)}}</code> calls the function. Same name, two behaviours.",
                    ]) +
                    "<h3>Where a variable comes from</h3>" +
                    table(["Source", "Available"], [
                        ["Fill answer", "From line 1 — every fill is already a variable. <code>{{= upper(Client)}}</code> needs no <code>{{set}}</code>"],
                        [code("{{set x = …}}"), "From its own line downward only"],
                        ["Set in an included snippet", "From the include point downward"],
                        ["Set inside a branch", "Only if that branch was taken — see “Where a name works” below"],
                    ]) +
                    pair(
                        "Recommended pattern: alias fills to lowercase names",
                        "{{fill:Hours|10}} {{fill:Rate|120}}\n{{set hours = num(Hours)}}\n{{set total = hours * num(Rate)}}\nTotal: {{= money(total)}}",
                        "Prints (10 / 120)",
                        "10 120\n\n\nTotal: 1,200.00"
                    ) +
                    "<h3>Where a name works — one shared list, strict top-to-bottom</h3>" +
                    bullets([
                        "<strong>Use before its <code>{{set}}</code> line</strong> → <code>unknown variable</code> error, expansion aborted. (Unless a fill has the exact same name.)",
                        "<strong>Reassignment overwrites from that line on.</strong> Text already printed keeps the old value:",
                        "<strong>Names set inside a taken branch stay available after <code>{{/if}}</code>.</strong> Set in a dropped branch → name was never created → using it after the block errors.",
                        "<strong>Includes share the same names:</strong> a name set inside the included body runs at the include point and is still there below it. Same name twice → later value overwrites.",
                    ]) +
                    pre("{{= Client}}                              acme\n{{set Client = upper(Client)}}\n{{= Client}}                              ACME") +
                    "<h3>Types a variable can hold</h3>" +
                    table(["{{set}} from…", "Stored type", "Prints as"], [
                        ["Fill, string literal, text function", "Text", "As-is"],
                        [code("num(…)"), " arithmetic, <code>round/min/max</code>…", "Number", "As-is (see Numbers)"],
                        ["Comparison / logic", "Boolean", code("true") + " / " + code("false")],
                        [code("null"), "Null", "Empty"],
                    ]) +
                    "<h3>Traps</h3>" +
                    bullets([
                        "<strong>Self-assigning a fill name creates no field:</strong> <code>{{set Hours = num(Hours)}}</code> alone → the scanner treats Hours as already-defined, so no Hours field is made and rendering then fails on the unknown variable. Fix: alias (<code>{{set hours = num(Hours)}}</code>) or add an explicit <code>{{fill:Hours}}</code>.",
                        "<strong>Every bare name in an expression is a potential fill.</strong> Names that are already set variables, function names, <code>true/false/null</code>, or inside string literals are skipped; anything else gets a text field. Rename with <code>{{set}}</code> to stop a name becoming a field.",
                        "<strong>A set inside a dropped branch never ran</strong> — see “Where a name works” above. Set shared values before the block, unconditionally.",
                    ]),
            },
            {
                id: "numbers",
                g: "Values",
                h: "Numbers and num()",
                html:
                    "<p>Short version: <code>num(x)</code> reads x as a number; if that fails — or the result is endless (<code>Infinity</code>) — the answer is <code>0</code>. It is the only text-to-number helper, and it does <strong>not</strong> cover everything: most operators convert text to numbers on their own. The tables show where <code>num()</code> is actually required.</p>" +
                    "<h3><code>num()</code> input → output</h3>" +
                    table(["Input", "num() gives", "Why"], [
                        [code('""'), "0", "Empty/blank text → 0"],
                        [code('" 12 "'), "12", "Surrounding spaces ignored"],
                        [code('"12abc"'), "0", "Any trailing junk → not a number → 0"],
                        [code('"1,200"'), "0", "Comma breaks it. Pasted amounts with separators become 0"],
                        [code('"1e3"'), "1000", "Scientific notation parses"],
                        [code('"0x10"'), "16", "Hex parses"],
                        [code('".5"'), "0.5", ""],
                        [code('"08"'), "8", ""],
                        [code('"Infinity"'), "0", "Endless → 0"],
                        [code('"-3"'), "-3", ""],
                        ["true / null", "1 / 0", "Number(true)=1, Number(null)=0"],
                        ["A number", "Unchanged", ""],
                    ]) +
                    "<h3>Where conversion happens without num()</h3>" +
                    table(["Operation on text \"10\"", "Result", "num() needed?"], [
                        [code('"10" + 5'), code('"105"') + " — concatenation", "<strong>Yes</strong> — the one arithmetic trap"],
                        [code('"10" - 5'), "5", "No — minus converts on its own"],
                        [code('"10" * "2"'), "20", "No — converts on its own"],
                        [code('"10" / 4'), "2.5", "No — converts on its own, real division"],
                        [code('-"5"'), "-5", "No — minus sign converts on its own"],
                        [code('"abc" * 2'), code("NaN") + " printed literally", "Yes — turns garbage into 0 instead of NaN"],
                        [code('"10" == 10'), "true", "No — <code>==</code> compares numerically when both sides look numeric"],
                        [code('"10" > "9"'), "false — alphabetical (“1” &lt; “9”)", "<strong>Yes</strong> for numeric comparisons: <code>num(a) &gt; num(b)</code>"],
                        [code('"10" > 9'), "false — mixed types also compare as text", "<strong>Yes</strong>"],
                        [code('money("abc")'), code("NaN") + " — money() does no such check", "Yes first: <code>money(num(x))</code>"],
                        [code('money("")'), "0.00", "No — empty happens to be 0"],
                        [code('{{if "0"}}'), "Taken — any text counts as yes", "<strong>Yes</strong> to test zero: <code>{{if num(x)}}</code>"],
                    ]) +
                    bullets([
                        "<strong>Silent zero:</strong> blank, misspelled, or comma-formatted numbers all become 0 through <code>num()</code> — totals quietly read 0.00. Check the exact field name/case first.",
                        "<strong>Raw arithmetic can still produce:</strong> <code>\"abc\" * 2</code> → <code>NaN</code>, <code>1 / 0</code> → <code>Infinity</code> (and <code>money(1/0)</code> → <code>∞</code>). <code>num()</code> on the <em>inputs</em> prevents the first.",
                        "<strong>Printing:</strong> numbers as-is — <code>0.1 + 0.2</code> prints <code>0.30000000000000004</code>. Use <code>round(x, 2)</code> or <code>money(x)</code> for display.",
                    ]) +
                    "<h3>Operators (complete list)</h3>" +
                    table(["Kind", "Operators", "Notes"], [
                        ["Arithmetic", code("+  -  *  /  %  **"), "<code>%</code> remainder · <code>**</code> power, right-associative (<code>2 ** 3 ** 2</code> = 512)"],
                        ["Compare", code("==  !=  <  <=  >  >="), "See conversion table above"],
                        ["Logic", code("&&  ||  !"), "AND / OR / NOT — results are true/false"],
                        ["Other", code("( )  -x"), "Grouping · minus sign makes a number"],
                    ]) +
                    "<p>Order when there are no parentheses, tightest first: <code>**</code> → <code>* / %</code> → <code>+ -</code> → comparisons → <code>&amp;&amp;</code> → <code>||</code>. Add parentheses when a condition mixes <code>&amp;&amp;</code> and <code>||</code>.</p>" +
                    bullets([
                        "<strong>Strings:</strong> single or double quotes; <code>\\n</code> <code>\\t</code> escapes; <code>+</code> concatenates (converting the other side to text).",
                        "<strong>Yes/no in a condition:</strong> counts as no = <code>false</code>, <code>null</code>, <code>0</code>, <code>\"\"</code>. Everything else counts as yes — including the text <code>\"0\"</code> and <code>\"false\"</code>.",
                        "<strong>Printing:</strong> text as-is · number as-is · boolean <code>true/false</code> · <code>null</code> prints empty.",
                        "<strong>Not available:</strong> ternary <code>?:</code>, <code>Math.</code>-style names, loops, your own functions. Use <code>{{if}}</code> for choices.",
                    ]),
            },
            {
                id: "settings",
                g: "Values",
                h: "Settings: timezone, formats, globals",
                html:
                    table(["In Settings", "Used by"], [
                        ["Timezone (blank = system)", code("{{date:…}}") + ", " + code("{{time}}") + ", " + code('today("…")') + ", " + code("addDays(…)")],
                        ["Short / Long / Time format", code("{{date:short}}") + ", " + code("{{date:long}}") + ", bare " + code("{{time}}") + ", " + code('today("short")')],
                        ["Global variables (name = value)", "Every snippet: " + code("{{= name}}") + ", " + code("{{if num(age) >= 18}}")],
                    ]) +
                    bullets([
                        "<strong>Globals are text</strong> — wrap in " + code("num(age)") + " for math. Names must be one word (letters/digits/underscore, no leading digit), same rule as " + code("{{set}}") + " names.",
                        "<strong>Who wins:</strong> globals first, then fill answers, then " + code("{{set}}") + " from its line on. A name that only exists as a global gets no field on the form.",
                        "<strong>Reserved names</strong> hold the date settings: " + code("timezone") + ", " + code("dateShort") + ", " + code("dateLong") + ", " + code("timeFormat") + ". " + code("today(dateShort)") + " prints today in your short format.",
                        "<strong>Named formats</strong> work in expressions and tokens the same way. Bare " + code("{{date}}") + " stays ISO (" + code("YYYY-MM-DD") + ") so old snippets don’t move.",
                        "<strong>Timezone</strong> is an IANA name like " + code("Asia/Manila") + " or " + code("America/New_York") + ". Blank follows the device clock.",
                    ]) +
                    pair(
                        "Yesterday before noon, today after — AM/PM date",
                        '{{if today("A") == "AM"}}{{= addDays(-1, "short")}}{{else}}{{= today("short")}}{{/if}}',
                        "AM run → / PM run →",
                        "12/13/26 (yesterday)\n12/14/26 (today)"
                    ) +
                    pair(
                        "Hidden answer driving the rest (pipe, don’t print)",
                        '{{fill:Kind|select:Client, Vendor|hidden}}{{if Kind == "Vendor"}}Routing to the vendor desk.{{else}}Routing to the client desk.{{/if}}',
                        "Vendor picked →",
                        "Routing to the vendor desk."
                    ),
            },
            {
                id: "functions",
                g: "Values",
                h: "Ready-made functions",
                html:
                    bullets(["Unknown function name → expansion aborts. Call with parentheses, comma-separated args. Text functions stringify their input (<code>upper(12)</code> → <code>\"12\"</code>)."]) +
                    table(["Call", "Example → result"], [
                        [code("num(x)"), code('num("08")') + " → 8 · full semantics in Numbers"],
                        [code("str(x)"), code('str(42) + "nd"') + " → 42nd"],
                        [code("money(x)"), code("money(2400)") + " → 2,400.00"],
                        [code("round(x, d)"), code("round(1.2345, 2)") + " → 1.23 (d defaults 0)"],
                        [code("floor(x) / ceil(x)"), code("floor(2.9)") + " → 2 · " + code("ceil(2.1)") + " → 3"],
                        [code("abs(x)"), code("abs(-5)") + " → 5"],
                        [code("min(a,b,…) / max(a,b,…)"), code("min(4,2,9)") + " → 2 · " + code("max(4,2,9)") + " → 9"],
                        [code("pad2(x)"), code("pad2(7)") + " → 07"],
                        [code("upper(s) / lower(s)"), code('upper("hi")') + " → HI"],
                        [code("cap(s)"), code('cap("ok")') + " → Ok (first letter only)"],
                        [code("trim(s)"), code('trim("  x  ")') + " → x"],
                        [code("len(s)"), code('len("hello")') + " → 5"],
                        [code("contains(a,b)"), code('contains("note.pdf", ".pdf")') + " → true"],
                        [code("startsWith(a,b) / endsWith(a,b)"), code('startsWith("invoice","inv")') + " → true"],
                        [code("replace(s,a,b)"), code('replace("a-b-a","a","x")') + " → x-b-x (all)"],
                        [code("repeat(s,n)"), code('repeat("-",3)') + " → ---"],
                        [code("today(fmt)"), code('today("MMM D")') + " → Dec 14 (fmt optional, default YYYY-MM-DD)"],
                        [code("addDays(n, fmt)"), code('addDays(7,"MMM D")') + " → today + 7 days; negative counts back"],
                    ]) +
                    '<p class="tip">addDays counts from today only — it cannot count from a date fill.</p>',
            },
            {
                id: "conditionals",
                g: "Choices and reuse",
                h: "If / else: choosing which text lands",
                html:
                    pair(
                        "Body",
                        "{{if num(Hours) > 20}}Priority, net 7.{{else}}Standard, net 30.{{/if}}",
                        "Hours 30 → / 5 →",
                        "Priority, net 7.\nStandard, net 30."
                    ) +
                    bullets([
                        "<strong>First true wins.</strong> Questions run top-down; later branches aren't evaluated. No true branch + no <code>{{else}}</code> → block prints nothing.",
                        "<strong>Order is design:</strong> ask the most specific question first — <code>total &gt; 5000</code> before <code>total &gt; 1000</code>, or 6000 stops at the 5% branch.",
                        "<strong>Questions are full expressions:</strong> comparisons, <code>&amp;&amp;</code> / <code>||</code> / <code>!</code>, parentheses, bool variables, checkbox test <code>{{if Paid}}</code> (ticked <code>\"x\"</code> = true). Numeric fills need <code>num()</code> — see Numbers.",
                        "<strong>Branches hold anything:</strong> lines, lists, fills, includes, nested <code>{{if}}</code>.",
                        "<strong>Fills in a dropped branch are still asked</strong> — the form scans the whole body before questions run. No conditional form exists.",
                        "<strong>Sets in a dropped branch don't run</strong> — later use of that name errors. Set shared values before the block.",
                    ]) +
                    "<h3>Blank lines around branches</h3>" +
                    pair(
                        "Tags on own lines — blank lines kept",
                        "A\n{{if ok}}\nB\n{{/if}}\nC",
                        "Written tight — no blanks",
                        "A\n{{if ok}}B\n{{/if}}C"
                    ) +
                    bullets(["Newlines next to tags are literal branch/outside text. Missing <code>{{/if}}</code> or stray <code>{{else}}</code> → template error, nothing inserted."]),
            },
            {
                id: "includes",
                g: "Choices and reuse",
                h: "Reuse another snippet",
                html:
                    pair(
                        "Body",
                        "Hi {{fill:Name}},\nDraft attached.\n{{snippet:sig}}",
                        "Lands as (Name = Dana)",
                        "Hi Dana,\nDraft attached.\nBest, Alex Rivera…"
                    ) +
                    bullets([
                        "<strong>Reference:</strong> write the target's abbreviation. Leading punctuation optional both ways — <code>{{snippet:sig}}</code> finds <code>;sig</code>, <code>{{snippet:;sig}}</code> finds <code>sig</code>. Case-insensitive. Editor autocomplete (<code>{{snippet:</code>) inserts it exactly as stored.",
                        "<strong>Pasted in first, then read as part of this body:</strong> the other snippet's blanks join this form at this spot; its names run here and stay available below (same-name overwrite applies).",
                        "<strong>Nesting allowed</strong> to a small fixed depth. Self-include/cycle → <code>too deep (cycle?)</code> error. Unknown abbreviation → <code>unknown snippet</code> error. Both abort everything.",
                        "<strong>Formatted targets:</strong> formatting is the outer snippet's chip. Include formatted material only in formatted bodies.",
                    ]),
            },
            {
                id: "formatted",
                g: "Choices and reuse",
                h: "Formatted text",
                html:
                    "<p>The <strong>Formatted</strong> chip switches the body from plain text to HTML. Tokens and fills work identically; only insertion differs:</p>" +
                    table(["Destination", "Result"], [
                        ["Rich editor", "Markup kept: bold, lists, links, headings"],
                        ["Textarea", "Tags stripped, line breaks kept"],
                        ["Single-line input", "Tags stripped, line breaks collapsed to spaces"],
                    ]) +
                    bullets([
                        "<strong>Allowed tags:</strong> p, div, br, b/strong, i/em, u, s, ul/ol/li, a (safe href only), h1–h3, code, pre, blockquote, hr, span. Scripts/styles/handlers stripped on insert.",
                        "<strong>Toolbar</strong> (Bold/Bullets/Link…) appears above the editor when on — wraps selection, no hand-written tags needed.",
                        "<strong>Keep tokens in text content</strong>, not inside tag attributes. Fill answers stay plain text — typing markup into a fill won't create formatting.",
                    ]),
            },
            {
                id: "examples",
                g: "Examples and help",
                h: "Worked examples",
                html:
                    "<h3>1 · Invoice — fills + math + condition</h3>" +
                    pair(
                        "Body",
                        "Invoice {{date:YYYYMM}}-{{fill:Client}}\nHours: {{fill:Hours|8}}  Rate: {{fill:Rate|120}}\nTotal: {{= money(num(Hours) * num(Rate))}}\n{{if num(Hours) > 20}}Priority billing, net 7.{{else}}Standard billing, net 30.{{/if}}",
                        "Acme / 30 / Enter →",
                        "Invoice 202612-Acme\nHours: 30  Rate: 120\nTotal: 3,600.00\nPriority billing, net 7."
                    ) +
                    bullets(["Hours 5 → Total 600.00 + standard line. Nothing else changes. — demo snippet: Invoice line."]) +
                    "<h3>2 · Quote — sets computed once + discount fork</h3>" +
                    pair(
                        "Body",
                        "{{set hours = num(Hours)}}\n{{set rate = num(Rate)}}\n{{set subtotal = hours * rate}}\nQuote — {{fill:Client}}\n{{fill:Hours|10}}h at {{= money(rate)}}/hour\n{{if subtotal > 1500}}Subtotal: {{= money(subtotal)}}\nDiscount 10%: -{{= money(subtotal * 0.1)}}\nTotal: {{= money(subtotal * 0.9)}}{{else}}Total: {{= money(subtotal)}}{{/if}}",
                        "Acme / 20 / 120 →",
                        "Quote — Acme\n20h at 120.00/hour\nSubtotal: 2,400.00\nDiscount 10%: -240.00\nTotal: 2,160.00"
                    ) +
                    bullets([
                        "<strong>Rate gets a field</strong> though it only appears inside <code>{{set}}</code> (Variables → Traps).",
                        "<strong>Blank lines at top:</strong> <code>{{set}}</code> prints nothing, but the newline after each set line is body text and survives. Tighten if unwanted.",
                        "subtotal ≤ 1500 → single Total line. — demo snippet: Project quote.",
                    ]) +
                    "<h3>3 · Email — cursor + include</h3>" +
                    pair(
                        "Body",
                        "Hi {{fill:Name}},\n\n{{cursor}}\n\n{{snippet:sig}}",
                        "Name = Dana →",
                        "Hi Dana,\n[caret here]\nBest, Alex Rivera…"
                    ) +
                    bullets(["Form asks Name only — signature has no fills. Caret waits at <code>{{cursor}}</code> while signature below is already filled."]),
            },
            {
                id: "troubleshooting",
                g: "Examples and help",
                h: "Problems and quick list",
                html:
                    table(["Symptom", "Fix"], [
                        ["Nothing expands on delimiter", "Exact abbreviation? Supported field? Site blocked in Settings? Try suggestion list (matches names too)"],
                        ["Total is 0.00", "Blank/non-numeric fill → <code>num()</code> = 0, or name case mismatch created a second empty field. Match name + case exactly; give defaults"],
                        ["unknown variable “x”", "Used before its <code>{{set}}</code>, wrong case, or set only in a dropped branch. Set it earlier, unconditionally"],
                        ["unknown function", "Bare helper name only — no <code>Math.</code>, no ternary"],
                        ["Template error re {{/if}} / unclosed {{", "Count tags: every <code>{{if}}</code> needs <code>{{/if}}</code>; no stray <code>{{else}}</code>"],
                        ["Blank lines around conditionals / sets", "Newlines beside tags are literal. Write tags tight against text"],
                        ["Form asks for a hidden-looking field", "Name used in <code>{{set}}</code>/<code>{{=}}</code>/<code>{{if}}</code> only. Intended — see Variables"],
                        ["unknown snippet / too deep", "Check abbreviation spelling (prefix tolerated); break include cycles"],
                        ["Preview shows [Name]", "The Try-it panel uses placeholders; a real expansion asks on the form"],
                        ["Caret in wrong place", "Exactly one <code>{{cursor}}</code>, where you want to keep typing"],
                        ["Tags visible / formatting lost", "Formatted chip off, or destination is plain (tags stripped by design)"],
                    ]) +
                    table(["You write", "You get"], [
                        [code("{{fill:Name|default}}"), "Field with default (variants: select / checkbox / date — see Fill-ins)"],
                        [code("{{date:…}} {{time:…}}"), "Today / now, shaped (see Self-filling tokens)"],
                        [code("{{clipboard}} {{cursor}} {{uuid}} {{random:a,b}}"), "Clipboard · caret spot · fresh id · random pick"],
                        [code("{{snippet:abbr}}"), "Another snippet pasted in, in place"],
                        [code("{{set x = expr}}"), "Store value, print nothing (see Variables)"],
                        [code("{{= expr}}"), "Print expression (see Numbers + Functions)"],
                        [code("{{if c}}…{{elseif c2}}…{{else}}…{{/if}}"), "First true branch, else fallback"],
                    ]),
            },
        ];
    }

    let docsSections = [];
    let docsObserver = null;

    function docsSetActive(id) {
        for (const link of document.querySelectorAll(".docs-toc a[data-doc]")) {
            const on = link.dataset.doc === id;
            link.classList.toggle("active", on);
            if (on) link.setAttribute("aria-current", "true");
            else link.removeAttribute("aria-current");
        }
    }

    function docsObserve() {
        if (docsObserver) docsObserver.disconnect();
        const scroller = $("#docs-scroll");
        if (!scroller || typeof IntersectionObserver === "undefined") return;
        docsObserver = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) docsSetActive(entry.target.id.replace(/^docs-/, ""));
                }
            },
            { root: scroller, rootMargin: "-12% 0px -72% 0px", threshold: 0 }
        );
        for (const section of document.querySelectorAll("#docs-scroll section[id]")) docsObserver.observe(section);
    }

    function docsHighlight(terms) {
        const root = $(".docs-main");
        if (!root || !terms.length) return;
        const source = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length).join("|");
        const pattern = new RegExp("(?<![A-Za-z0-9_])(" + source + ")(?![A-Za-z0-9_])", "gi");
        const probe = new RegExp("(?<![A-Za-z0-9_])(?:" + source + ")(?![A-Za-z0-9_])", "i");
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                if (!node.nodeValue || !probe.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
                const parent = node.parentElement;
                if (!parent || parent.closest("mark, script, style")) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            },
        });
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const node of nodes) {
            const parts = node.nodeValue.split(pattern);
            if (parts.length < 2) continue;
            const frag = document.createDocumentFragment();
            for (const part of parts) {
                if (!part) continue;
                if (terms.some((t) => part.toLowerCase() === t)) {
                    const mark = document.createElement("mark");
                    mark.className = "docs-mark";
                    mark.textContent = part;
                    frag.append(mark);
                } else {
                    frag.append(document.createTextNode(part));
                }
            }
            node.replaceWith(frag);
        }
    }

    function docsPaintMain(query) {
        const scroller = $("#docs-scroll");
        const keepScroll = scroller ? scroller.scrollTop : 0;
        const terms = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
        const matches = (section) => {
            if (!terms.length) return true;
            const hay = (section.h + " " + section.html.replace(/<[^>]*>/g, " ")).toLowerCase();
            return terms.every((t) => hay.includes(t));
        };
        const visible = docsSections.filter(matches);

        $(".docs-main").innerHTML =
            '<p class="docs-lead">Start at the top the first time. After that, use Contents or search — sections are grouped by job: basics, values, choices and reuse, then examples and fixes.</p>' +
            visible.map((s) => '<section id="docs-' + s.id + '"><h2>' + EX.trigger.escapeHTML(s.h) + "</h2>" + s.html + "</section>").join("");

        if (terms.length) docsHighlight(terms);
        if (scroller) scroller.scrollTop = keepScroll;
        docsObserve();
        return visible;
    }

    function docsApplySearch(query) {
        const q = String(query || "").trim();
        const visible = docsPaintMain(q);
        const count = $("#docs-search-count");
        if (count) count.textContent = q ? visible.length + (visible.length === 1 ? " matching section" : " matching sections") : "";

        const visibleIds = new Set(visible.map((s) => s.id));
        for (const link of document.querySelectorAll(".docs-toc a[data-doc]")) {
            const li = link.closest("li");
            if (li) li.style.display = visibleIds.has(link.dataset.doc) ? "" : "none";
        }
        for (const group of document.querySelectorAll(".docs-toc-group")) {
            const any = [...group.querySelectorAll("a[data-doc]")].some((a) => visibleIds.has(a.dataset.doc));
            group.style.display = any ? "" : "none";
        }
        if (!q) docsSetActive((visible[0] || {}).id || "");
        return visible;
    }

    function renderDocs() {
        if (docsBuilt) return;
        docsBuilt = true;

        docsSections = docsHTML();
        const groups = [];
        for (const section of docsSections) {
            let group = groups.find((g) => g.name === section.g);
            if (!group) {
                group = { name: section.g, items: [] };
                groups.push(group);
            }
            group.items.push(section);
        }

        const toc =
            '<nav class="docs-toc" aria-label="Documentation contents">' +
            '<div class="docs-toc-title">Contents</div>' +
            '<div class="docs-search">' +
            '<input id="docs-search" class="docs-search-input" type="search" placeholder="Search docs" aria-label="Search documentation" autocomplete="off" spellcheck="false">' +
            '<div id="docs-search-count" class="docs-search-count"></div>' +
            "</div>" +
            groups
                .map(
                    (group) =>
                        '<div class="docs-toc-group"><div class="docs-toc-group-title">' +
                        EX.trigger.escapeHTML(group.name) +
                        "</div><ol>" +
                        group.items
                            .map((s) => '<li><a href="#docs-' + s.id + '" data-doc="' + s.id + '">' + EX.trigger.escapeHTML(s.h) + "</a></li>")
                            .join("") +
                        "</ol></div>"
                )
                .join("") +
            "</nav>";
        const main = '<div class="docs-main"></div>';

        $("#docs-scroll").innerHTML = '<div class="docs-inner">' + toc + main + "</div>";
        docsPaintMain("");

        const input = $("#docs-search");
        input.addEventListener("input", () => docsApplySearch(input.value));
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                const visible = docsApplySearch(input.value);
                const first = visible[0];
                if (first) {
                    const target = document.getElementById("docs-" + first.id);
                    if (target) target.scrollIntoView();
                    docsSetActive(first.id);
                }
            } else if (event.key === "Escape") {
                input.value = "";
                docsApplySearch("");
            }
        });
        for (const link of document.querySelectorAll(".docs-toc a[data-doc]")) {
            link.addEventListener("click", () => docsSetActive(link.dataset.doc));
        }
        docsSetActive("start");
    }

    function newSnippet() {
        state.view = "library";
        const folderId = state.filter !== "all" && state.filter !== "fav" ? state.filter : null;
        const snippet = EX.store.createSnippet({ name: "Untitled snippet", abbr: "", folderId: folderId });
        state.selectedId = snippet.id;
        state.search = "";
        $("#search").value = "";
        if (state.filter === "fav") state.filter = "all";
        renderFolders();
        renderList();
        renderDetail();
        updateStatus();
        const nameInput = $(".name-input");
        if (nameInput) {
            nameInput.focus();
            nameInput.select();
        }
    }

    async function boot() {
        await EX.store.init();

        $("#toggle-theme").addEventListener("click", () => {
            const dark = document.documentElement.dataset.theme === "dark";
            EX.store.setSetting("theme", dark ? "light" : "dark");
            applyTheme();
        });

        $("#open-settings").addEventListener("click", openSettings);

        $("#new-snippet").addEventListener("click", newSnippet);

        $("#new-folder").addEventListener("click", () => {
            state.addingFolder = !state.addingFolder;
            renderFolders();
        });

        $("#search").addEventListener("input", (event) => {
            state.search = event.target.value;
            if (state.view === "docs") state.view = "library";
            renderAll();
        });

        $("#open-docs").addEventListener("click", openDocs);

        $("#sort").addEventListener("change", (event) => {
            state.sort = event.target.value;
            renderList();
        });

        window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
            if ((EX.store.settings().theme || "system") === "system") applyTheme();
        });

        document.addEventListener("keydown", (event) => {
            if ($(".modal-overlay")) return;
            const mod = event.metaKey || event.ctrlKey;
            if (!mod) return;
            if (event.key.toLowerCase() === "k") {
                event.preventDefault();
                $("#search").focus();
                $("#search").select();
            } else if (event.key.toLowerCase() === "n") {
                event.preventDefault();
                newSnippet();
            }
        });

        EX.store.onChange((event) => {
            if (event.type === "saved") {
                $("#status-right").textContent = "Saved " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                return;
            }

            if (event.type === "external") {
                renderAll();
                return;
            }

            if (event.type === "settings") {
                applyTheme();
                updateStatus();
                return;
            }

            renderFolders();
            renderList();
            updateStatus();

            if (event.type === "folders") renderDetail();
        });

        state.selectedId = (EX.store.snippets()[0] || {}).id || null;
        renderAll();
    }

    boot().catch((err) => {
        console.error(err);
        document.body.textContent = "Could not start: " + err.message;
    });
})();
