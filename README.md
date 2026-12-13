> # ⚠️ READ THIS FIRST — yes, even you
>
> **This entire project was 100% vibecoded.**
>
> Every line of code, every comment, every stylesheet, and this very README were produced by prompting an AI. The vibe coder whose name is on this repo watched the tests go green, admired a few screenshots, nodded sagely — and **did not review a single piece of code in this repository.** Not the parser. Not the expression engine. Not the browser extension. Not the CSS. Not, if we're being honest, this disclaimer either. They skimmed.
>
> Does it work? Apparently. There are passing tests, a working dashboard,
> and an extension that has not yet set anyone's computer on fire. But
> "apparently" is doing a lot of heavy lifting in that sentence. Nothing
> here has passed the scrutiny of the human who shipped it, because that
> human was busy being impressed by it.
>
> So: audit before you trust it, expect weird edge cases, and if something
> breaks, remember that unreviewed vibes are load-bearing in this codebase.
> You've been warned. Now you can't say nobody warned you.

# Expand

A snippet expander with a web dashboard and a Chrome extension. Type an
abbreviation, pick from the suggestion list, Tab to insert — or type the
full abbreviation and hit space.

- **Snippets only.** No notes, no AI features, no clipboard history, no account.
- **Fill-ins** (`{{fill:Client}}`) ask for values when a snippet expands,
  including dropdowns, checkboxes, and date pickers.
- **Self-filling tokens** for dates, times, clipboard contents, caret
  placement, random picks, and UUIDs.
- **Snippets inside snippets** with `{{snippet:abbr}}`.
- **A small expression language of its own**: arithmetic, comparisons,
  string helpers, `{{set}}` variables, and `{{if}}` / `{{elseif}}` /
  `{{else}}` blocks — hand-written parser, no `eval`.
- **Settings that travel into snippets:** a timezone, preferred short /
  long / time formats, and your own global variables (`name`, `age`,
  `email`, anything) usable in every snippet. Date tokens and
  `today()`/`addDays()` honor the timezone and named formats.
- **Plain or formatted bodies.** Mark a snippet Formatted to write HTML
  (`<strong>`, `<ul>`, `<a href>`); markup survives in rich editors and is
  stripped to plain text in plain fields.
- **Folders, favorites, search, per-snippet case sensitivity,** a per-site
  blocklist, and JSON export/import of your library.
- **Local only.** The library lives in `localStorage` on the web or
  `chrome.storage.local` in the extension. Nothing is synced anywhere.

## Run the dashboard

No build step — it's plain scripts and one stylesheet:

```sh
python3 -m http.server 8080
```

Open http://localhost:8080. The first run seeds a small demo library
(invoice, quote, standup, signature…) that you can edit or delete.
**Documentation** in the sidebar is a full in-app guide to the snippet
language — conditions, math, fill-ins, the works.

## Install the extension

1. Open `chrome://extensions` and enable **Developer mode**.
2. **Load unpacked** → pick this folder.
3. Click the Expand toolbar icon to open the dashboard. Snippets expand in
   text fields on any site (except ones you've blocked in Settings, and
   except password/number/read-only fields — those are off limits on
   purpose).

The dashboard is the same page in both cases; the storage backend is
picked at runtime.

## Triggering

Type anywhere and matches surface as you type. There is **no required
prefix** — many people put a `;` (or any rare character) in front of their
abbreviations purely as a marker, so everyday words don't expand by
accident later. Bare abbreviations like `sig` work exactly the same way:

- `sig` suggests the signature snippet; keep typing to filter.
- `;` alone opens the full list, then filters as you type.
- **↑ / ↓** moves the selection, **Tab** inserts the highlighted snippet
  (replacing what you typed), **Esc** closes the list.
- **← / →** walks the tabs at the top of the list: All, then every folder
  that has matches for what you typed. Clicking a tab jumps straight to it.
  No folders yet? No tabs — just the list.
- Typing the full abbreviation still expands the moment you hit a
  delimiter (space, tab, enter, punctuation).
- Partial words match too: `recap` finds the meeting snippet, `atus`
  finds the status one.
- Works in plain inputs, textareas, rich text editors, fields inside
  shadow DOM, and editors inside iframes.

In the dashboard body editor the same popup becomes autocomplete: typing
`{{` lists snippet-language tokens, `{{= ` lists expression helpers, and
`{{snippet:` completes abbreviations. Tab completes and closes the braces.

Suggestions can be turned off in Settings — full-abbreviation + delimiter
keeps working either way. Settings also holds the per-site blocklist and
the JSON export/import.

## Snippet language

| Token | What it does |
| --- | --- |
| `{{fill:Name}}` | asks for a value when expanding |
| `{{fill:Name\|default}}` | text field with a default |
| `{{fill:Name\|select:A, B}}` | dropdown menu |
| `{{fill:Name\|select:A, B\|hidden}}` | ask + store the answer, print nothing (pipe it into later logic) |
| `{{fill:Name\|checkbox}}` | `x` when ticked, empty when not |
| `{{fill:Name\|date}}` | date picker |
| `{{date:MMMM D, YYYY}}` / `{{time:HH:mm}}` | formatted date and clock |
| `{{clipboard}}` | clipboard contents at expansion time |
| `{{cursor}}` | caret lands here after insertion |
| `{{snippet:abbr}}` | inline another snippet (leading punctuation in the reference is optional) |
| `{{random:a,b}}`, `{{uuid}}` | one random option, or a fresh id |
| `{{set x = 2 + 3}}` | store a value, print nothing |
| `{{= x * 2}}` | print an expression |
| `{{if x > 5}} … {{elseif x == 5}} … {{else}} … {{/if}}` | conditional blocks |

Fill answers are text, even when they look like numbers — wrap them in
`num()` before doing math (`num("1,200")` is `0`, by the way; commas break
it, and the in-app Documentation explains the fine print). Expressions
support `+ - * / % **`, comparisons, `&& || !`, parentheses, and the
helpers `num`, `str`, `money`, `round`, `floor`, `ceil`, `abs`, `min`,
`max`, `pad2`, `upper`, `lower`, `cap`, `trim`, `len`, `contains`,
`startsWith`, `endsWith`, `replace`, `repeat`, `today`, `addDays`.

There is no `eval` anywhere: the template and expression parsers are
hand-written and only run the operators and helpers above.

## Tests

Engine tests are plain Node, no dependencies:

```sh
node tests/run.js
```

They cover the expression parser, template rendering, control flow, fill
collection, include cycles, trigger matching, suggestion ranking, and the
helper catalog. (Browser-level end-to-end checks were run ad hoc during
development; they are not in this repo. See the disclaimer at the top —
you already read it. Right?)

## Project layout

```
index.html            dashboard shell
manifest.json         extension manifest (MV3)
assets/app.css        dashboard styles
src/core/expr.js      expression tokenizer, parser, evaluator
src/core/template.js  snippet template language (fills, sets, ifs, tokens)
src/core/trigger.js   abbreviation matching, suggestion ranking, insertion
src/core/store.js     library data, seeds, persistence
src/ui/app.js         dashboard UI, docs view, fill forms
src/ext/content.js    in-page expansion, suggestion panel, fill overlay
src/ext/background.js toolbar action → open/focus dashboard
tests/run.js          engine test suite
```
