const fs = require("fs");
const path = require("path");
const vm = require("vm");

const sandbox = {};
vm.createContext(sandbox);

for (const file of ["src/core/expr.js", "src/core/template.js", "src/core/trigger.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), sandbox, { filename: file });
}

const EX = sandbox.EX;
let passed = 0;
const failures = [];

function check(name, actual, expected) {
    const ok = Object.is(actual, expected);
    if (ok) passed++;
    else failures.push({ name, actual, expected });
}

function checkDeep(name, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (ok) passed++;
    else failures.push({ name, actual, expected });
}

function throws(name, fn, fragment) {
    try {
        fn();
        failures.push({ name, actual: "no throw", expected: fragment });
    } catch (err) {
        if (String(err.message).includes(fragment)) passed++;
        else failures.push({ name, actual: err.message, expected: fragment });
    }
}

/* ---------- expressions ---------- */

check("precedence", EX.expr.evaluate("2 + 3 * 4"), 14);
check("parens", EX.expr.evaluate("(2 + 3) * 4"), 20);
check("division", EX.expr.evaluate("10 / 4"), 2.5);
check("power right assoc", EX.expr.evaluate("2 ** 3 ** 2"), 512);
check("modulo", EX.expr.evaluate("7 % 4"), 3);
check("unary minus", EX.expr.evaluate("-(3 + 4)"), -7);
check("string concat", EX.expr.evaluate('"a" + 1'), "a1");
check("string funcs", EX.expr.evaluate('upper("hi") + lower("LO")'), "HIlo");
check("defaults", EX.expr.evaluate('trim("  x  ") + cap("ok")'), "xOk");
check("comparison numeric", EX.expr.evaluate('num("8") * 120'), 960);
check("comparison chain", EX.expr.evaluate("3 > 2 && 2 >= 2"), true);
check("or short circuit", EX.expr.evaluate("false || 5 > 2"), true);
check("not", EX.expr.evaluate("!false"), true);
check("num empty is 0", EX.expr.evaluate('num("")'), 0);
check("num spaces trimmed", EX.expr.evaluate('num(" 12 ")'), 12);
check("num trailing junk is 0", EX.expr.evaluate('num("12abc")'), 0);
check("num comma amount is 0", EX.expr.evaluate('num("1,200")'), 0);
check("num scientific", EX.expr.evaluate('num("1e3")'), 1000);
check("num hex", EX.expr.evaluate('num("0x10")'), 16);
check("num infinity is 0", EX.expr.evaluate('num("Infinity")'), 0);
check("num bool and null", EX.expr.evaluate("num(true) + num(null)"), 1);
check("plus concatenates text", EX.expr.evaluate('"10" + 5'), "105");
check("minus coerces text", EX.expr.evaluate('"10" - 5'), 5);
check("text compares alphabetically", EX.expr.evaluate('"10" > "9"'), false);
check("loose equality numeric text", EX.expr.evaluate('"10" == 10'), true);
check("money no finite guard", EX.expr.evaluate('money("abc")'), "NaN");
check("money num sanitises", EX.expr.evaluate('money(num("abc"))'), "0.00");
check("money", EX.expr.evaluate("money(960)"), "960.00");
check("money rounds", EX.expr.evaluate("money(2 * 0.1)"), "0.20");
check("round", EX.expr.evaluate("round(1.2345, 2)"), 1.23);
check("min max", EX.expr.evaluate("max(1, 9, 3) + min(4, 2)"), 11);
check("loose equality", EX.expr.evaluate('"5" == 5'), true);
check("null renders empty", EX.expr.formatValue(null), "");
check("bool format", EX.expr.formatValue(true), "true");

const dateShape = EX.expr.evaluate('addDays(7, "YYYY-MM-DD")');
check("addDays shape", /^\d{4}-\d{2}-\d{2}$/.test(dateShape), true);
check("date tokens", EX.expr.fmtDate(new Date(2026, 0, 5), "ddd, MMM D YYYY"), "Mon, Jan 5 2026");

/* timezone + named formats: fixed now = Dec 15, 00:30 in Asia/Manila */
const tzOpts = { tz: "Asia/Manila", now: Date.UTC(2026, 11, 14, 16, 30) };
check("today uses timezone", EX.expr.evaluate('today("YYYY-MM-DD")', {}, tzOpts), "2026-12-15");
check("today AM in timezone", EX.expr.evaluate('today("A")', {}, tzOpts), "AM");
check("addDays yesterday named short", EX.expr.evaluate('addDays(-1, "short")', {}, tzOpts), "12/14/26");
check("addDays tomorrow named long", EX.expr.evaluate('addDays(1, "long")', {}, tzOpts), "December 16, 2026");
check("named format override", EX.expr.evaluate('today("short")', {}, { tz: "Asia/Manila", now: Date.UTC(2026, 11, 14, 16, 30), formats: { short: "DD.MM.YY" } }), "15.12.26");
check("min ignores env", EX.expr.evaluate("min(3, 1, 2)", {}, tzOpts), 1);
check("am/pm date snippet AM branch", EX.template.render('{{if today("A") == "AM"}}{{= addDays(-1, "short")}}{{else}}{{= today("short")}}{{/if}}', tzOpts).text, "12/14/26");
check("am/pm date snippet PM branch", EX.template.render('{{if today("A") == "AM"}}{{= addDays(-1, "short")}}{{else}}{{= today("short")}}{{/if}}', { tz: "Asia/Manila", now: Date.UTC(2026, 11, 14, 4, 0) }).text, "12/14/26");
check("date token named + tz", EX.template.render("{{date:short}}", tzOpts).text, "12/15/26");
check("time token preferred format", EX.template.render("{{time}}", { tz: "Asia/Manila", now: Date.UTC(2026, 11, 14, 16, 30), formats: { time: "hh:mm A" } }).text, "12:30 AM");

throws("unknown variable", () => EX.expr.evaluate("nope + 1"), 'unknown variable "nope"');
throws("unknown function", () => EX.expr.evaluate("nope(1)"), "unknown function");
throws("unterminated string", () => EX.expr.evaluate('"abc'), "unterminated string");
throws("trailing input", () => EX.expr.evaluate("1 2"), "trailing input");

/* ---------- template basics ---------- */

const resolve = (abbr) => {
    const library = {
        ";sig": "Alex",
        ";nested": "Hi {{snippet:;sig}}",
        ";loop": "{{snippet:;loop}}",
    };
    return Object.prototype.hasOwnProperty.call(library, abbr) ? library[abbr] : null;
};

check("plain text", EX.template.render("hello", {}).text, "hello");
check("expression token", EX.template.render("Total: {{= 2 * 5}}", {}).text, "Total: 10");
check("set token", EX.template.render("{{set x = 5}}{{set y = x * 2}}{{= y}}", {}).text, "10");
check("set reassigns from its line on", EX.template.render("{{set x = 1}}{{= x}} {{set x = x + 1}}{{= x}}", {}).text, "1 2");
check("set shadows fill for later tokens only", EX.template.render("{{= Client}} {{set Client = upper(Client)}} {{= Client}}", { fills: { Client: "acme" } }).text, "acme  ACME");
check("use before set errors", EX.template.render("{{= y}}{{set y = 1}}", {}).ok, false);
check("var case sensitive", EX.template.render("{{set total = 1}}{{= Total}}", {}).ok, false);
check("set in taken branch persists", EX.template.render("{{if true}}{{set q = 5}}{{/if}}{{= q}}", {}).text, "5");
check("set in dropped branch is unknown after", EX.template.render("{{if false}}{{set q = 5}}{{/if}}{{= q}}", {}).ok, false);
check("boolean variable", EX.template.render("{{set r = 3 > 2}}{{if r}}yes{{/if}}", {}).text, "yes");
checkDeep("fillDefs self-assign trap", EX.template.fillDefs("{{set Hours = num(Hours)}}{{= Hours}}"), []);
checkDeep("fillDefs alias pattern makes the field", EX.template.fillDefs("{{set hours = num(Hours)}}{{= hours}}"), [{ name: "Hours", type: "text", options: [], def: "", hidden: false }]);
check("date token", /^\d{4}-\d{2}-\d{2}$/.test(EX.template.render("{{date}}", {}).text), true);
check("random token", ["a", "b"].includes(EX.template.render("{{random:a,b}}", {}).text), true);
check("uuid shape", /^[0-9a-f-]{36}$/.test(EX.template.render("{{uuid}}", {}).text), true);
check("cursor marker", EX.template.render("a{{cursor}}b", {}).text, "a\u0000b");
check("clipboard dry run", EX.template.render("{{clipboard}}", { dryRun: true }).text, "[clipboard]");
check("clipboard value", EX.template.render("{{clipboard}}", { clipboard: "pasted" }).text, "pasted");
check("fill default dry run", EX.template.render("{{fill:Client|Acme}}", { dryRun: true }).text, "Acme");
check("fill placeholder dry run", EX.template.render("{{fill:Client}}", { dryRun: true }).text, "[Client]");
check("fill select dry run", EX.template.render("{{fill:Plan|select:Basic,Pro}}", { dryRun: true }).text, "Basic");
check("fill checkbox dry run", EX.template.render("{{fill:Rush|checkbox}}", { dryRun: true }).text, "x");
check("fill answer", EX.template.render("{{fill:Client}}", { fills: { Client: "Contoso" } }).text, "Contoso");
check("fills become variables", EX.template.render("{{= upper(Client)}}", { fills: { Client: "acme" } }).text, "ACME");
check("globals become variables", EX.template.render("{{= name}} is {{= age}}", { globals: { name: "Dana", age: "42" } }).text, "Dana is 42");
check("global in condition", EX.template.render('{{if num(age) >= 18}}adult{{else}}minor{{/if}}', { globals: { age: "42" } }).text, "adult");
check("fill beats global", EX.template.render("{{= name}}", { globals: { name: "Global" }, fills: { name: "Fill" } }).text, "Fill");
check("hidden fill prints nothing", EX.template.render("x{{fill:Kind|select:Client,Vendor|hidden}}y", { fills: { Kind: "Vendor" } }).text, "xy");
check("hidden fill feeds later logic", EX.template.render('{{fill:Kind|select:Client,Vendor|hidden}}{{if Kind == "Vendor"}}vendor path{{else}}client path{{/if}}', { fills: { Kind: "Vendor" } }).text, "vendor path");
check("hidden fill dry run prints nothing", EX.template.render("x{{fill:Kind|select:Client,Vendor|hidden}}y", { dryRun: true }).text, "xy");
const settingsEnv = EX.template.envFromSettings({ timezone: "Asia/Manila", dateFormats: { short: "DD/MM/YY" }, globals: { name: "Dana" } });
check("env tz", settingsEnv.tz, "Asia/Manila");
check("env timezone var", settingsEnv.globals.timezone, "Asia/Manila");
check("env dateShort var", settingsEnv.globals.dateShort, "DD/MM/YY");
check("env dateLong default var", settingsEnv.globals.dateLong, "MMMM D, YYYY");
check("env keeps user global", settingsEnv.globals.name, "Dana");
check("env time format default", settingsEnv.formats.time, "HH:mm");
check("empty fill", EX.template.render("[{{fill:Rush|checkbox}}]", { fills: { Rush: "" } }).text, "[]");
check("snippet include", EX.template.render("{{snippet:;sig}}!", { resolve }).text, "Alex!");
check("nested include", EX.template.render("{{snippet:;nested}}", { resolve }).text, "Hi Alex");

const bareResolve = (abbr) => {
    const hit = EX.trigger.matchAbbr([{ abbr: ";sig", body: "Alex" }], abbr);
    return hit ? hit.body : null;
};
check("snippet include bare reference", EX.template.render("{{snippet:sig}}!", { resolve: bareResolve }).text, "Alex!");

const includeFail = EX.template.render("{{snippet:;missing}}", { resolve });
check("missing include errors", includeFail.ok, false);
const cycle = EX.template.render("{{snippet:;loop}}", { resolve });
check("cycle errors", cycle.ok, false);

/* ---------- template control flow ---------- */

check("if true", EX.template.render("{{if 2 > 1}}yes{{/if}}", {}).text, "yes");
check("if false", EX.template.render("{{if 2 < 1}}yes{{/if}}", {}).text, "");
check("if else true", EX.template.render("{{if true}}a{{else}}b{{/if}}", {}).text, "a");
check("if else false", EX.template.render("{{if false}}a{{else}}b{{/if}}", {}).text, "b");
check(
    "elseif chain",
    EX.template.render("{{if 1 > 2}}a{{elseif 2 > 1}}b{{else}}c{{/if}}", {}).text,
    "b"
);
check(
    "nested if",
    EX.template.render("{{if true}}[{{if false}}x{{else}}y{{/if}}]{{/if}}", {}).text,
    "[y]"
);
check(
    "condition on fills",
    EX.template.render("{{if num(Hours) > 20}}priority{{else}}standard{{/if}}", { fills: { Hours: "24" } }).text,
    "priority"
);
check(
    "invoice seed shape",
    EX.template.render(
        "{{set hours = num(Hours)}}{{set rate = num(Rate)}}{{set subtotal = hours * rate}}{{if subtotal > 1500}}big {{= money(subtotal * 0.9)}}{{else}}small {{= money(subtotal)}}{{/if}}",
        { fills: { Hours: "10", Rate: "120" } }
    ).text,
    "small 1,200.00"
);

const brokenIf = EX.template.render("{{if true}}x", {});
check("missing endif errors", brokenIf.ok, false);
const strayElse = EX.template.render("{{else}}", {});
check("stray else errors", strayElse.ok, false);
const unknownTag = EX.template.render("{{nope:1}}", {});
check("unknown tag errors", unknownTag.ok, false);
const badSet = EX.template.render("{{set 5}}", {});
check("bad set errors", badSet.ok, false);

/* ---------- fill definitions ---------- */

const defs = EX.template.fillDefs("{{fill:Client|Acme}} {{fill:Plan|select:A,B}} {{fill:Done|checkbox}} {{fill:Due|date}} {{fill:Client}}");
checkDeep(
    "fill defs",
    defs,
    [
        { name: "Client", type: "text", options: [], def: "Acme", hidden: false },
        { name: "Plan", type: "select", options: ["A", "B"], def: "A", hidden: false },
        { name: "Done", type: "checkbox", options: [], def: "", hidden: false },
        { name: "Due", type: "date", options: [], def: "", hidden: false },
    ]
);
checkDeep("hidden select def", EX.template.fillDefs("{{fill:Kind|select:Client, Vendor|hidden}}"), [{ name: "Kind", type: "select", options: ["Client", "Vendor"], def: "Client", hidden: true }]);
checkDeep("hidden text default def", EX.template.fillDefs("{{fill:Code|42|hidden}}"), [{ name: "Code", type: "text", options: [], def: "42", hidden: true }]);
checkDeep("fillDefs skips globals", EX.template.fillDefs("{{= name}} {{= other}}", null, { name: "Dana" }), [{ name: "other", type: "text", options: [], def: "", hidden: false }]);
checkDeep(
    "fill defs unique",
    EX.template.fillDefs("{{fill:A}} {{fill:A}}"),
    [{ name: "A", type: "text", options: [], def: "", hidden: false }]
);

/* ---------- triggers ---------- */

check("word before", EX.trigger.wordBefore("hello ;sig"), ";sig");
check("word before punctuation", EX.trigger.wordBefore("hello, ;sig"), ";sig");
check("word before empty", EX.trigger.wordBefore("hello "), "");
check("delimiter space", EX.trigger.delimiterFromEvent({ key: " " }), " ");
check("delimiter enter", EX.trigger.delimiterFromEvent({ key: "Enter" }), "\n");
check("delimiter letter", EX.trigger.delimiterFromEvent({ key: "a" }), null);

const lib = [
    { abbr: ";sig", body: "one", caseSensitive: false },
    { abbr: "Zed", body: "two", caseSensitive: true },
    { abbr: ";dup", body: "first", caseSensitive: false },
    { abbr: ";dup", body: "second", caseSensitive: false },
];
const index = EX.trigger.buildIndex(lib);
check("lookup exact", EX.trigger.lookup(index, ";sig").body, "one");
check("lookup any case", EX.trigger.lookup(index, ";SIG").body, "one");
check("case sensitive miss", EX.trigger.lookup(index, "zed"), null);
check("case sensitive hit", EX.trigger.lookup(index, "Zed").body, "two");
check("duplicate keeps first", EX.trigger.lookup(index, ";dup").body, "first");
check("lookup miss", EX.trigger.lookup(index, "nope"), null);
check("matchAbbr exact with prefix", EX.trigger.matchAbbr(lib, ";sig").body, "one");
check("matchAbbr bare call finds prefixed snippet", EX.trigger.matchAbbr(lib, "sig").body, "one");
check("matchAbbr prefixed call finds bare snippet", EX.trigger.matchAbbr(lib, ";Zed").body, "two");
check("matchAbbr ignores case", EX.trigger.matchAbbr(lib, "SIG").body, "one");
check("matchAbbr miss", EX.trigger.matchAbbr(lib, "nope"), null);

const pool = [
    { abbr: ";sig", name: "Email signature", body: "b1", createdAt: 1 },
    { abbr: ";status", name: "Project status", body: "b2", createdAt: 2 },
    { abbr: ";standup", name: "Standup update", body: "b3", createdAt: 3 },
    { abbr: "ty", name: "Thank you", body: "b4", createdAt: 4 },
    { abbr: ";meet", name: "Meeting recap", body: "b5", createdAt: 5 },
];
checkDeep("suggest prefix", EX.trigger.suggest(pool, "sig").map((s) => s.abbr), [";sig"]);
checkDeep("suggest partial", EX.trigger.suggest(pool, "s").map((s) => s.abbr), [";standup", ";status", ";sig"]);
checkDeep("suggest bare abbr", EX.trigger.suggest(pool, "ty").map((s) => s.abbr), ["ty"]);
checkDeep("suggest name section", EX.trigger.suggest(pool, "recap").map((s) => s.abbr), [";meet"]);
checkDeep("suggest abbr section", EX.trigger.suggest(pool, "atus").map((s) => s.abbr), [";status"]);
check("suggest empty query browses", EX.trigger.suggest(pool, ";").length, 5);
check("suggest no match", EX.trigger.suggest(pool, "zzz").length, 0);
check("suggest limit", EX.trigger.suggest(pool, "a", 2).length <= 2, true);
checkDeep("trigger window anchored", EX.trigger.triggerWindow({ word: "abc;sig", start: 4 }), { query: "sig", start: 7, anchored: true });
checkDeep("trigger window plain", EX.trigger.triggerWindow({ word: "sig", start: 6 }), { query: "sig", start: 6, anchored: false });
checkDeep("trigger window just ;", EX.trigger.triggerWindow({ word: ";", start: 0 }), { query: "", start: 0, anchored: true });
checkDeep("helper fn match", EX.template.matchHelpers("mo", EX.template.FN_HELPERS).map((h) => h.tag), ["money"]);
checkDeep("helper token match", EX.template.matchHelpers("date", EX.template.HELPERS).map((h) => h.tag), ["fill", "date"]);
check("helper browse all", EX.template.matchHelpers("", EX.template.FN_HELPERS).length, 22);
check("helper rank order", EX.template.matchHelpers("round", EX.template.FN_HELPERS)[0].tag, "round");
checkDeep("fill defs scan set expressions", EX.template.fillDefs("{{set t = num(Hours) * 2}}Total {{= t}}"), [{ name: "Hours", type: "text", options: [], def: "", hidden: false }]);
checkDeep("fill defs keep explicit defaults", EX.template.fillDefs("{{set t = num(Rate)}}{{fill:Rate|20}}{{= t}}"), [{ name: "Rate", type: "text", options: [], def: "20", hidden: false }]);
check("fill defs skip strings and funcs", EX.template.fillDefs('{{set s = replace("a b", "a", "x")}}{{= s}}').length, 0);
checkDeep("fill defs scan if conds", EX.template.fillDefs("{{if Amount > 5}}big{{/if}}"), [{ name: "Amount", type: "text", options: [], def: "", hidden: false }]);

check("host block exact", EX.trigger.hostBlocked("github.com", "github.com"), true);
check("host block suffix", EX.trigger.hostBlocked("gist.github.com", "github.com"), true);
check("host block wildcard", EX.trigger.hostBlocked("mail.example.com", "*.example.com"), true);
check("host block miss", EX.trigger.hostBlocked("example.com", "github.com"), false);
check("host block empty", EX.trigger.hostBlocked("example.com", ""), false);

check("flatten lines", EX.trigger.flattenLines("a\n\nb  \n c"), "a b c");
check("flatten marker", EX.trigger.flattenMarked("a\nb\u0000c\nd", "\u0000"), "a b\u0000c d");
check("flatten no marker", EX.trigger.flattenMarked("a\nb", "\u0000"), "a b");
check("escape html", EX.trigger.escapeHTML('<a href="x">&'), "&lt;a href=&quot;x&quot;&gt;&amp;");
check("html to text fallback", EX.trigger.htmlToText("<p>Hello <strong>world</strong></p>"), "Hello world");
check("sanitize fallback", EX.trigger.sanitizeHTML("<b>x</b>"), "<b>x</b>");

/* ---------- report ---------- */

if (failures.length) {
    for (const failure of failures) {
        console.error("FAIL " + failure.name + ": got " + JSON.stringify(failure.actual) + ", want " + JSON.stringify(failure.expected));
    }
    console.error("\n" + passed + " passed, " + failures.length + " failed");
    process.exit(1);
}

console.log(passed + " passed, 0 failed");
