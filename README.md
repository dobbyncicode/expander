# Expand

Snippet expander with a dashboard and a Chrome extension. Start typing an abbreviation, pick from the suggestion list, Tab to insert.

- Snippets only: no notes, no AI, no clipboard history.
- Fill-ins (`{{fill:Client}}`), tokens (`{{date}}`, `{{clipboard}}`, `{{cursor}}`), includes (`{{snippet:;sig}}`).
- Own small expression language: arithmetic, comparisons, string helpers, `{{set}}`, `{{if}}`/`{{elseif}}`/`{{else}}`.
- Plain or formatted bodies. Tick **Formatted** next to Body to write HTML (`<strong>`, `<ul>`, `<a href>`); expansion keeps the markup in rich editors and strips tags in plain fields.
- Same trigger rules as that other app: the word expands when the delimiter (space, tab, enter, punctuation) is typed. Per-snippet case sensitivity, per-site blocklist.
- Light and dark theme, local only. Library lives in `localStorage` (web) or `chrome.storage.local` (extension).

## Triggering

Type anywhere and matches surface as you type — the `;` is a search key, not a required prefix:

- `sig` suggests **Email signature (`;sig`)**; keep typing to filter.
- `;` alone opens the list, then filters as you type.
- **↑ / ↓** moves the selection, **Tab** inserts the highlighted snippet (replacing what you typed), **Esc** closes the list.
- **← / →** switches the group the results come from: All snippets → Favorites → each folder → Template helpers.
- Typing the full abbreviation still expands on the delimiter, e.g. `;sig` + space.
- Partial words match too: `recap` finds `;meet` (name "Meeting recap"), `atus` finds `;status`.
- Works in plain inputs, textareas, rich text editors, fields inside shadow DOM, and editors inside iframes.

The **Template helpers** group lists the snippet language itself — `{{fill:Name}}`, `{{date:…}}`, `{{clipboard}}`, `money()`, `addDays()` and friends. Tab writes the token so you can discover the syntax while typing.

In the dashboard body editor the same popup turns into autocomplete: typing `{{` lists tokens, `{{= ` lists expression helpers, and `{{snippet:` completes abbreviations. Tab completes and closes the braces.

Suggestions can be turned off in Settings ("Suggest snippets while typing") — full-abbreviation + delimiter keeps working either way.

## Run the dashboard

```sh
python3 -m http.server 8080
```

Open http://localhost:8080. First run seeds a small demo library you can edit or delete.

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
| `{{snippet:;sig}}` | inline another snippet |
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
