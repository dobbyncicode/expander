(function (root) {
    "use strict";

    const EX = (root.EX = root.EX || {});

    const CURSOR = "\u0000";

    function tplError(msg, at) {
        const err = new Error(msg);
        err.name = "TemplateError";
        err.at = at;
        throw err;
    }

    function splitTag(src) {
        const parts = [];
        let i = 0;

        while (i < src.length) {
            const open = src.indexOf("{{", i);
            if (open < 0) {
                if (i < src.length) parts.push({ text: src.slice(i) });
                break;
            }
            if (open > i) parts.push({ text: src.slice(i, open) });
            const close = src.indexOf("}}", open + 2);
            if (close < 0) tplError("unclosed {{ ... }} tag", open);
            parts.push({ tag: src.slice(open + 2, close).trim(), at: open });
            i = close + 2;
        }

        return parts;
    }

    function buildTree(parts) {
        const rootNodes = [];
        const stack = [{ nodes: rootNodes }];

        const current = () => stack[stack.length - 1];

        function closeIf() {
            if (stack.length === 1) tplError("{{" + tag + "}} without an open {{if}}", at);
            stack.pop();
        }

        let tag = "";
        let at = 0;

        for (const part of parts) {
            if (part.text != null) {
                if (part.text) current().nodes.push({ type: "text", value: part.text });
                continue;
            }

            tag = part.tag;
            at = part.at;

            if (tag === "else") {
                if (stack.length === 1) tplError("{{else}} without an open {{if}}", at);
                const frame = current();
                if (!frame.ifNode) tplError("{{else}} outside of an {{if}} block", at);
                frame.ifNode.elseNodes = [];
                frame.nodes = frame.ifNode.elseNodes;
                continue;
            }

            if (tag.startsWith("elseif ")) {
                if (stack.length === 1) tplError("{{elseif}} without an open {{if}}", at);
                const frame = current();
                if (!frame.ifNode) tplError("{{elseif}} outside of an {{if}} block", at);
                const branch = { cond: tag.slice(7).trim(), nodes: [] };
                frame.ifNode.branches.push(branch);
                frame.nodes = branch.nodes;
                continue;
            }

            if (tag === "/if" || tag === "endif") {
                closeIf();
                continue;
            }

            if (tag.startsWith("if ")) {
                const ifNode = {
                    type: "if",
                    branches: [{ cond: tag.slice(3).trim(), nodes: [] }],
                    elseNodes: null,
                    at: at,
                };
                current().nodes.push(ifNode);
                stack.push({ ifNode: ifNode, nodes: ifNode.branches[0].nodes });
                continue;
            }

            if (tag.startsWith("set ")) {
                const match = /^set\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]+)$/.exec(tag);
                if (!match) tplError("{{set}} needs a name: {{set name = expression}}", at);
                current().nodes.push({ type: "set", name: match[1], expr: match[2], at: at });
                continue;
            }

            if (!tag) tplError("empty tag", at);

            current().nodes.push({ type: "out", tag: tag, at: at });
        }

        if (stack.length !== 1) tplError("missing {{/if}}", at);
        return rootNodes;
    }

    function inlineIncludes(src, resolve, depth) {
        if (!src.includes("{{snippet:")) return src;
        if (depth > 6) tplError("snippet includes nested too deep (cycle?)", 0);

        return src.replace(/\{\{\s*snippet:([^{}]+?)\s*\}\}/g, (whole, abbr) => {
            const body = resolve ? resolve(abbr.trim()) : null;
            if (body == null) tplError('unknown snippet "' + abbr.trim() + '"', 0);
            return inlineIncludes(String(body), resolve, depth + 1);
        });
    }

    function compile(src, resolve) {
        return buildTree(splitTag(inlineIncludes(String(src), resolve, 0)));
    }

    function parseFillTag(tag) {
        const t = String(tag).trim();
        if (!t.startsWith("fill:")) return null;

        const spec = t.slice(5);
        const bar = spec.indexOf("|");
        const name = (bar < 0 ? spec : spec.slice(0, bar)).trim();
        if (!name) return null;

        let rest = bar < 0 ? "" : spec.slice(bar + 1).trim();

        /* --- [ i ] - trailing |hidden asks + stores but prints nothing at this spot (pipe the value downstream) - */
        let hidden = false;
        if (rest.toLowerCase() === "hidden") {
            hidden = true;
            rest = "";
        } else {
            const segs = rest.split("|");
            if (segs.length > 1 && segs[segs.length - 1].trim().toLowerCase() === "hidden") {
                hidden = true;
                rest = segs.slice(0, -1).join("|");
            }
        }

        const colon = rest.indexOf(":");
        const kind = (colon < 0 ? rest : rest.slice(0, colon)).trim().toLowerCase();
        const arg = colon < 0 ? "" : rest.slice(colon + 1);

        if (kind === "select") {
            const options = arg.split(",").map((o) => o.trim()).filter(Boolean);
            return { name: name, type: "select", options: options, def: options[0] || "", hidden: hidden };
        }
        if (kind === "checkbox") {
            return { name: name, type: "checkbox", options: [], def: "", hidden: hidden };
        }
        if (kind === "date") {
            return { name: name, type: "date", options: [], def: "", hidden: hidden };
        }
        if (kind === "text" || kind === "") {
            const def = kind === "text" ? arg : rest;
            return { name: name, type: "text", options: [], def: def, hidden: hidden };
        }
        return { name: name, type: "text", options: [], def: rest, hidden: hidden };
    }

    function walk(nodes, fn) {
        for (const node of nodes) {
            fn(node);
            if (node.type === "if") {
                for (const branch of node.branches) walk(branch.nodes, fn);
                if (node.elseNodes) walk(node.elseNodes, fn);
            }
        }
    }

    function fillDefs(ast, known) {
        const defs = [];
        const setVars = new Set();
        const exprs = [];

        walk(ast, (node) => {
            if (node.type === "set") {
                setVars.add(node.name);
                exprs.push(node.expr);
                return;
            }
            if (node.type !== "out") return;
            const def = parseFillTag(node.tag);
            if (def && !defs.some((d) => d.name === def.name)) defs.push(def);
            if (node.tag.trim().startsWith("=")) exprs.push(node.tag.trim().slice(1));
        });
        walk(ast, (node) => {
            if (node.type === "if") for (const branch of node.branches) exprs.push(branch.cond);
        });

        /* --- [ i ] - fills referenced only inside expressions ({{set rate = num(Rate)}}) still need a form field - */
        const reserved = new Set(["true", "false", "null", "undefined"].concat(EX.expr.funcNames));
        const knownNames =
            known instanceof Set ? known : Array.isArray(known) ? new Set(known) : known && typeof known === "object" ? new Set(Object.keys(known)) : new Set();
        for (const src of exprs) {
            const clean = String(src).replace(/"(?:[^"\\]|\\.)*"/g, " ").replace(/'(?:[^'\\]|\\.)*'/g, " ");
            for (const ident of clean.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []) {
                if (setVars.has(ident) || reserved.has(ident) || knownNames.has(ident)) continue;
                if (!defs.some((d) => d.name === ident)) defs.push({ name: ident, type: "text", options: [], def: "", hidden: false });
            }
        }
        return defs;
    }

    function resolveTag(tag, ctx, at) {
        const t = tag.trim();
        if (!t) tplError("empty tag", at);

        if (t[0] === "=") {
            return EX.expr.formatValue(EX.expr.evaluate(t.slice(1), ctx.vars, ctx.env));
        }

        const colon = t.indexOf(":");
        const head = (colon < 0 ? t : t.slice(0, colon)).trim();
        const rest = colon < 0 ? "" : t.slice(colon + 1);

        switch (head) {
            case "date":
                return EX.expr.fmtDate(EX.expr.zonedNow(ctx.env), EX.expr.resolveFmt(rest.trim(), ctx.env, "iso"));
            case "time":
                return EX.expr.fmtDate(EX.expr.zonedNow(ctx.env), EX.expr.resolveFmt(rest.trim(), ctx.env, "time"));
            case "clipboard":
                if (ctx.clipboard != null) return String(ctx.clipboard);
                return ctx.dryRun ? "[clipboard]" : "";
            case "cursor":
                return ctx.cursorMark || CURSOR;
            case "uuid":
                return makeUuid();
            case "random": {
                const options = rest.split(",").map((o) => o.trim()).filter(Boolean);
                if (!options.length) tplError("{{random}} needs options: {{random:a,b,c}}", at);
                return options[Math.floor(Math.random() * options.length)];
            }
            case "fill": {
                const def = parseFillTag(t);
                if (!def) tplError("{{fill}} needs a name: {{fill:Name}}", at);
                if (def.hidden) return "";
                if (Object.prototype.hasOwnProperty.call(ctx.fills, def.name)) {
                    return String(ctx.fills[def.name]);
                }
                if (!ctx.dryRun) return "";
                if (def.type === "select") return def.options[0] || "";
                if (def.type === "checkbox") return "x";
                if (def.type === "date") return EX.expr.fmtDate(EX.expr.zonedNow(ctx.env), "YYYY-MM-DD");
                return def.def !== "" ? def.def : "[" + def.name + "]";
            }
            case "snippet":
                tplError("{{snippet:...}} must be resolved before parsing", at);
        }

        tplError("unknown tag {{" + t + "}}", at);
    }

    function makeUuid() {
        const c = root.crypto;
        if (c && typeof c.randomUUID === "function") return c.randomUUID();
        const hex = () => Math.floor(Math.random() * 16).toString(16);
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => (ch === "x" ? hex() : (Math.floor(Math.random() * 4) + 8).toString(16)));
    }

    function renderNodes(nodes, ctx) {
        let out = "";

        for (const node of nodes) {
            if (node.type === "text") {
                out += node.value;
                continue;
            }

            if (node.type === "out") {
                out += resolveTag(node.tag, ctx, node.at);
                continue;
            }

            if (node.type === "set") {
                ctx.vars[node.name] = EX.expr.evaluate(node.expr, ctx.vars, ctx.env);
                continue;
            }

            if (node.type === "if") {
                let matched = false;
                for (const branch of node.branches) {
                    if (!EX.expr.truthy(EX.expr.evaluate(branch.cond, ctx.vars, ctx.env))) continue;
                    out += renderNodes(branch.nodes, ctx);
                    matched = true;
                    break;
                }
                if (!matched && node.elseNodes) out += renderNodes(node.elseNodes, ctx);
            }
        }

        return out;
    }

    /* --- [ i ] - settings -> template env: user globals plus the date settings as reserved vars - */
    function envFromSettings(settings) {
        const s = settings || {};
        const fmts = s.dateFormats || {};
        const formats = {
            short: String(fmts.short || "").trim() || "MM/DD/YY",
            long: String(fmts.long || "").trim() || "MMMM D, YYYY",
            time: String(fmts.time || "").trim() || "HH:mm",
        };
        let systemTz = "";
        try {
            systemTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        } catch (err) {
            systemTz = "";
        }
        const tz = String(s.timezone || "").trim();
        const globals = Object.assign({}, s.globals || {}, {
            timezone: tz || systemTz,
            dateShort: formats.short,
            dateLong: formats.long,
            timeFormat: formats.time,
        });
        return { globals: globals, tz: tz, formats: formats };
    }

    function render(src, opts) {
        const options = opts || {};
        const fills = options.fills || {};

        try {
            const ast = compile(src, options.resolve);
            const ctx = {
                /* globals sit under fills: a fill answer or {{set}} with the same name wins */
                vars: Object.assign({}, options.globals || {}, fills),
                fills: fills,
                env: { tz: options.tz || "", formats: options.formats || {}, now: options.now },
                clipboard: options.clipboard,
                dryRun: !!options.dryRun,
                cursorMark: options.cursorMark,
            };
            return { ok: true, text: renderNodes(ast, ctx) };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    }

    const HELPERS = [
        { tag: "fill", label: "{{fill:Name}}", detail: "ask for a value when expanding", text: "{{fill:Name}}", back: 0, keys: "fill ask value field input" },
        { tag: "fill", label: "{{fill:Name|default}}", detail: "text field with a default", text: "{{fill:Name|default}}", back: 0, keys: "fill default preset" },
        { tag: "fill", label: "{{fill:Name|select:A, B}}", detail: "dropdown menu, first option is default", text: "{{fill:Name|select:A, B}}", back: 0, keys: "fill select menu options dropdown" },
        { tag: "fill", label: "{{fill:Name|select:A,B|hidden}}", detail: "ask and store, print nothing at this spot", text: "{{fill:Name|select:A,B|hidden}}", back: 0, keys: "fill hidden store pipe process private" },
        { tag: "fill", label: "{{fill:Name|checkbox}}", detail: "x when ticked, empty when not", text: "{{fill:Name|checkbox}}", back: 0, keys: "fill checkbox tick bool" },
        { tag: "fill", label: "{{fill:Name|date}}", detail: "date picker, ISO value", text: "{{fill:Name|date}}", back: 0, keys: "fill date picker" },
        { tag: "date", label: "{{date:MMMM D, YYYY}}", detail: "formatted date", text: "{{date:MMMM D, YYYY}}", back: 0, keys: "date today" },
        { tag: "time", label: "{{time:HH:mm}}", detail: "clock time", text: "{{time:HH:mm}}", back: 0, keys: "time clock now" },
        { tag: "clip", label: "{{clipboard}}", detail: "clipboard contents at expansion time", text: "{{clipboard}}", back: 0, keys: "clipboard paste" },
        { tag: "cursor", label: "{{cursor}}", detail: "caret lands here after insert", text: "{{cursor}}", back: 0, keys: "cursor caret position" },
        { tag: "uuid", label: "{{uuid}}", detail: "fresh random id", text: "{{uuid}}", back: 0, keys: "uuid id guid" },
        { tag: "random", label: "{{random:a,b,c}}", detail: "one of the options", text: "{{random:a,b,c}}", back: 0, keys: "random pick choose" },
        { tag: "include", label: "{{snippet:abbr}}", detail: "run another snippet inline \u2014 its abbreviation goes inside, punctuation optional", text: "{{snippet:}}", back: 2, keys: "snippet include inline nest" },
        { tag: "set", label: "{{set total = 2 + 3}}", detail: "store a variable for later tokens", text: "{{set total = 2 + 3}}", back: 0, keys: "set variable store" },
        { tag: "print", label: "{{= 2 + 3}}", detail: "print an expression", text: "{{= }}", back: 3, keys: "print expression equals" },
        { tag: "if", label: "{{if x > 5}}…{{else}}…{{/if}}", detail: "conditional block, {{elseif}} also works", text: "{{if }}{{else}}{{/if}}", back: 17, keys: "if else conditional branch elseif" },
    ];

    const FN_HELPERS = [
        { tag: "money", label: "money(n)", detail: "2 decimals, thousands split", text: "money()", back: 1, keys: "money format currency" },
        { tag: "num", label: "num(x)", detail: "string to number", text: "num()", back: 1, keys: "num number parse" },
        { tag: "str", label: "str(x)", detail: "number to string", text: "str()", back: 1, keys: "str string" },
        { tag: "upper", label: "upper(s)", detail: "shout it", text: "upper()", back: 1, keys: "upper uppercase" },
        { tag: "lower", label: "lower(s)", detail: "quiet it", text: "lower()", back: 1, keys: "lower lowercase" },
        { tag: "cap", label: "cap(s)", detail: "capitalize first letter", text: "cap()", back: 1, keys: "cap capitalize" },
        { tag: "trim", label: "trim(s)", detail: "strip surrounding spaces", text: "trim()", back: 1, keys: "trim whitespace" },
        { tag: "len", label: "len(s)", detail: "length", text: "len()", back: 1, keys: "len length count" },
        { tag: "round", label: "round(n, d)", detail: "round to d decimals", text: "round(, )", back: 3, keys: "round decimals" },
        { tag: "floor", label: "floor(n)", detail: "round down to a whole number", text: "floor()", back: 1, keys: "floor down whole" },
        { tag: "ceil", label: "ceil(n)", detail: "round up to a whole number", text: "ceil()", back: 1, keys: "ceil up whole" },
        { tag: "abs", label: "abs(n)", detail: "absolute value, drops the sign", text: "abs()", back: 1, keys: "abs absolute sign" },
        { tag: "min", label: "min(a, b, ...)", detail: "smallest value", text: "min()", back: 1, keys: "min smallest" },
        { tag: "max", label: "max(a, b, ...)", detail: "largest value", text: "max()", back: 1, keys: "max largest" },
        { tag: "today", label: "today(fmt)", detail: "formatted date inside expressions", text: "today()", back: 1, keys: "today date now" },
        { tag: "addDays", label: "addDays(n, fmt)", detail: "date n days from now", text: "addDays()", back: 1, keys: "adddays date offset due" },
        { tag: "contains", label: "contains(a, b)", detail: "true when a includes b", text: "contains()", back: 1, keys: "contains includes" },
        { tag: "startsWith", label: "startsWith(a, b)", detail: "true when a begins with b", text: "startsWith()", back: 1, keys: "startswith begins" },
        { tag: "endsWith", label: "endsWith(a, b)", detail: "true when a ends with b", text: "endsWith()", back: 1, keys: "endswith ends" },
        { tag: "replace", label: "replace(s, a, b)", detail: "swap a for b in s", text: "replace()", back: 1, keys: "replace swap substitute" },
        { tag: "repeat", label: "repeat(s, n)", detail: "s, n times", text: "repeat()", back: 1, keys: "repeat duplicate" },
        { tag: "pad2", label: "pad2(n)", detail: "zero-pad to two digits", text: "pad2()", back: 1, keys: "pad2 pad zero" },
    ];

    function matchHelpers(query, list) {
        const q = String(query || "").trim().toLowerCase();
        const all = list || [];
        if (!q) return all.slice();
        const scored = [];
        for (const helper of all) {
            const hay = (helper.label + " " + helper.tag + " " + (helper.keys || "")).toLowerCase();
            const words = hay.split(/[^a-z0-9]+/).filter(Boolean);
            let rank = -1;
            if (words.some((word) => word.startsWith(q))) rank = 0;
            else if (hay.includes(q)) rank = 1;
            if (rank < 0) continue;
            scored.push({ helper: helper, rank: rank });
        }
        scored.sort((a, b) => a.rank - b.rank);
        return scored.map((hit) => hit.helper);
    }

    EX.template = {
        cursorMark: CURSOR,
        render: render,
        fillDefs(src, resolve, known) {
            return fillDefs(compile(src, resolve), known);
        },
        envFromSettings: envFromSettings,
        parseFillTag: parseFillTag,
        HELPERS: HELPERS,
        FN_HELPERS: FN_HELPERS,
        matchHelpers: matchHelpers,
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
