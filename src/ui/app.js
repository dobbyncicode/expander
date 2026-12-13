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
            try {
                const defs = EX.template.fillDefs(editor.value, resolveBody);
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

            const result = EX.template.render(editor.value, { fills: fills, dryRun: true, cursorMark: "\u25ae", resolve: resolveBody });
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
        let defs = [];
        try {
            defs = EX.template.fillDefs(snippet.body, resolveBody);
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
        const result = EX.template.render(snippet.body, { fills: fills, clipboard: clipboard, resolve: resolveBody });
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

        return [
            {
                id: "start",
                h: "Start here: what expansion actually does",
                html:
                    "<p>A snippet has two parts. The <strong>abbreviation</strong> is the short handle you type. The <strong>body</strong> is the full text stored behind it. Expansion is the moment Expand swaps the handle for the body — after running anything in the body that needs computing, and asking you about anything that needs a human answer first.</p>" +
                    "<p>There are two ways to trigger it, and they do the same job:</p>" +
                    "<ol><li><strong>Finish the abbreviation, then type the delimiter.</strong> The delimiter is the character that ends a word: space, tab, enter, or punctuation such as <code>.</code> , <code>,</code> or <code>?</code>. Type the full abbreviation, type a delimiter, and Expand replaces the abbreviation with the finished body, keeping the delimiter after it. The match is exact: what you typed has to equal a stored abbreviation, letter for letter (unless you ticked that snippet's <strong>Case sensitive</strong> box, in which case letter case must match too).</li>" +
                    "<li><strong>Use the suggestion list while you type.</strong> As you type, matching snippets appear beside the caret — matches against abbreviations first, then against snippet names, so typing <code>recap</code> can surface a snippet whose abbreviation is <code>meet</code>. Keep typing to narrow the list, use the arrow keys to move, <kbd>Tab</kbd> to insert the highlighted snippet in place of what you typed, and <kbd>Esc</kbd> to dismiss. Folder tabs at the top of the list (when there are folders with matches) can be walked with the left and right arrow keys.</li></ol>" +
                    "<p>The list is a shortcut, not a requirement. If suggestions are turned off in Settings, finishing an abbreviation and typing a delimiter still expands. Conversely, the list never expands anything on its own — nothing lands on the page until you press <kbd>Tab</kbd> or type a delimiter.</p>" +
                    "<p>Before anything is inserted, Expand runs the body through the template engine. Fills are collected from the <em>entire</em> body — including inside conditional branches that may not be shown, and inside snippets pulled in with an include (see those sections). If the body has fills, a small form opens and waits for your answers; cancelling it inserts nothing. Then <code>{{set}}</code> lines run top to bottom, conditions are answered, and tokens such as the date are resolved. Only after all of that does text reach the page. If anything fails along the way — an unknown variable, a missing <code>{{/if}}</code> — the expansion is aborted and nothing is inserted.</p>" +
                    '<p class="tip">Expansion runs in plain text inputs, textareas, and rich-text editors (including fields inside shadow DOM and iframes). It does not run in password or number fields, in read-only fields, or on sites you have blocked in Settings.</p>',
            },
            {
                id: "abbreviations",
                h: "The abbreviation, and the optional semicolon",
                html:
                    "<p>Expand does not require any particular prefix. An abbreviation can be a bare word like <code>sig</code> or <code>addr</code>, and it expands exactly like one that starts with punctuation. The semicolon you will see in the demo library — <code>;sig</code>, <code>;quote</code> — is a <strong>convention, not a rule</strong>.</p>" +
                    "<p>The convention exists to prevent messy triggering later. If an abbreviation is an ordinary word, it fires in ordinary prose: a snippet called <code>date</code> would expand every time you finish writing the word “date” in an email, and while you type everyday words the suggestion list fills up with near-matches you never meant to invoke. A short prefix you rarely type by accident — a semicolon is the common choice, but any punctuation or unusual character does the same job — keeps the abbreviation visually distinct in lists and makes accidental expansion almost impossible. The trade-off is a few extra keystrokes.</p>" +
                    "<p>One practical consequence of the semicolon specifically: typing <code>;</code> on its own opens the suggestion list showing everything, and the window Expand searches starts at the semicolon. That makes the semicolon a handy browse key. It is still optional in every other respect — bare abbreviations suggest and expand without it, and an include token such as <code>{{snippet:sig}}</code> finds a snippet stored as <code>;sig</code> (and vice versa), because include lookup matches the abbreviation with or without its leading punctuation.</p>" +
                    '<p class="tip">Rule of thumb: if the abbreviation is a word you also use in normal writing, give it a prefix. If it is a string nobody types by accident, bare is fine.</p>',
            },
            {
                id: "anatomy",
                h: "Anatomy of a body",
                html:
                    "<p>A body is mostly plain text. Everything outside double braces is copied to the page exactly as written, including line breaks. The parts inside <code>{{ … }}</code> are instructions. There are four kinds:</p>" +
                    "<ul><li><strong>Output tokens</strong> print a value where they sit: <code>{{fill:Client}}</code>, <code>{{date:YYYY-MM-DD}}</code>, <code>{{= 2 + 3}}</code>, <code>{{snippet:sig}}</code>.</li>" +
                    "<li><strong><code>{{set}}</code> tokens</strong> store a computed value under a name and print nothing: <code>{{set total = num(Hours) * num(Rate)}}</code>.</li>" +
                    "<li><strong>Control tokens</strong> choose between blocks of text: <code>{{if}}</code>, <code>{{elseif}}</code>, <code>{{else}}</code>, <code>{{/if}}</code>.</li>" +
                    "<li><strong>Text that merely looks like a token</strong> is still a token. There is no escape sequence for literal double braces, so do not write <code>{{</code> in a body unless you mean it as the start of an instruction.</li></ul>" +
                    "<p>Order of operations matters, because it explains most surprises. First, include tokens are replaced by the included snippet's body, spliced in place — that is why an included snippet's fills join the same form, at the position where the include sits. Next, the form is built by scanning the whole resulting body. Then the body is evaluated from top to bottom: <code>{{set}}</code> lines store their values as they are reached (a name used <em>before</em> its <code>{{set}}</code> line is an unknown variable), branches are kept or dropped according to their conditions, and output tokens print.</p>" +
                    pair("Body", "Thanks, {{fill:Name}} —\nYour invoice is ready.\n\n{{cursor}}Best regards", "Lands as", "Thanks, Priya —\nYour invoice is ready.\n\nBest regards, with the caret waiting where {{cursor}} was."),
            },
            {
                id: "fills",
                h: "Fill-ins in depth",
                html:
                    "<p>A fill is a blank in the body that a human fills in at expansion time. The syntax breaks into pieces: <code>{{fill:Name|modifier}}</code>. <code>Name</code> is the label shown on the form and the name the answer is stored under. Everything after the pipe changes what kind of field appears:</p>" +
                    table(["Form", "Field shown", "Value when you just press Enter"], [
                        [code("{{fill:Client}}"), "Empty text field labelled Client", "Whatever you typed, or empty if you typed nothing"],
                        [code("{{fill:Client|Acme}}"), "Text field pre-filled with Acme", "Acme, unless you type over it"],
                        [code("{{fill:Plan|select:Basic, Pro, Team}}"), "Dropdown; the first option is preselected", "Basic"],
                        [code("{{fill:Paid|checkbox}}"), "Checkbox", "<code>x</code> if ticked, empty if not"],
                        [code("{{fill:Due|date}}"), "Date picker", "The chosen date as <code>YYYY-MM-DD</code> text, or empty"],
                    ]) +
                    "<p>Worked through once, in full. This body:</p>" +
                    pair(
                        "Body",
                        "Hi {{fill:Name}},\n\nYour {{fill:Item|coffee grinder}} ships tomorrow.\nReply-in-thread earns 5% off accessories.\n\nBest,\nAlex",
                        "After the form",
                        "Hi Dana,\n\nYour coffee grinder ships tomorrow.\nReply-in-thread earns 5% off accessories.\n\nBest,\nAlex"
                    ) +
                    "<p>Expanding it opens a two-field form. <code>Name</code> starts empty because it has no default. <code>Item</code> already shows <em>coffee grinder</em>; pressing Enter accepts it, typing replaces it. Each answer — including an empty one — is stored under its name and can be used again lower down as a value, and dropped into expressions.</p>" +
                    "<h3>The details people trip over</h3>" +
                    "<ul><li><strong>Asked once, filled everywhere.</strong> If <code>{{fill:Client}}</code> appears three times, the form asks once and all three spots get the same answer. The <em>first</em> occurrence defines the field — its type and default win, and later occurrences are ignored. Put the variant you care about (default, dropdown, checkbox) on the first use.</li>" +
                    "<li><strong>Answers are text, even when they look like numbers.</strong> The <code>10</code> typed into <code>Hours</code> arrives as the text “10”. Print it directly and it looks fine; do arithmetic on it with <code>+</code> and it concatenates instead of adding (see Expressions). Convert with <code>num()</code> before computing.</li>" +
                    "<li><strong>A name used only inside an expression still gets a field.</strong> <code>{{set rate = num(Rate)}}</code> never prints <code>Rate</code>, but the form is built from the whole body, so <code>Rate</code> gets a plain text field anyway. This is deliberate: it is what makes a quote snippet work when the rate is only ever used inside a calculation. The field from an expression reference is always a plain text field with no default — to give it a default or a dropdown, also write an explicit <code>{{fill:Rate|120}}</code> somewhere in the body.</li>" +
                    "<li><strong>Names with spaces are fine for display.</strong> <code>{{fill:Next step}}</code> works as a form label. But a name with a space cannot be referred to inside an expression, because expressions address values by single-word identifiers. If a fill will be used in math or conditions, give it a one-word name such as <code>Hours</code> or <code>NextStep</code>, and remember names are case-sensitive: <code>Hours</code> and <code>hours</code> are different values.</li>" +
                    "<li><strong>Checkbox and date values are conventions, not booleans.</strong> A checkbox fill answers the text <code>x</code> when ticked and empty text when not — which is why wrapping it in brackets, <code>[{{fill:Done|checkbox}}] Done</code>, gives you a checklist. In a condition, test it as text: <code>{{if Paid == \"x\"}}</code>. A date fill answers <code>YYYY-MM-DD</code> text, which prints well directly; there is no helper that does arithmetic on a fill's date, so use <code>addDays()</code> (which counts from today) for computed future dates.</li>" +
                    "<li><strong>Leaving a field blank is allowed.</strong> A blank plain fill prints as empty. A blank numeric fill fed to <code>num()</code> becomes 0, which is how totals quietly become 0.00 — see Troubleshooting.</li></ul>",
            },
            {
                id: "tokens",
                h: "Tokens that fill themselves",
                html:
                    "<p>Not every blank needs a form. These tokens resolve on their own at expansion time:</p>" +
                    table(["Token", "What lands on the page"], [
                        [code("{{date:YYYY-MM-DD}}"), "Today, in the shape you ask for — 2026-12-14, in this case"],
                        [code("{{time:HH:mm}}"), "The current clock time — 09:41, here"],
                        [code("{{clipboard}}"), "Whatever is on your clipboard at the moment of expansion"],
                        [code("{{cursor}}"), "Nothing visible — this is where the caret ends up after inserting"],
                        [code("{{uuid}}"), "A fresh random identifier, different every time"],
                        [code("{{random:small, medium, large}}"), "One of the comma-separated options, chosen at random"],
                    ]) +
                    "<h3>Date and time shapes</h3>" +
                    "<p>After the colon on <code>{{date:…}}</code> and <code>{{time:…}}</code> is a pattern made of tokens. They are case-sensitive, and the longest match wins, so <code>MMMM</code> must be written before <code>MM</code> can mean anything:</p>" +
                    table(["Token", "Meaning", "Example for 14 Dec 2026, 09:41:07"], [
                        [code("YYYY"), "Year, four digits", "2026"],
                        [code("YY"), "Year, two digits", "26"],
                        [code("MMMM"), "Month name in full", "December"],
                        [code("MMM"), "Month name, three letters", "Dec"],
                        [code("MM"), "Month, two digits", "12"],
                        [code("M"), "Month, no padding", "12"],
                        [code("DD"), "Day of month, two digits", "14"],
                        [code("D"), "Day of month, no padding", "14"],
                        [code("dddd"), "Weekday in full", "Monday"],
                        [code("ddd"), "Weekday, three letters", "Mon"],
                        [code("HH"), "Hour, 24-hour clock, two digits", "09"],
                        [code("H"), "Hour, 24-hour clock", "9"],
                        [code("hh"), "Hour, 12-hour clock, two digits", "09"],
                        [code("h"), "Hour, 12-hour clock", "9"],
                        [code("mm"), "Minutes, two digits", "41"],
                        [code("ss"), "Seconds, two digits", "07"],
                        [code("A"), "AM or PM, capitals", "AM"],
                        [code("a"), "am or pm, lowercase", "am"],
                    ]) +
                    "<p>Anything that is not a token is copied literally, so separators are free-form: <code>{{date:MMM D, YYYY}}</code> gives <em>Dec 14, 2026</em>, <code>{{date:YYYY/MM/DD}}</code> gives <em>2026/12/14</em>, and <code>{{time:hh:mm A}}</code> gives <em>09:41 AM</em>. Note that <code>MM</code> is month and <code>mm</code> is minutes — the one pair that differs only by case, and the usual reason a time comes out looking like a date.</p>" +
                    "<h3>The other tokens</h3>" +
                    "<ul><li><strong><code>{{cursor}}</code></strong> marks the spot the caret should be left after insertion. Use it when the part you still need to type sits in the middle of the block — at the start of an email you are about to write, or after a checklist you just inserted. Put one cursor per snippet; the caret lands at the first one and any others are simply removed.</li>" +
                    "<li><strong><code>{{clipboard}}</code></strong> is read at expansion time, so copy first, expand second. In the dashboard's Try-it preview there is nothing to read, and the token shows as a placeholder instead.</li>" +
                    "<li><strong><code>{{random:a,b,c}}</code></strong> splits its options on commas and trims spaces, so an option cannot itself contain a comma. It needs at least one option, and it picks uniformly — there is no way to weight the choices.</li>" +
                    "<li><strong><code>{{uuid}}</code></strong> uses the browser's random id generator. Two expansions never collide in practice; there is no variant token for shorter ids.</li></ul>",
            },
            {
                id: "expressions",
                h: "Expressions: the calculator inside {{= }} and {{set}}",
                html:
                    "<p>Two tokens evaluate expressions. <code>{{= …}}</code> evaluates and prints the result where it sits. <code>{{set name = …}}</code> evaluates and stores the result under a name, printing nothing. The expression language between them is deliberately small — arithmetic, comparisons, string operations, and calls to the listed helper functions. There is no <code>eval</code>, no loops, no user-defined functions, and no ternary <code>?:</code> operator; a yes-or-no choice between blocks of text is what <code>{{if}}</code> is for.</p>" +
                    "<h3>Numbers, text, and the one conversion that matters</h3>" +
                    "<p>Every fill answer is text. Text and numbers are different kinds of value, and <code>+</code> is where the difference bites: if either side of a <code>+</code> is text, the result is text joined together. <code>\"10\" + 5</code> gives <code>105</code>, not <code>15</code>. The other arithmetic operators (<code>-</code>, <code>*</code>, <code>/</code>, <code>%</code>, <code>**</code>) always convert both sides to numbers first. The safe habit is to convert once, explicitly, with <code>num()</code>: <code>num(Hours)</code> turns the text <code>10</code> into the number 10, and turns anything non-numeric — including an empty answer — into 0. To go the other way, <code>str()</code> turns a number into text.</p>" +
                    pair("Body", "{{= \"10\" + 5}}        joins text: 105\n{{= num(\"10\") + 5}}  adds numbers: 15\n{{= 2000 * 0.9}}      1800\n{{= money(1800)}}     1,800.00", "Prints", "105\n15\n1800\n1,800.00") +
                    "<h3>Operators</h3>" +
                    table(["Kind", "Operators", "Notes"], [
                        ["Arithmetic", code("+  -  *  /  %  **"), "<code>%</code> is remainder; <code>**</code> is power and groups right-to-left, so <code>2 ** 3 ** 2</code> is 512"],
                        ["Comparison", code("==  !=  <  <=  >  >="), "Numbers compare numerically; text compares alphabetically. <code>==</code> is forgiving: <code>\"5\" == 5</code> is true"],
                        ["Logic", code("&&  ||  !"), "<code>&amp;&amp;</code> is AND (both true), <code>||</code> is OR (either true), <code>!</code> flips a condition"],
                        ["Grouping", code("( )"), "Parentheses override the usual order: <code>(2 + 3) * 4</code> is 20, not 14"],
                        ["Unary minus", code("-x"), "Negates a number: <code>-num(Hours)</code>"],
                    ]) +
                    "<p>Without parentheses, the order is the one you would expect from arithmetic class: powers first, then multiplication/division/remainder, then addition/subtraction, then comparisons, then <code>&amp;&amp;</code>, then <code>||</code>. Write the parentheses anyway when a condition mixes <code>&amp;&amp;</code> and <code>||</code> — the expression is read by a human later.</p>" +
                    "<h3>Strings, truth, and printing</h3>" +
                    "<p>String literals go in single or double quotes: <code>'Pro'</code>, <code>\"x\"</code>. The escapes <code>\\n</code> and <code>\\t</code> work inside them. Concatenate with <code>+</code>, and the other side is converted to text.</p>" +
                    "<p>In a condition, a value is either truthy or falsy. Falsy means exactly: <code>false</code>, <code>null</code>, the number <code>0</code>, or the empty text <code>\"\"</code>. Everything else is truthy — including the text <code>\"0\"</code>, which is the single most surprising case. A checkbox fill that was ticked answers <code>\"x\"</code> (truthy) and an unticked one answers <code>\"\"</code> (falsy), which is why <code>{{if Paid}}</code> works as a condition on its own.</p>" +
                    "<p>When <code>{{= …}}</code> prints, numbers print as-is (<code>1800</code>), booleans print as <code>true</code> or <code>false</code>, and <code>null</code> prints as nothing. Variable names are case-sensitive, and a name that does not exist — never set, misspelled, or used before its <code>{{set}}</code> line — fails the whole expansion with an <em>unknown variable</em> error.</p>",
            },
            {
                id: "functions",
                h: "The function toolbox",
                html:
                    "<p>Functions are called inside expressions, with parentheses, and may take several comma-separated arguments. An unknown function name fails the expansion the same way an unknown variable does. These are all of them:</p>" +
                    "<h3>Converting and formatting numbers</h3>" +
                    table(["Call", "Example", "Gives"], [
                        [code("num(x)"), code("num(\"08\") + 1"), "9 — text to number; non-numeric becomes 0"],
                        [code("str(x)"), code("str(42) + \"nd\""), "42nd — number to text"],
                        [code("money(x)"), code("money(2400)"), "2,400.00 — two decimals, thousand separators"],
                        [code("round(x, decimals)"), code("round(1.2345, 2)"), "1.23 — decimals defaults to 0"],
                        [code("floor(x) / ceil(x)"), code("floor(2.9) / ceil(2.1)"), "2 / 3 — round down / up to a whole number"],
                        [code("abs(x)"), code("abs(-5)"), "5"],
                        [code("min(a, b, …)"), code("min(4, 2, 9)"), "2 — smallest of the arguments"],
                        [code("max(a, b, …)"), code("max(4, 2, 9)"), "9 — largest of the arguments"],
                        [code("pad2(x)"), code("pad2(7)"), "07 — zero-padded to two digits"],
                    ]) +
                    "<h3>Working with text</h3>" +
                    table(["Call", "Example", "Gives"], [
                        [code("upper(s) / lower(s)"), code("upper(\"hi\") / lower(\"HI\")"), "HI / hi"],
                        [code("cap(s)"), code("cap(\"ok\")"), "Ok — first letter capitalised, the rest untouched"],
                        [code("trim(s)"), code("trim(\"  x  \")"), "x — surrounding spaces removed"],
                        [code("len(s)"), code("len(\"hello\")"), "5"],
                        [code("contains(a, b)"), code("contains(\"note.pdf\", \".pdf\")"), "true"],
                        [code("startsWith(a, b)"), code("startsWith(\"invoice\", \"inv\")"), "true"],
                        [code("endsWith(a, b)"), code("endsWith(\"invoice\", \"ice\")"), "true"],
                        [code("replace(s, a, b)"), code("replace(\"a-b-a\", \"a\", \"x\")"), "x-b-x — every occurrence"],
                        [code("repeat(s, n)"), code("repeat(\"-\", 3)"), "---"],
                    ]) +
                    "<h3>Dates inside expressions</h3>" +
                    "<p><code>today(fmt)</code> and <code>addDays(n, fmt)</code> return formatted date <em>text</em>, using the same shape tokens as <code>{{date:…}}</code>. Both arguments documents are optional in effect — the format defaults to <code>YYYY-MM-DD</code>:</p>" +
                    table(["Call", "Example", "Gives"], [
                        [code("today()"), code("today()"), "2026-12-14"],
                        [code("today(fmt)"), code("today(\"MMM D\")"), "Dec 14"],
                        [code("addDays(n, fmt)"), code("addDays(7, \"MMM D\")"), "The date one week from today; negative n counts backwards"],
                    ]) +
                    "<p>There are no date <em>objects</em> to subtract from each other, and <code>addDays</code> always counts from today — it cannot count from a date fill. If a snippet needs “seven days after the date the user picks”, that arithmetic is outside this language; print the picked date and, if needed, a separately computed <code>addDays</code> date, and do not promise they are linked.</p>" +
                    '<p class="tip">In the body editor, type <code>{{= </code> and then a name — the editor autocompletes these helpers and closes the token for you. The same list, in terse form, is what the syntax-guide popup shows.</p>',
            },
            {
                id: "conditionals",
                h: "Conditionals: {{if}}, {{elseif}}, {{else}}",
                html:
                    "<p>A conditional block is a set of labelled sections of the body, with a question on each section except the last. At expansion time the questions are answered in order; the first section whose question is true is kept, everything else in the block is dropped, and text outside the block is untouched. <code>{{else}}</code> is the section with no question: it is kept only when no question above it was true, and it is optional — with no true branch and no <code>{{else}}</code>, the whole block produces nothing.</p>" +
                    pair(
                        "Body",
                        "{{if num(Hours) > 20}}\nPriority billing — net 7 days.\n{{else}}\nStandard billing — net 30 days.\n{{/if}}",
                        "Hours = 30 lands",
                        "Priority billing — net 7 days."
                    ) +
                    "<p>Read it as a sentence: <em>if hours is greater than twenty</em>, this text; <em>otherwise</em>, that text. The question is a full expression, so it can convert fills with <code>num()</code>, compare text (<code>{{if Plan == \"Pro\"}}</code>), test a checkbox fill directly (<code>{{if Paid}}</code> — ticked is <code>\"x\"</code>, unticked is empty), or combine several questions:</p>" +
                    pre("{{if num(Hours) > 20 && Paid == \"x\"}}\nRush priority billing.\n{{elseif num(Hours) > 20 || num(Hours) == 0}}\nPriority or unscoped — confirm before sending.\n{{else}}\nStandard billing, net 30.\n{{/if}}") +
                    "<p><code>{{elseif}}</code> (one word) adds another question in the chain. Two rules govern it: the questions are tried top to bottom, and the first true one wins — later branches are not even evaluated. That makes ordering a design decision. A discount chain only works if the largest threshold is asked about first:</p>" +
                    table(["Condition order", "Subtotal 6000 lands", "Subtotal 2000 lands", "Subtotal 500 lands"], [
                        ["<code>{{if total &gt; 5000}}</code> 10% · <code>{{elseif total &gt; 1000}}</code> 5% · <code>{{else}}</code> none", "10%", "5%", "none"],
                        ["<code>{{if total &gt; 1000}}</code> 5% · <code>{{elseif total &gt; 5000}}</code> 10% · <code>{{else}}</code> none", "5% — wrong", "5%", "none"],
                    ]) +
                    "<p>Swapping the first two branches quietly breaks the top tier, because 6000 satisfies both questions and stops at the first. Ask the most specific question first.</p>" +
                    "<h3>Where the blank lines come from</h3>" +
                    "<p>Branch text is literal. The newline after a <code>{{if}}</code> tag belongs to the branch, and the newline after <code>{{/if}}</code> belongs to whatever follows, so a block written with its tags on their own lines leaves an empty line around the kept branch:</p>" +
                    pair(
                        "Body as written",
                        "First line\n{{if ok}}\nKept line\n{{/if}}\nLast line",
                        "Lands as (ok true)",
                        "First line\n\nKept line\n\nLast line"
                    ) +
                    "<p>Nothing is trimming those newlines for you, in either branch. If you do not want the blank lines, put the tag at the end of the line before the branch text, and the closing tag at the start of the line after it does not help — instead, close the branch on the same line the kept text ends, or accept the spacing and write the surrounding body to match:</p>" +
                    pair(
                        "Body written tight",
                        "First line\n{{if ok}}Kept line\n{{/if}}Last line",
                        "Lands as (ok true)",
                        "First line\nKept line\nLast line"
                    ) +
                    "<p>Both forms are “correct”; they just produce different text. The demo quote snippet uses the tight style for its discount branch for exactly this reason.</p>" +
                    "<h3>Things the block can contain, and one trap</h3>" +
                    "<ul><li><strong>Branches can hold anything</strong> — multiple lines, lists, fills, includes, other tokens, and nested <code>{{if}}</code> blocks with their own questions. Nesting is how you get combinations such as “discount tier, and inside the top tier, a rush note if Hours is also large”.</li>" +
                    "<li><strong>Fills inside a branch are asked about even if the branch is dropped.</strong> The form is built from the whole body before any question is answered, so a fill that only exists in the branch you do not take still appears on the form. There is no way to make the form itself conditional; if a question is only relevant to one branch, either accept the extra field or put that material in a separate snippet.</li>" +
                    "<li><strong>A <code>{{set}}</code> inside a dropped branch does not run.</strong> If a later line uses that name, the expansion fails with <em>unknown variable</em>. Set shared values before the block, unconditionally.</li>" +
                    "<li><strong>Structure errors abort the expansion.</strong> A missing <code>{{/if}}</code>, a stray <code>{{else}}</code>, or an <code>{{elseif}}</code> with no condition is reported as a template error and nothing is inserted.</li></ul>",
            },
            {
                id: "includes",
                h: "Including another snippet: {{snippet:abbr}}",
                html:
                    "<p><code>{{snippet:abbr}}</code> replaces itself with the body of the snippet whose abbreviation is <code>abbr</code>, right where the token sits. The included body is then processed exactly as if you had written it there — its fills, sets, conditions, and tokens all behave as part of the outer snippet. That is the whole mechanism, and most of its consequences follow from it.</p>" +
                    pair(
                        "Body",
                        "Hi {{fill:Name}},\n\nThe draft is attached.\n\n{{snippet:sig}}",
                        "Lands as",
                        "Hi Dana,\n\nThe draft is attached.\n\nBest,\nAlex Rivera\nProduct Lead, Northwind Labs"
                    ) +
                    "<p>The signature is written once, in its own snippet, and reused at the foot of every longer email. The same pattern serves bank details on invoices, a legal paragraph across contracts, or a standard preamble.</p>" +
                    "<h3>Writing the abbreviation</h3>" +
                    "<p>Write the target's abbreviation the way it appears in your list. The leading punctuation is optional in the reference: a snippet stored as <code>;sig</code> is found by both <code>{{snippet:sig}}</code> and <code>{{snippet:;sig}}</code>, matching is case-insensitive, and the same tolerance applies in reverse. Pick one style and stay consistent — the editor's autocomplete helps either way: type <code>{{snippet:</code> in the body editor and it completes the stored abbreviations, inserting them exactly as stored.</p>" +
                    "<h3>What splicing implies</h3>" +
                    "<ul><li><strong>One shared form.</strong> The included snippet's fills join the outer form, ordered by where the include sits relative to the outer fills. A fill with the same name in both snippets is the same field, asked once.</li>" +
                    "<li><strong>One shared scope.</strong> A <code>{{set}}</code> inside the included body runs in place, and its name stays available to lines below the include. That is occasionally useful and occasionally a collision — if the included snippet sets <code>total</code> and the outer body sets it again lower down, the later value wins from that line on.</li>" +
                    "<li><strong>Nesting works, cycles do not.</strong> An included snippet may include another, and so on, but a snippet that includes itself directly or through a chain is rejected with a <em>too deep (cycle?)</em> error rather than looping forever; the limit is a small fixed depth. An include naming a snippet that does not exist is likewise an <em>unknown snippet</em> error. Both abort the whole expansion.</li>" +
                    "<li><strong>Formatted targets keep their nature.</strong> Including a formatted snippet into a plain one does not make the outer snippet formatted — formatting is a property of the snippet being expanded, decided by its own Formatted chip. Keep includes of formatted material inside formatted bodies.</li></ul>",
            },
            {
                id: "formatted",
                h: "Formatted snippets",
                html:
                    "<p>By default a body is plain text: what expands is exactly the characters you wrote. The <strong>Formatted</strong> chip beside Body (in the editor) switches the body to HTML. The template tokens still work the same way — this is still the same body, still evaluated the same way — but the resulting markup is inserted as markup into rich editors, so bold, lists, and links survive in places like Gmail or Notion instead of arriving as literal tags.</p>" +
                    pair(
                        "Formatted body",
                        "<p><strong>Status — {{date:MMM D}}</strong></p>\n<ul>\n<li>Next: {{fill:Next}}</li>\n</ul>",
                        "In a rich editor",
                        "Status — Dec 14\n• Next: whatever you typed\n(bold heading, real bullet)"
                    ) +
                    "<p>What happens depends on where the snippet lands:</p>" +
                    "<ul><li><strong>Rich-text editors</strong> receive the markup. A small safe subset of HTML is allowed through — paragraphs, line breaks, bold/italic/underline, lists, links, headings, code, blockquotes — and anything else, including scripts and event-handler attributes, is stripped before insertion. Links keep their <code>href</code> only for ordinary web addresses.</li>" +
                    "<li><strong>Textareas</strong> receive the same content with tags removed and line structure kept.</li>" +
                    "<li><strong>Single-line inputs</strong> receive it with tags removed <em>and</em> line breaks collapsed to spaces, because a one-line field cannot hold newlines. A <code>{{cursor}}</code> marker still positions the caret.</li></ul>" +
                    "<p>When the chip is on, small toolbar buttons (Bold, Bullets, Link) appear above the editor and wrap the current selection in the right tags, so you do not have to hand-write markup for the common cases. The preview under the editor shows the rendered result.</p>" +
                    "<h3>Practical limits</h3>" +
                    "<ul><li>Keep template tokens in the <em>text</em> of the markup. Putting a fill inside a tag attribute, such as a link target, is not a supported pattern — the value is substituted as raw text and then sanitized, which can mangle or drop it.</li>" +
                    "<li>Fill answers are substituted as text and then the whole result is sanitized for rich insertion, so typing markup characters into a fill does not create formatting. Keep answers as plain words.</li>" +
                    "<li>If a destination does not accept rich insertion at all, you still get the text, tags stripped. Formatted is therefore safe to try — the failure mode is plain text, not broken tags on the page.</li></ul>",
            },
            {
                id: "examples",
                h: "Three bodies worked end to end",
                html:
                    "<p>Everything above, combined. Each example shows the body, the form it produces, the answers given, and the exact result — so you can see which line of the body produced which line of the output.</p>" +
                    "<h3>Example 1 — an invoice line with a condition</h3>" +
                    pair(
                        "Body",
                        "Invoice {{date:YYYYMM}}-{{fill:Client}}\n\nHours: {{fill:Hours|8}}\nRate: {{fill:Rate|120}}\nTotal: {{= money(num(Hours) * num(Rate))}}\n\n{{if num(Hours) > 20}}Priority billing, net 7.{{else}}Standard billing, net 30.{{/if}}",
                        "Answers: Client = Acme, Hours = 30, Rate = 120 (Enter accepting the default)",
                        "Invoice 202612-Acme\n\nHours: 30\nRate: 120\nTotal: 3,600.00\n\nPriority billing, net 7."
                    ) +
                    "<p>Step by step: the form asks <code>Client</code> (no default), <code>Hours</code> (default 8, typed over with 30), and <code>Rate</code> (default 120, accepted). The total line converts both fills with <code>num()</code> before multiplying, then formats with <code>money()</code>. The condition converts <code>Hours</code> again — each <code>{{=}}</code> and <code>{{if}}</code> is independent — finds 30 greater than 20, and keeps the priority line. Change Hours to 5 and exactly two things change: the total becomes 600.00 and the standard line lands instead. Nothing else in the body moves.</p>" +
                    "<h3>Example 2 — sets computed once, then a discount fork</h3>" +
                    pair(
                        "Body",
                        "{{set hours = num(Hours)}}\n{{set rate = num(Rate)}}\n{{set subtotal = hours * rate}}\nQuote — {{fill:Client}}\n\n{{fill:Hours|10}} hours at {{= money(rate)}}/hour\n{{if subtotal > 1500}}Subtotal: {{= money(subtotal)}}\nVolume discount (10%): -{{= money(subtotal * 0.1)}}\nTotal: {{= money(subtotal * 0.9)}}{{else}}Total: {{= money(subtotal)}}{{/if}}\n\nValid for 30 days.",
                        "Answers: Client = Acme, Hours = 20, Rate = 120",
                        "\n\n\nQuote — Acme\n\n20 hours at 120.00/hour\nSubtotal: 2,400.00\nVolume discount (10%): -240.00\nTotal: 2,160.00\n\nValid for 30 days."
                    ) +
                    "<p>Three things to notice. First, <code>Rate</code> never appears as a printed fill anywhere — it is referenced only inside <code>{{set}}</code> lines — yet it still gets a form field, because the form is built from every name the expressions use. (This exact case is why totals once came out as 0.00: before that behaviour existed, Rate was silently treated as nothing.) Second, the result starts with blank lines, and that is real behaviour, not a presentation quirk: a <code>{{set}}</code> token prints nothing, but the newline you wrote after each <code>{{set}}</code> line is ordinary body text and survives. Three set lines on their own lines therefore leave three blank lines at the top. If you do not want them, write the set lines tight against the following text on the same line, or put the sets at a point where the spacing is harmless. Third, the discount branch is written tight against its tags — <code>{{if …}}Subtotal:</code> on one line, <code>{{/if}}</code> immediately after the total — so no stray blank lines appear around it. With Hours = 10 instead, subtotal is 1,200, the <code>{{else}}</code> branch lands a single Total line, and the discount lines vanish.</p>" +
                    "<h3>Example 3 — an opener with a cursor and an included signature</h3>" +
                    pair(
                        "Body",
                        "Hi {{fill:Name}},\n\n{{cursor}}\n\n{{snippet:sig}}",
                        "Answers: Name = Dana; signature snippet contains no fills",
                        "Hi Dana,\n\n| the caret waits here\n\nBest,\nAlex Rivera\nProduct Lead, Northwind Labs"
                    ) +
                    "<p>The form asks only for <code>Name</code>, because the included signature has no fills of its own. (If it did — say a phone number fill — that field would appear in this same form, after Name.) The <code>{{cursor}}</code> token produces no text; it marks the paragraph where you are about to keep typing, which is where the caret is left after insertion, even though the signature below it is already filled in.</p>",
            },
            {
                id: "troubleshooting",
                h: "When something does not expand as expected",
                html:
                    table(["Symptom", "Likely cause", "Fix"], [
                        ["Nothing happens when I finish the abbreviation with a delimiter", "The typed word does not exactly match a stored abbreviation, the field does not support expansion (password, number, read-only), or the site is in the blocklist", "Check the spelling against the list; check Settings' “Never expand on these sites”; try the suggestion list instead, which matches names too"],
                        ["A total comes out as 0.00", "A numeric fill was left blank or contains non-numeric text, so <code>num()</code> made it 0 — or the name in the expression differs in case from the fill name, creating a second, separate empty field", "Read the form labels: the field the expression uses is the one whose name matches exactly, case included. Give numeric fills defaults"],
                        ["Template error: unknown variable “x”", "x was used before its <code>{{set}}</code> line, misspelled, wrong case, or set only inside a branch that was dropped", "Move the <code>{{set}}</code> above every use, unconditionally, and match the name's case everywhere"],
                        ["Template error: unknown function", "A name that is not in the toolbox was called — including JavaScript habits such as <code>Math.round()</code>", "Use the bare helper name, e.g. <code>round(x, 2)</code>. There is no <code>Math.</code> namespace and no ternary operator"],
                        ["Template error about {{/if}} or an unclosed {{", "A conditional block was not closed, an <code>{{else}}</code> sits outside a block, or a <code>{{</code> was typed as ordinary text", "Every <code>{{if}}</code> needs its <code>{{/if}}</code>; count the tags in the block"],
                        ["There are blank lines around the branch that landed", "The newlines after the <code>{{if}}</code> and <code>{{/if}}</code> tags are literal branch text", "Write the branch tight against its tags, or write the surrounding body expecting the spacing"],
                        ["The form asks about something I cannot see in the printed text", "The name is referenced inside a <code>{{set}}</code>, <code>{{=}}</code>, or <code>{{if}}</code> expression, so it gets a field even though it never prints", "That is intended. To control its type or default, add an explicit <code>{{fill:Name|default}}</code>"],
                        ["Template error: unknown snippet, or includes nested too deep", "The include names a snippet that does not exist under that abbreviation, or snippets include each other in a circle", "Check the abbreviation in the list (leading punctuation is tolerated); break the cycle"],
                        ["The preview shows [Name] instead of a value", "The Try-it preview is a dry run: fills without defaults are shown as placeholders", "On a real page the field is asked on the form. Defaults show in the preview too"],
                        ["Caret ends up in the wrong place", "There is no <code>{{cursor}}</code>, or more than one", "Place exactly one <code>{{cursor}}</code> where you want to keep typing"],
                        ["Formatted tags appear as raw text, or formatting is lost", "The destination is a plain field, so markup is stripped to text (by design), or the snippet's Formatted chip is off", "Tick Formatted for rich editors; expect plain text everywhere else"],
                    ]) +
                    "<h3>Quick reference</h3>" +
                    table(["You write", "You get"], [
                        [code("{{fill:Name}}"), "A form field; the answer, or empty"],
                        [code("{{fill:Name|default}}"), "A form field pre-filled with a default"],
                        [code("{{fill:Name|select:A, B}}"), "A dropdown; first option preselected"],
                        [code("{{fill:Name|checkbox}}"), "<code>x</code> when ticked, empty when not"],
                        [code("{{fill:Name|date}}"), "A date picker; answers <code>YYYY-MM-DD</code>"],
                        [code("{{date:MMM D, YYYY}}"), "Today, shaped by the pattern"],
                        [code("{{time:HH:mm}}"), "The current time, shaped likewise"],
                        [code("{{clipboard}}"), "Clipboard contents at expansion time"],
                        [code("{{cursor}}"), "Caret placement after insertion"],
                        [code("{{uuid}}"), "A fresh random id"],
                        [code("{{random:a,b,c}}"), "One option, chosen at random"],
                        [code("{{snippet:abbr}}"), "Another snippet's body, spliced in place"],
                        [code("{{set x = expr}}"), "Stores a value under a name; prints nothing"],
                        [code("{{= expr}}"), "Prints the value of an expression"],
                        [code("{{if c}}…{{elseif c2}}…{{else}}…{{/if}}"), "The first true branch, or the else branch"],
                    ]) +
                    '<p class="tip">In the body editor: type <code>{{</code> for tokens, <code>{{= </code> followed by a name for the expression helpers, and <code>{{snippet:</code> to complete a stored abbreviation. <kbd>Tab</kbd> completes and closes the token.</p>',
            },
        ];
    }

    function renderDocs() {
        if (docsBuilt) return;
        docsBuilt = true;

        const sections = docsHTML();
        const toc =
            '<nav class="docs-toc"><div class="docs-toc-title">Contents</div><ol>' +
            sections.map((s) => '<li><a href="#docs-' + s.id + '">' + esc(s.h) + "</a></li>").join("") +
            "</ol></nav>";

        function esc(s) {
            return EX.trigger.escapeHTML(s);
        }

        $("#docs-scroll").innerHTML =
            '<div class="docs-inner">' +
            '<p class="docs-lead">Everything a snippet body can do, on one page: how expansion works, what each token means, how expressions and conditions actually evaluate, and where people usually get stuck. Examples show the body and the result side by side — read top to bottom the first time, then use the contents to jump back to the part you need.</p>' +
            toc +
            sections.map((s) => '<section id="docs-' + s.id + '"><h2>' + esc(s.h) + "</h2>" + s.html + "</section>").join("") +
            "</div>";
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
