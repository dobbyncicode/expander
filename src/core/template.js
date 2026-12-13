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

        const rest = bar < 0 ? "" : spec.slice(bar + 1).trim();
        const colon = rest.indexOf(":");
        const kind = (colon < 0 ? rest : rest.slice(0, colon)).trim().toLowerCase();
        const arg = colon < 0 ? "" : rest.slice(colon + 1);

        if (kind === "select") {
            const options = arg.split(",").map((o) => o.trim()).filter(Boolean);
            return { name: name, type: "select", options: options, def: options[0] || "" };
        }
        if (kind === "checkbox") {
            return { name: name, type: "checkbox", options: [], def: "" };
        }
        if (kind === "date") {
            return { name: name, type: "date", options: [], def: "" };
        }
        if (kind === "text" || kind === "") {
            const def = kind === "text" ? arg : rest;
            return { name: name, type: "text", options: [], def: def };
        }
        return { name: name, type: "text", options: [], def: rest };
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

    function fillDefs(ast) {
        const defs = [];
        walk(ast, (node) => {
            if (node.type !== "out") return;
            const def = parseFillTag(node.tag);
            if (def && !defs.some((d) => d.name === def.name)) defs.push(def);
        });
        return defs;
    }

    function resolveTag(tag, ctx, at) {
        const t = tag.trim();
        if (!t) tplError("empty tag", at);

        if (t[0] === "=") {
            return EX.expr.formatValue(EX.expr.evaluate(t.slice(1), ctx.vars));
        }

        const colon = t.indexOf(":");
        const head = (colon < 0 ? t : t.slice(0, colon)).trim();
        const rest = colon < 0 ? "" : t.slice(colon + 1);

        switch (head) {
            case "date":
                return EX.expr.fmtDate(new Date(), rest.trim() || "YYYY-MM-DD");
            case "time":
                return EX.expr.fmtDate(new Date(), rest.trim() || "HH:mm");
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
                if (Object.prototype.hasOwnProperty.call(ctx.fills, def.name)) {
                    return String(ctx.fills[def.name]);
                }
                if (!ctx.dryRun) return "";
                if (def.type === "select") return def.options[0] || "";
                if (def.type === "checkbox") return "x";
                if (def.type === "date") return EX.expr.fmtDate(new Date(), "YYYY-MM-DD");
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
                ctx.vars[node.name] = EX.expr.evaluate(node.expr, ctx.vars);
                continue;
            }

            if (node.type === "if") {
                let matched = false;
                for (const branch of node.branches) {
                    if (!EX.expr.truthy(EX.expr.evaluate(branch.cond, ctx.vars))) continue;
                    out += renderNodes(branch.nodes, ctx);
                    matched = true;
                    break;
                }
                if (!matched && node.elseNodes) out += renderNodes(node.elseNodes, ctx);
            }
        }

        return out;
    }

    function render(src, opts) {
        const options = opts || {};
        const fills = options.fills || {};

        try {
            const ast = compile(src, options.resolve);
            const ctx = {
                vars: Object.assign({}, fills),
                fills: fills,
                clipboard: options.clipboard,
                dryRun: !!options.dryRun,
                cursorMark: options.cursorMark,
            };
            return { ok: true, text: renderNodes(ast, ctx) };
        } catch (err) {
            return { ok: false, error: err.message || String(err) };
        }
    }

    EX.template = {
        cursorMark: CURSOR,
        render: render,
        fillDefs(src, resolve) {
            return fillDefs(compile(src, resolve));
        },
        parseFillTag: parseFillTag,
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
