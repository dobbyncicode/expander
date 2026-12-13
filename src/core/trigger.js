(function (root) {
    "use strict";

    const EX = (root.EX = root.EX || {});

    const INPUT_TYPES = new Set(["text", "search", "url", "email", "tel"]);

    function wordBefore(text) {
        const match = /(\S+)$/.exec(text || "");
        return match ? match[1] : "";
    }

    function buildIndex(snippets) {
        const exact = new Map();
        const lower = new Map();

        for (const snippet of snippets || []) {
            if (!snippet || !snippet.abbr || !snippet.body) continue;
            if (exact.has(snippet.abbr)) continue;
            exact.set(snippet.abbr, snippet);
            const low = snippet.abbr.toLowerCase();
            if (!lower.has(low)) lower.set(low, snippet);
        }

        return { exact: exact, lower: lower };
    }

    function lookup(index, word) {
        if (!index || !word) return null;
        const exact = index.exact.get(word);
        if (exact) return exact;
        const loose = index.lower.get(word.toLowerCase());
        if (loose && !loose.caseSensitive) return loose;
        return null;
    }

    function normalizeAbbr(abbr) {
        return String(abbr || "")
            .toLowerCase()
            .replace(/^[^a-z0-9]+/, "");
    }

    /* --- [ i ] - {{snippet:…}} may drop the leading punctuation; the semicolon is a habit, not a rule - */
    function matchAbbr(snippets, wanted) {
        const raw = String(wanted || "").toLowerCase();
        for (const snippet of snippets || []) {
            if (snippet && snippet.abbr && snippet.abbr.toLowerCase() === raw) return snippet;
        }
        const bare = normalizeAbbr(raw);
        for (const snippet of snippets || []) {
            if (snippet && snippet.abbr && normalizeAbbr(snippet.abbr) === bare) return snippet;
        }
        return null;
    }

    function stripTriggerPrefix(query) {
        return String(query || "").replace(/^[^a-z0-9]+/, "");
    }

    function containsQuery(abbr, query) {
        return abbr.includes(query) || abbr.includes(" " + query) || abbr.split(" ").some((word) => word.startsWith(query));
    }

    function suggest(snippets, query, limit) {
        const list = snippets || [];
        const raw = String(query || "");
        const bare = normalizeAbbr(raw);
        const anchored = /^[^a-z0-9]/.test(raw);
        const cap = limit || 6;

        const byRecency = (a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);

        if (!bare) {
            return list.filter((s) => s && s.abbr && s.body).slice().sort(byRecency).slice(0, cap);
        }

        const seen = new Set();
        const hits = [];

        for (const snippet of list) {
            if (!snippet || !snippet.abbr || !snippet.body) continue;
            const abbr = snippet.abbr.toLowerCase();
            if (seen.has(abbr)) continue;

            const bareAbbr = normalizeAbbr(snippet.abbr);
            const name = String(snippet.name || "").toLowerCase();
            const words = bareAbbr.split(/[-_\s]+/).filter(Boolean);
            let rank = -1;

            if (bareAbbr.startsWith(bare)) rank = 0;
            else if (containsQuery(bareAbbr, bare) || words.some((word) => word.startsWith(bare))) rank = 1;
            else if (name.startsWith(bare)) rank = 2;
            else if (name.includes(bare)) rank = 3;
            if (rank < 0) continue;

            if (abbr === raw.toLowerCase()) rank -= 0.5;
            seen.add(abbr);
            hits.push({
                snippet: snippet,
                rank: rank,
                favorite: snippet.favorite ? 1 : 0,
                at: snippet.updatedAt || snippet.createdAt || 0,
            });
        }

        hits.sort((a, b) => a.rank - b.rank || b.favorite - a.favorite || b.at - a.at);
        return hits.slice(0, cap).map((hit) => hit.snippet);
    }

    function triggerWindow(before) {
        const word = before.word || "";
        const cut = word.lastIndexOf(";");
        const query = cut >= 0 ? word.slice(cut + 1) : word;
        return { query: query, start: cut >= 0 ? before.start + cut : before.start, anchored: cut >= 0 };
    }

    function isEditable(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.tagName === "TEXTAREA") return !el.disabled && !el.readOnly;
        if (el.tagName === "INPUT") return INPUT_TYPES.has((el.type || "text").toLowerCase()) && !el.disabled && !el.readOnly;
        const host = el.closest && el.closest('[contenteditable]:not([contenteditable="false"])');
        return !!host && host.isContentEditable;
    }

    function delimiterFromEvent(event) {
        if (event.key === "Enter") return "\n";
        if (event.key === "Tab") return "\t";
        if (event.key && event.key.length === 1 && /[\s.,;:!?)\]}"'`]/.test(event.key)) return event.key;
        return null;
    }

    function fieldTextBefore(el) {
        const value = el.value || "";
        const caret = typeof el.selectionStart === "number" ? el.selectionStart : value.length;
        const word = wordBefore(value.slice(0, caret));
        return { word: word, start: caret - word.length, end: caret };
    }

    function editableTextBefore() {
        const sel = root.getSelection && root.getSelection();
        if (!sel || !sel.rangeCount) return null;

        const range = sel.getRangeAt(0);
        if (!range.collapsed) return null;

        let node = range.startContainer;
        let offset = range.startOffset;

        if (node.nodeType === 1) {
            if (!offset) return null;
            node = node.childNodes[offset - 1];
            offset = node.nodeType === 3 ? node.data.length : 0;
        }
        if (node.nodeType !== 3) return null;

        const before = node.data.slice(0, offset);
        const word = wordBefore(before);
        return { node: node, word: word, start: offset - word.length, end: offset };
    }

    function setNativeValue(el, value) {
        const proto = el.tagName === "TEXTAREA" ? root.HTMLTextAreaElement.prototype : root.HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
        if (descriptor && descriptor.set) descriptor.set.call(el, value);
        else el.value = value;
    }

    function insertIntoField(el, start, end, text) {
        const value = el.value;
        setNativeValue(el, value.slice(0, start) + text + value.slice(end));
        const caret = start + text.length;
        el.setSelectionRange(caret, caret);
        el.dispatchEvent(new Event("input", { bubbles: true }));
    }

    function insertIntoEditable(node, start, end, content, asHtml) {
        const doc = node.ownerDocument || root.document;
        const sel = root.getSelection();
        const range = doc.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        sel.removeAllRanges();
        sel.addRange(range);

        if (asHtml) {
            const html = sanitizeHTML(content);
            let pasted = false;
            try {
                pasted = doc.execCommand("insertHTML", false, html);
            } catch (err) {
                pasted = false;
            }
            if (pasted) return;

            const holder = doc.createElement("template");
            holder.innerHTML = html;
            const fragment = holder.content;
            const last = fragment.lastChild;
            range.deleteContents();
            range.insertNode(fragment);
            if (last) {
                const after = doc.createRange();
                after.setStartAfter(last);
                after.collapse(true);
                sel.removeAllRanges();
                sel.addRange(after);
            }
            return;
        }

        let inserted = false;
        try {
            inserted = doc.execCommand("insertText", false, content);
        } catch (err) {
            inserted = false;
        }

        if (inserted) return;

        range.deleteContents();
        const textNode = doc.createTextNode(content);
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
    }

    function moveCaretBack(chars) {
        const sel = root.getSelection && root.getSelection();
        if (!sel || chars <= 0) return;
        for (let i = 0; i < chars; i++) sel.modify("move", "backward", "character");
    }

    function caretRect() {
        const sel = root.getSelection && root.getSelection();
        if (sel && sel.rangeCount) {
            const rect = sel.getRangeAt(0).getBoundingClientRect();
            if (rect && (rect.width || rect.height)) return rect;
        }
        return null;
    }

    function fieldCaretRect(el) {
        if (!el || !root.getComputedStyle) return null;

        const doc = el.ownerDocument || root.document;
        const box = el.getBoundingClientRect();
        const cs = root.getComputedStyle(el);
        const value = el.value || "";
        const caret = typeof el.selectionStart === "number" ? el.selectionStart : value.length;

        const mirror = doc.createElement("div");
        const style = mirror.style;
        style.position = "fixed";
        style.visibility = "hidden";
        style.pointerEvents = "none";
        style.boxSizing = "border-box";
        style.overflow = "hidden";
        style.whiteSpace = el.tagName === "INPUT" ? "pre" : "pre-wrap";
        style.overflowWrap = cs.overflowWrap;
        style.wordBreak = cs.wordBreak;
        style.width = box.width + "px";
        style.left = box.left - (el.scrollLeft || 0) + "px";
        style.top = box.top - (el.scrollTop || 0) + "px";

        const props = [
            "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight",
            "letterSpacing", "textTransform", "paddingTop", "paddingRight",
            "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth",
            "borderBottomWidth", "borderLeftWidth",
        ];
        for (const prop of props) style[prop] = cs[prop];

        mirror.textContent = value.slice(0, caret);

        const marker = doc.createElement("span");
        marker.textContent = value.slice(caret) || ".";
        mirror.append(marker);

        doc.body.append(mirror);
        const rect = marker.getBoundingClientRect();
        mirror.remove();

        return {
            left: rect.left,
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height || parseFloat(cs.lineHeight) || 16,
        };
    }

    function caretRectFor(el) {
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return fieldCaretRect(el);
        const rect = caretRect();
        if (rect) return rect;
        return el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    }

    function hostBlocked(host, list) {
        if (!host) return false;
        const entries = String(list || "")
            .split(/[\s,]+/)
            .map((entry) => entry.trim().toLowerCase().replace(/^\*\./, ""))
            .filter(Boolean);

        return entries.some((entry) => entry === "*" || host === entry || host.endsWith("." + entry));
    }

    function flattenLines(text) {
        return String(text).replace(/\s*\n\s*/g, " ");
    }

    function flattenMarked(text, marker) {
        const at = text.indexOf(marker);
        if (at < 0) return flattenLines(text);
        const head = flattenLines(text.slice(0, at)).replace(/\s+$/, "");
        const tail = flattenLines(text.slice(at + marker.length)).replace(/^\s+/, "");
        return head + marker + tail;
    }

    const ALLOWED_TAGS = new Set([
        "P", "DIV", "BR", "B", "STRONG", "I", "EM", "U", "S", "UL", "OL", "LI",
        "A", "H1", "H2", "H3", "CODE", "PRE", "BLOCKQUOTE", "HR", "SPAN",
    ]);

    const DROP_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "LINK", "META"]);

    function escapeHTML(text) {
        return String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    }

    function sanitizeHTML(html) {
        if (typeof root.DOMParser !== "function") return String(html);
        const doc = new root.DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
        const body = doc.body;

        for (const node of Array.from(body.querySelectorAll("*"))) {
            if (DROP_TAGS.has(node.tagName)) {
                node.remove();
                continue;
            }
            if (!ALLOWED_TAGS.has(node.tagName)) {
                node.replaceWith(...Array.from(node.childNodes));
                continue;
            }
            const keepHref = node.tagName === "A";
            for (const attr of Array.from(node.attributes)) {
                if (keepHref && attr.name.toLowerCase() === "href") continue;
                node.removeAttribute(attr.name);
            }
            if (keepHref) {
                const href = (node.getAttribute("href") || "").trim();
                if (!href || /^(javascript|data|vbscript):/i.test(href)) node.removeAttribute("href");
                node.setAttribute("rel", "noopener noreferrer");
            }
        }

        return body.innerHTML;
    }

    function htmlToText(html) {
        if (typeof root.document === "undefined" || !root.document.createElement) {
            return String(html).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
        }
        const template = root.document.createElement("template");
        template.innerHTML = sanitizeHTML(html);
        const body = template.content;
        for (const br of Array.from(body.querySelectorAll("br"))) br.replaceWith("\n");
        for (const block of Array.from(body.querySelectorAll("p, div, li, h1, h2, h3, pre, blockquote"))) block.append("\n");
        return body.textContent.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }

    EX.trigger = {
        buildIndex: buildIndex,
        lookup: lookup,
        normalizeAbbr: normalizeAbbr,
        matchAbbr: matchAbbr,
        suggest: suggest,
        triggerWindow: triggerWindow,
        wordBefore: wordBefore,
        isEditable: isEditable,
        delimiterFromEvent: delimiterFromEvent,
        fieldTextBefore: fieldTextBefore,
        editableTextBefore: editableTextBefore,
        insertIntoField: insertIntoField,
        insertIntoEditable: insertIntoEditable,
        moveCaretBack: moveCaretBack,
        caretRect: caretRect,
        fieldCaretRect: fieldCaretRect,
        caretRectFor: caretRectFor,
        hostBlocked: hostBlocked,
        flattenLines: flattenLines,
        flattenMarked: flattenMarked,
        escapeHTML: escapeHTML,
        sanitizeHTML: sanitizeHTML,
        htmlToText: htmlToText,
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
