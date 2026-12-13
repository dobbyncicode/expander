(function (root) {
    "use strict";

    const EX = (root.EX = root.EX || {});

    const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

    function pad(n, width) {
        return String(n).padStart(width || 2, "0");
    }

    function fmtDate(date, fmt) {
        const token = {
            YYYY: date.getFullYear(),
            YY: pad(date.getFullYear() % 100),
            MMMM: MONTHS[date.getMonth()],
            MMM: MONTHS[date.getMonth()].slice(0, 3),
            MM: pad(date.getMonth() + 1),
            M: date.getMonth() + 1,
            dddd: DAYS[date.getDay()],
            ddd: DAYS[date.getDay()].slice(0, 3),
            DD: pad(date.getDate()),
            D: date.getDate(),
            HH: pad(date.getHours()),
            H: date.getHours(),
            hh: pad(((date.getHours() + 11) % 12) + 1),
            h: ((date.getHours() + 11) % 12) + 1,
            mm: pad(date.getMinutes()),
            ss: pad(date.getSeconds()),
            A: date.getHours() < 12 ? "AM" : "PM",
            a: date.getHours() < 12 ? "am" : "pm",
        };
        return String(fmt).replace(/YYYY|MMMM|MMM|DDDD|dddd|ddd|YY|MM|DD|HH|hh|mm|ss|M|D|H|h|A|a/g, (m) => token[m]);
    }

    const NAMED_FMTS = { short: "MM/DD/YY", long: "MMMM D, YYYY", iso: "YYYY-MM-DD", time: "HH:mm" };

    function resolveFmt(fmt, opts, fallback) {
        const formats = (opts && opts.formats) || {};
        const named = {
            short: formats.short || NAMED_FMTS.short,
            long: formats.long || NAMED_FMTS.long,
            iso: NAMED_FMTS.iso,
            time: formats.time || NAMED_FMTS.time,
        };
        const key = fmt == null ? "" : String(fmt).trim().toLowerCase();
        if (Object.prototype.hasOwnProperty.call(named, key)) return named[key];
        if (key === "") return named[fallback] || NAMED_FMTS.iso;
        return String(fmt);
    }

    /* --- [ i ] - wall-clock date in the configured timezone, as a plain local Date so fmtDate works unchanged - */
    function zonedNow(opts) {
        const base = opts && opts.now ? new Date(opts.now) : new Date();
        const tz = opts && opts.tz ? String(opts.tz) : "";
        if (!tz) return base;
        try {
            const parts = new Intl.DateTimeFormat("en-US", {
                timeZone: tz,
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
                hourCycle: "h23",
            }).formatToParts(base);
            const p = {};
            for (const part of parts) p[part.type] = part.value;
            return new Date(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
        } catch (err) {
            return base;
        }
    }

    function exprError(msg, pos) {
        const err = new Error(msg);
        err.name = "ExprError";
        err.pos = pos;
        throw err;
    }

    const FUNCS = {
        len: (v) => String(v).length,
        upper: (v) => String(v).toUpperCase(),
        lower: (v) => String(v).toLowerCase(),
        trim: (v) => String(v).trim(),
        cap: (v) => {
            const s = String(v);
            return s.charAt(0).toUpperCase() + s.slice(1);
        },
        round: (v, d) => {
            const p = Math.pow(10, Number(d) || 0);
            return Math.round(Number(v) * p) / p;
        },
        floor: (v) => Math.floor(Number(v)),
        ceil: (v) => Math.ceil(Number(v)),
        abs: (v) => Math.abs(Number(v)),
        min: (...args) => Math.min(...args.map(Number)),
        max: (...args) => Math.max(...args.map(Number)),
        num: (v) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : 0;
        },
        str: (v) => String(v),
        money: (v) => Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        contains: (a, b) => String(a).includes(String(b)),
        startsWith: (a, b) => String(a).startsWith(String(b)),
        endsWith: (a, b) => String(a).endsWith(String(b)),
        replace: (a, b, c) => String(a).split(String(b)).join(String(c)),
        repeat: (a, n) => String(a).repeat(Math.max(0, Math.floor(Number(n)))),
        pad2: (v) => pad(Number(v)),
        today: (fmt, env) => fmtDate(zonedNow(env), resolveFmt(fmt, env, "iso")),
        addDays: (n, fmt, env) => {
            const d = zonedNow(env);
            d.setDate(d.getDate() + Number(n));
            return fmtDate(d, resolveFmt(fmt, env, "iso"));
        },
    };

    function tokenize(src) {
        const tokens = [];
        let i = 0;

        while (i < src.length) {
            const c = src[i];

            if (/\s/.test(c)) {
                i++;
                continue;
            }

            if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] || ""))) {
                let j = i;
                while (j < src.length && /[0-9]/.test(src[j])) j++;
                if (src[j] === ".") {
                    j++;
                    while (j < src.length && /[0-9]/.test(src[j])) j++;
                }
                tokens.push({ t: "num", v: Number(src.slice(i, j)), p: i });
                i = j;
                continue;
            }

            if (c === '"' || c === "'") {
                let j = i + 1;
                let out = "";
                while (j < src.length && src[j] !== c) {
                    if (src[j] === "\\") {
                        const next = src[j + 1];
                        out += next === "n" ? "\n" : next === "t" ? "\t" : next;
                        j += 2;
                    } else {
                        out += src[j++];
                    }
                }
                if (j >= src.length) exprError("unterminated string", i);
                tokens.push({ t: "str", v: out, p: i });
                i = j + 1;
                continue;
            }

            if (/[A-Za-z_]/.test(c)) {
                let j = i;
                while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
                tokens.push({ t: "id", v: src.slice(i, j), p: i });
                i = j;
                continue;
            }

            const two = src.slice(i, i + 2);
            if (["==", "!=", "<=", ">=", "&&", "||", "**"].includes(two)) {
                tokens.push({ t: "op", v: two, p: i });
                i += 2;
                continue;
            }

            if ("+-*/%<>!(),.".includes(c)) {
                tokens.push({ t: "op", v: c, p: i });
                i++;
                continue;
            }

            exprError('unexpected character "' + c + '"', i);
        }

        tokens.push({ t: "eof", p: src.length });
        return tokens;
    }

    const PREC = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 3, "<=": 3, ">": 3, ">=": 3, "+": 4, "-": 4, "*": 5, "/": 5, "%": 5, "**": 6 };

    function parse(src) {
        const tokens = tokenize(src);
        let i = 0;

        const peek = () => tokens[i];
        const next = () => tokens[i++];

        function parseExpression(minPrec) {
            let left = parseUnary();

            while (true) {
                const t = peek();
                if (t.t !== "op" || !(t.v in PREC)) break;
                const prec = PREC[t.v];
                if (prec < minPrec) break;
                next();
                const right = parseExpression(t.v === "**" ? prec : prec + 1);
                left = { type: "bin", op: t.v, left: left, right: right, pos: t.p };
            }

            return left;
        }

        function parseUnary() {
            const t = peek();
            if (t.t === "op" && (t.v === "!" || t.v === "-")) {
                next();
                return { type: "unary", op: t.v, arg: parseUnary(), pos: t.p };
            }
            return parsePrimary();
        }

        function parsePrimary() {
            const t = next();

            if (t.t === "num" || t.t === "str") return { type: t.t, value: t.v, pos: t.p };
            if (t.t === "op" && t.v === "(") {
                const inner = parseExpression(0);
                const close = next();
                if (!(close.t === "op" && close.v === ")")) exprError("expected )", close.p);
                return inner;
            }
            if (t.t === "id") {
                if (t.v === "true") return { type: "bool", value: true };
                if (t.v === "false") return { type: "bool", value: false };
                if (t.v === "null") return { type: "null", value: null };
                if (peek().t === "op" && peek().v === "(") {
                    next();
                    const args = [];
                    if (!(peek().t === "op" && peek().v === ")")) {
                        while (true) {
                            args.push(parseExpression(0));
                            if (peek().t === "op" && peek().v === ",") {
                                next();
                                continue;
                            }
                            break;
                        }
                    }
                    if (!(peek().t === "op" && peek().v === ")")) exprError("expected )", peek().p);
                    next();
                    return { type: "call", name: t.v, args: args, pos: t.p };
                }
                return { type: "var", name: t.v, pos: t.p };
            }

            exprError("unexpected " + (t.t === "eof" ? "end of expression" : '"' + String(t.v) + '"'), t.p);
        }

        const ast = parseExpression(0);
        if (peek().t !== "eof") exprError("unexpected trailing input", peek().p);
        return ast;
    }

    function truthy(value) {
        if (value == null || value === false) return false;
        if (value === 0 || value === "") return false;
        return true;
    }

    function compare(a, b) {
        if (typeof a === "number" && typeof b === "number") return a - b;
        const sa = String(a);
        const sb = String(b);
        return sa < sb ? -1 : sa > sb ? 1 : 0;
    }

    function equals(a, b) {
        if (typeof a === "number" || typeof b === "number") {
            const na = Number(a);
            const nb = Number(b);
            if (a !== "" && b !== "" && !Number.isNaN(na) && !Number.isNaN(nb)) return na === nb;
        }
        return String(a) === String(b);
    }

    function evaluateNode(node, vars, env) {
        switch (node.type) {
            case "num":
            case "str":
            case "bool":
            case "null":
                return node.value;
            case "var":
                if (!(node.name in vars)) exprError('unknown variable "' + node.name + '"', node.pos);
                return vars[node.name];
            case "unary": {
                const v = evaluateNode(node.arg, vars, env);
                return node.op === "!" ? !truthy(v) : -Number(v);
            }
            case "call": {
                const fn = FUNCS[node.name];
                if (!fn) exprError('unknown function "' + node.name + '()"', node.pos);
                const args = node.args.map((a) => evaluateNode(a, vars, env));
                /* today/addDays read the timezone + formats from env; nothing else may see it */
                if (node.name === "today") return FUNCS.today(args[0], env);
                if (node.name === "addDays") return FUNCS.addDays(args[0], args[1], env);
                return fn.apply(null, args);
            }
            case "bin":
                return evaluateBinary(node, vars, env);
        }
        exprError("bad expression node", 0);
    }

    function evaluateBinary(node, vars, env) {
        if (node.op === "&&") {
            if (!truthy(evaluateNode(node.left, vars, env))) return false;
            return truthy(evaluateNode(node.right, vars, env));
        }
        if (node.op === "||") {
            if (truthy(evaluateNode(node.left, vars, env))) return true;
            return truthy(evaluateNode(node.right, vars, env));
        }

        const a = evaluateNode(node.left, vars, env);
        const b = evaluateNode(node.right, vars, env);

        switch (node.op) {
            case "+":
                return typeof a === "string" || typeof b === "string" ? String(a) + String(b) : Number(a) + Number(b);
            case "-":
                return Number(a) - Number(b);
            case "*":
                return Number(a) * Number(b);
            case "/":
                return Number(a) / Number(b);
            case "%":
                return Number(a) % Number(b);
            case "**":
                return Math.pow(Number(a), Number(b));
            case "==":
                return equals(a, b);
            case "!=":
                return !equals(a, b);
            case "<":
                return compare(a, b) < 0;
            case "<=":
                return compare(a, b) <= 0;
            case ">":
                return compare(a, b) > 0;
            case ">=":
                return compare(a, b) >= 0;
        }
        exprError('unknown operator "' + node.op + '"', node.pos);
    }

    function formatValue(value) {
        if (value == null) return "";
        if (typeof value === "number") return String(value);
        if (typeof value === "boolean") return value ? "true" : "false";
        return String(value);
    }

    EX.expr = {
        evaluate(src, vars, opts) {
            return evaluateNode(parse(src), vars || {}, opts || {});
        },
        parse: parse,
        truthy: truthy,
        formatValue: formatValue,
        fmtDate: fmtDate,
        resolveFmt: resolveFmt,
        zonedNow: zonedNow,
        namedFormats: NAMED_FMTS,
        funcNames: Object.keys(FUNCS),
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
