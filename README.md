# Expand

Snippet expander with a dashboard and a Chrome extension. Start typing an abbreviation, pick from the suggestion list, Tab to insert.

- Snippets only: no notes, no AI, no clipboard history.
- Fill-ins (`{{fill:Client}}`), tokens (`{{date}}`, `{{clipboard}}`, `{{cursor}}`), includes (`{{snippet:abbr}}`).
- Own small expression language: arithmetic, comparisons, string helpers, `{{set}}`, `{{if}}`/`{{elseif}}`/`{{else}}`.
- Plain or formatted bodies. Tick **Formatted** next to Body to write HTML (`<strong>`, `<ul>`, `<a href>`); expansion keeps the markup in rich editors and strips tags in plain fields.
- Same trigger rules as that other app: the word expands when the delimiter (space, tab, enter, punctuation) is typed. Per-snippet case sensitivity, per-site blocklist.
- Light and dark theme, local only. Library lives in `localStorage` (web) or `chrome.storage.local` (extension).

## Triggering

Type anywhere and matches surface as you type — the `;` is a search key, not a required prefix. No prefix is enforced at all: many people put a `;` (or similar) in front of abbreviations purely as a marker, so ordinary words do not expand by accident later; bare abbreviations like `sig` work the same way:

- `sig` suggests **Email signature (`;sig`)**; keep typing to filter.
- `;` alone opens the list, then filters as you type.
- **↑ / ↓** moves the selection, **Tab** inserts the highlighted snippet (replacing what you typed), **Esc** closes the list.
- **← / →** walks the tabs at the top of the list: All, then every folder that has matches for what you typed. Clicking a tab jumps straight to it. No folders yet? No tabs — just the list.
- Typing the full abbreviation still expands on the delimiter, e.g. `;sig` + space.
- Partial words match too: `recap` finds `;meet` (name "Meeting recap"), `atus` finds `;status`.
- Works in plain inputs, textareas, rich text editors, fields inside shadow DOM, and editors inside iframes.

In the dashboard body editor the same popup turns into autocomplete: typing `{{` lists the snippet-language tokens (`{{fill:Name}}`, `{{date:…}}`, `{{clipboard}}`…), `{{= ` lists expression helpers (`money()`, `addDays()`…), and `{{snippet:` completes abbreviations. Tab completes and closes the braces.

Suggestions can be turned off in Settings ("Suggest snippets while typing") — full-abbreviation + delimiter keeps working either way. Settings also holds the per-site blocklist and JSON export/import of the library.

## Run the dashboard

```sh
python3 -m http.server 8080
```

Open http://localhost:8080. First run seeds a small demo library you can edit or delete. **Docs** in the sidebar is a full in-app guide to the snippet language — conditions, math, fill-ins, the works.

## Install the extension

1. `chrome://extensions` → enable Developer mode → **Load unpacked**
2. Pick this folder.
3. Click the toolbar icon to open the dashboard. Snippets expand in any text field on any site.

The dashboard is the same file in both cases; the storage backend is picked at runtime.

## Snippet language

| Token | What it does |
| --- | --- |
| `{{fill:Name}}` | asks for a value when expanding |
| `{{fill:Name\|default}}` | text field with a default |
| `{{fill:Name\|select:A, B}}` | menu |
| `{{fill:Name\|checkbox}}` | `x` when ticked |
| `{{fill:Name\|date}}` | date picker |
| `{{date:MMMM D, YYYY}}` / `{{time:HH:mm}}` | formatted date and clock |
| `{{clipboard}}` | clipboard contents at expansion time |
| `{{cursor}}` | caret placement after insertion |
| `{{snippet:abbr}}` | inline another snippet by its abbreviation (leading punctuation in the reference is optional) |
| `{{random:a,b}}`, `{{uuid}}` | pick one, or a fresh id |
| `{{set x = 2 + 3}}` | store a variable |
| `{{= x * 2}}` | print an expression |
| `{{if x > 5}} ... {{elseif x == 5}} ... {{else}} ... {{/if}}` | conditional blocks |

Expressions support `+ - * / % **`, comparisons `== != < <= > >=`, logic `&& || !`, parentheses, `num`, `str`, `upper`, `lower`, `cap`, `trim`, `len`, `round`, `min`, `max`, `money`, `contains`, `startsWith`, `endsWith`, `replace`, `repeat`, `pad2`, `today`, `addDays`.

There is no `eval`: the template and expression parsers are hand-written and only run the operators and helpers above.

## Tests

Engine tests are plain Node, no dependencies:

```sh
node tests/run.js
```

They cover the expression parser, template rendering, control flow, fill collection, include cycles, trigger matching, suggestion ranking, and the helper catalog.
