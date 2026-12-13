(function (root) {
    "use strict";

    const EX = (root.EX = root.EX || {});
    const KEY = "expand.db.v1";

    const backend = root.chrome && root.chrome.storage && root.chrome.storage.local ? root.chrome.storage.local : null;

    let db = null;
    let lastRaw = "";
    let saveTimer = null;
    const listeners = new Set();

    function uid(prefix) {
        return (prefix || "id") + "_" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
    }

    const DEFAULT_DATE_FORMATS = { short: "MM/DD/YY", long: "MMMM D, YYYY", time: "HH:mm" };

    function normalizeSettings(input) {
        const s = Object.assign({ theme: "system", excludedHosts: "", timezone: "", globals: {} }, input || {});
        const fmts = (input && input.dateFormats) || {};
        s.dateFormats = {
            short: String(fmts.short || "").trim() || DEFAULT_DATE_FORMATS.short,
            long: String(fmts.long || "").trim() || DEFAULT_DATE_FORMATS.long,
            time: String(fmts.time || "").trim() || DEFAULT_DATE_FORMATS.time,
        };
        s.timezone = String(s.timezone || "").trim();
        const globals = {};
        if (s.globals && typeof s.globals === "object" && !Array.isArray(s.globals)) {
            for (const key of Object.keys(s.globals)) {
                if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
                if (key === "true" || key === "false" || key === "null" || key === "undefined") continue;
                globals[key] = String(s.globals[key]);
            }
        }
        s.globals = globals;
        return s;
    }

    function seed() {
        const work = "f_work";
        const personal = "f_personal";
        const now = Date.now();

        const snippets = [
            {
                id: "s_seed_sig",
                name: "Email signature",
                abbr: ";sig",
                folderId: personal,
                favorite: true,
                caseSensitive: false,
                desc: "Plain signature block. No tokens, expands exactly as written.",
                body: ["Best,", "", "Alex Rivera", "Product Lead, Northwind Labs", "alex@northwind.co"].join("\n"),
            },
            {
                id: "s_seed_date",
                name: "Today's date",
                abbr: ";date",
                folderId: personal,
                favorite: false,
                caseSensitive: false,
                desc: "Date token with a custom format. Change the format inside the braces.",
                body: "{{date:MMMM D, YYYY}}",
            },
            {
                id: "s_seed_meet",
                name: "Meeting recap",
                abbr: ";meet",
                folderId: work,
                favorite: true,
                caseSensitive: false,
                desc: "Fill-in fields, a select menu, and a date computed seven days ahead.",
                body: [
                    "Recap — {{fill:Client}} ({{date:MMM D}})",
                    "",
                    "Decision: {{fill:Decision}}",
                    "Owners: {{fill:Owners|select:Dana, Sam, Priya}}",
                    'Next step: {{fill:Next step}} by {{= addDays(7, "MMM D")}}.',
                ].join("\n"),
            },
            {
                id: "s_seed_inv",
                name: "Invoice line",
                abbr: ";inv",
                folderId: work,
                favorite: false,
                caseSensitive: false,
                desc: "Arithmetic with money(), then an if/else that picks the billing terms from the hours typed in.",
                body: [
                    "Invoice {{date:YYYYMM}}-{{fill:Client}}",
                    "",
                    "Hours: {{fill:Hours|8}}",
                    "Rate: {{fill:Rate|120}}",
                    "Total: {{= money(num(Hours) * num(Rate))}}",
                    "",
                    "{{if num(Hours) > 20}}Priority billing, net 7.{{else}}Standard billing, net 30.{{/if}}",
                ].join("\n"),
            },
            {
                id: "s_seed_quote",
                name: "Project quote",
                abbr: ";quote",
                folderId: work,
                favorite: false,
                caseSensitive: false,
                desc: "{{set}} variables, reused across tokens, with a volume discount branch.",
                body: [
                    "{{set hours = num(Hours)}}",
                    "{{set rate = num(Rate)}}",
                    "{{set subtotal = hours * rate}}",
                    "Quote — {{fill:Client}}",
                    "",
                    "{{fill:Hours|10}} hours at {{= money(rate)}}/hour",
                    "{{if subtotal > 1500}}Subtotal: {{= money(subtotal)}}",
                    "Volume discount (10%): -{{= money(subtotal * 0.1)}}",
                    "Total: {{= money(subtotal * 0.9)}}{{else}}Total: {{= money(subtotal)}}{{/if}}",
                    "",
                    "Valid for 30 days.",
                ].join("\n"),
            },
            {
                id: "s_seed_standup",
                name: "Standup update",
                abbr: ";standup",
                folderId: work,
                favorite: false,
                caseSensitive: false,
                desc: "Plain prompts with defaults you can accept by pressing Enter.",
                body: [
                    "Standup — {{date:ddd, MMM D}}",
                    "",
                    "Done: {{fill:Yesterday}}",
                    "Today: {{fill:Today|Ship the snippet engine}}",
                    "Blockers: {{fill:Blockers|None}}",
                ].join("\n"),
            },
            {
                id: "s_seed_addr",
                name: "Office address",
                abbr: ";addr",
                folderId: personal,
                favorite: false,
                caseSensitive: false,
                desc: "Static text, expands the moment the delimiter is typed.",
                body: ["Northwind Labs", "221B Harbor Street, Suite 4", "Portland, OR 97204"].join("\n"),
            },
            {
                id: "s_seed_todo",
                name: "Follow-up checklist",
                abbr: ";todo",
                folderId: work,
                favorite: false,
                caseSensitive: false,
                desc: "Checkbox fields resolve to an x when ticked, and the caret lands after the list.",
                body: [
                    "Follow-up — {{fill:Client}}",
                    "",
                    "[{{fill:Proposal sent|checkbox}}] Proposal sent",
                    "[{{fill:Call booked|checkbox}}] Call booked",
                    "[{{fill:Contract signed|checkbox}}] Contract signed",
                    "",
                    "{{cursor}}",
                ].join("\n"),
            },
            {
                id: "s_seed_mail",
                name: "Reply opener",
                abbr: ";mail",
                folderId: personal,
                favorite: false,
                caseSensitive: false,
                desc: "The cursor token puts the caret where you actually start typing.",
                body: ["Hi {{fill:Name}},", "", "{{cursor}}", "", "Best,", "Alex"].join("\n"),
            },
            {
                id: "s_seed_status",
                name: "Project status",
                abbr: ";status",
                folderId: work,
                favorite: false,
                caseSensitive: false,
                html: true,
                desc: "Formatted snippet: the body is HTML, so bold text and bullets survive in rich editors.",
                body: [
                    "<p><strong>Status — {{date:MMM D}}</strong></p>",
                    "<p>{{fill:Summary|Shipped the snippet engine}}</p>",
                    "<ul>",
                    "<li>Next: {{fill:Next|Review the docs}}</li>",
                    "<li>Blocker: {{fill:Blocker|None}}</li>",
                    "</ul>",
                    "<p>{{cursor}}</p>",
                ].join("\n"),
            },
        ];

        return {
            v: 1,
            snippets: snippets.map((s) => Object.assign({ createdAt: now, updatedAt: now }, s)),
            folders: [
                { id: work, name: "Work", createdAt: now },
                { id: personal, name: "Personal", createdAt: now },
            ],
            settings: normalizeSettings({ theme: "system", excludedHosts: "" }),
        };
    }

    function emit(type, detail) {
        for (const fn of listeners) fn({ type: type, detail: detail });
    }

    async function persistNow() {
        if (!db) return;
        const raw = JSON.stringify(db);
        lastRaw = raw;
        if (backend) {
            await backend.set({ [KEY]: raw });
        } else {
            root.localStorage.setItem(KEY, raw);
        }
        emit("saved");
    }

    function save() {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            saveTimer = null;
            persistNow().catch((err) => console.error("save failed", err));
        }, 150);
    }

    function flush() {
        if (!saveTimer) return;
        clearTimeout(saveTimer);
        saveTimer = null;
        persistNow().catch((err) => console.error("save failed", err));
    }

    if (root.addEventListener) {
        root.addEventListener("pagehide", flush);
        root.addEventListener("beforeunload", flush);
        root.addEventListener("visibilitychange", () => {
            if (root.document && root.document.visibilityState === "hidden") flush();
        });
    }

    function readRaw() {
        if (backend) {
            return backend.get(KEY).then((result) => (result ? result[KEY] : null));
        }
        return Promise.resolve(root.localStorage.getItem(KEY));
    }

    async function init() {
        if (db) return db;

        let raw = null;
        try {
            raw = await readRaw();
        } catch (err) {
            console.error("read failed", err);
        }

        if (raw) {
            try {
                const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
                if (parsed && Array.isArray(parsed.snippets)) db = parsed;
            } catch (err) {
                console.error("ignoring unreadable library", err);
            }
        }

        if (!db) {
            db = seed();
            await persistNow();
        }

        db.folders = Array.isArray(db.folders) ? db.folders : [];
        db.settings = normalizeSettings(db.settings);
        lastRaw = JSON.stringify(db);

        if (backend && root.chrome.storage.onChanged) {
            root.chrome.storage.onChanged.addListener((changes, area) => {
                if (area !== "local" || !changes[KEY]) return;
                const next = changes[KEY].newValue;
                if (!next || next === lastRaw) return;
                try {
                    db = typeof next === "string" ? JSON.parse(next) : next;
                    lastRaw = next;
                    emit("external");
                } catch (err) {
                    console.error("bad library from storage", err);
                }
            });
        } else if (root.addEventListener) {
            root.addEventListener("storage", (event) => {
                if (event.key !== KEY || !event.newValue || event.newValue === lastRaw) return;
                try {
                    db = JSON.parse(event.newValue);
                    lastRaw = event.newValue;
                    emit("external");
                } catch (err) {
                    console.error("bad library from storage", err);
                }
            });
        }

        return db;
    }

    function listSnippets() {
        return db ? db.snippets.slice() : [];
    }

    function getSnippet(id) {
        return (db && db.snippets.find((s) => s.id === id)) || null;
    }

    function byAbbr(abbr) {
        if (!db) return null;
        const exact = db.snippets.find((s) => s.abbr === abbr);
        if (exact) return exact;
        return EX.trigger.matchAbbr(db.snippets, abbr);
    }

    function createSnippet(partial) {
        const now = Date.now();
        const snippet = Object.assign(
            {
                id: uid("s"),
                name: "Untitled snippet",
                abbr: "",
                body: "",
                folderId: null,
                favorite: false,
                caseSensitive: false,
                html: false,
                desc: "",
            },
            partial || {},
            { createdAt: now, updatedAt: now }
        );
        db.snippets.unshift(snippet);
        save();
        emit("snippets");
        return snippet;
    }

    function updateSnippet(id, patch) {
        const snippet = getSnippet(id);
        if (!snippet) return null;
        Object.assign(snippet, patch, { updatedAt: Date.now() });
        save();
        emit("snippets", { id: id });
        return snippet;
    }

    function deleteSnippet(id) {
        const before = db.snippets.length;
        db.snippets = db.snippets.filter((s) => s.id !== id);
        if (db.snippets.length === before) return false;
        save();
        emit("snippets");
        return true;
    }

    function duplicateSnippet(id) {
        const source = getSnippet(id);
        if (!source) return null;
        return createSnippet({
            name: source.name + " copy",
            abbr: nextAbbr(source.abbr),
            body: source.body,
            folderId: source.folderId,
            caseSensitive: source.caseSensitive,
            html: !!source.html,
            desc: source.desc,
        });
    }

    function nextAbbr(base) {
        const root = String(base || "abbr");
        const taken = (candidate) => db.snippets.some((s) => s.abbr.toLowerCase() === candidate.toLowerCase());
        let n = 2;
        while (taken(root + n)) n++;
        return root + n;
    }

    function createFolder(name) {
        const folder = { id: uid("f"), name: String(name || "").trim(), createdAt: Date.now() };
        if (!folder.name) return null;
        db.folders.push(folder);
        save();
        emit("folders");
        return folder;
    }

    function renameFolder(id, name) {
        const clean = String(name || "").trim();
        if (!clean) return false;
        const folder = db.folders.find((f) => f.id === id);
        if (!folder) return false;
        folder.name = clean;
        save();
        emit("folders");
        return true;
    }

    function deleteFolder(id) {
        db.folders = db.folders.filter((f) => f.id !== id);
        for (const snippet of db.snippets) {
            if (snippet.folderId === id) snippet.folderId = null;
        }
        save();
        emit("folders");
        return true;
    }

    function setSetting(key, value) {
        db.settings[key] = value;
        save();
        emit("settings");
    }

    function exportJSON() {
        return JSON.stringify(db, null, 2);
    }

    function importJSON(text) {
        const parsed = JSON.parse(text);
        if (!parsed || !Array.isArray(parsed.snippets)) throw new Error("That file has no snippets array");
        parsed.folders = Array.isArray(parsed.folders) ? parsed.folders : [];
        parsed.settings = normalizeSettings(parsed.settings);
        db = parsed;
        persistNow().catch((err) => console.error(err));
        emit("snippets");
        emit("folders");
        emit("settings");
        return db.snippets.length;
    }

    function onChange(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
    }

    EX.store = {
        init: init,
        get db() {
            return db;
        },
        snippets: listSnippets,
        folders() {
            return db ? db.folders.slice() : [];
        },
        settings() {
            return db ? db.settings : {};
        },
        getSnippet: getSnippet,
        byAbbr: byAbbr,
        createSnippet: createSnippet,
        updateSnippet: updateSnippet,
        deleteSnippet: deleteSnippet,
        duplicateSnippet: duplicateSnippet,
        createFolder: createFolder,
        renameFolder: renameFolder,
        deleteFolder: deleteFolder,
        setSetting: setSetting,
        exportJSON: exportJSON,
        importJSON: importJSON,
        onChange: onChange,
        _flush: persistNow,
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
