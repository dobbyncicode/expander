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

    function insertIntoEditable(node, start, end, text) {
        const doc = node.ownerDocument || root.document;
        const sel = root.getSelection();
        const range = doc.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        sel.removeAllRanges();
        sel.addRange(range);

        let inserted = false;
        try {
            inserted = doc.execCommand("insertText", false, text);
        } catch (err) {
            inserted = false;
        }

        if (inserted) return;

        range.deleteContents();
        const textNode = doc.createTextNode(text);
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

    function hostBlocked(host, list) {
        if (!host) return false;
        const entries = String(list || "")
            .split(/[\s,]+/)
            .map((entry) => entry.trim().toLowerCase().replace(/^\*\./, ""))
            .filter(Boolean);

        return entries.some((entry) => entry === "*" || host === entry || host.endsWith("." + entry));
    }

    EX.trigger = {
        buildIndex: buildIndex,
        lookup: lookup,
        wordBefore: wordBefore,
        isEditable: isEditable,
        delimiterFromEvent: delimiterFromEvent,
        fieldTextBefore: fieldTextBefore,
        editableTextBefore: editableTextBefore,
        insertIntoField: insertIntoField,
        insertIntoEditable: insertIntoEditable,
        moveCaretBack: moveCaretBack,
        caretRect: caretRect,
        hostBlocked: hostBlocked,
    };
})(typeof globalThis !== "undefined" ? globalThis : this);
