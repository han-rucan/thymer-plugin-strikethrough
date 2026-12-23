/**
 * Strikethrough — global Thymer plugin.
 *
 * Text between double tildes, `~~like this~~`, is shown struck through, as in
 * Markdown. The tildes are ordinary text in the note, so the Markdown mirror and
 * exports are standard, and other plugins can rewrite the line safely.
 *
 * Ctrl/Cmd+Shift+X (or the Command Palette command "Strikethrough") adds or
 * removes the tildes around the selection or, with nothing selected, the whole
 * line under the cursor.
 *
 * Drawing uses the CSS Custom Highlight API: it styles ranges of text without
 * touching the editor's text. It cannot collapse the tildes, so struck lines also
 * get a one-character font in which `~~` has no width (see font/build.py).
 *
 * Version 1 stored struck text as Thymer's hidden `underline` format, which the
 * SDK's setSegments() silently deletes. Such text is read as struck and turned
 * into tildes the first time the command is used on its line.
 */

const LISTITEM_SELECTOR = '.listitem[data-guid]';
const CARET_LINE_SELECTOR = '.listitem-with-caret[data-guid]';
const SELECTION_HIGHLIGHT_SELECTOR = '.text-selection-self .text-selection';
const STASH_MAX_AGE_MS = 5 * 60 * 1000;
const SAVE_WAIT_MS = 5000;
const MARK = '~~';
const LEGACY = 'underline';

// Thymer's icon font has no strikethrough glyph, so the plugin draws Tabler's
// (MIT, https://tabler.io/icons/icon/strikethrough) as a mask in the text colour.
// `content` must not be empty, or Thymer shows the plugin's initial instead.
const ICON_SVG =
	"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>" +
	"<path d='M5 12h14'/><path d='M16 6.5a4 2 0 0 0 -4 -1.5h-1a3.5 3.5 0 0 0 0 7h2a3.5 3.5 0 0 1 0 7h-1.5a4 2 0 0 1 -4 -1.5'/></svg>";

// Only "~": two in a row are empty glyphs of zero width. Built by font/build.py.
const MARKS_FAMILY = 'Strikethrough Marks';
const MARKS_FONT =
	'AAEAAAALAIAAAwAwR1NVQqhOu0kAAALQAAAAhk9TLzJFXkR0AAABOAAAAGBjbWFwAAwA0QAAAaQAAAA0Z2x5Zg1uYYsAAAHgAAAAPGhlYWQwEIOEAAAAvAAAADZoaGVhBXoB2gAAAPQAAAAkaG10eASwAEYAAAGYAAAADGxvY2EAHgAeAAAB2AAAAAhtYXhwAAUAFAAAARgAAAAgbmFtZZhk4BsAAAIcAAAAhHBvc3Rv02J0AAACoAAAAC0AAQAAAAEAAOLJ7chfDzz1AAMD6AAAAADnUR/+AAAAAOdRH/4ARgD6AhIBrgAAAAMAAgAAAAAAAAABAAADIP84AAACWABGAEYCEgABAAAAAAAAAAAAAAAAAAAAAwABAAAAAwASAAEAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAMCWAGQAAUABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAD8/Pz8AAAB+AH4DIP84AAADIADIAAAAAAAAAAAAAAAAAAAAIAACAlgAAAJYAEYAAAAAAAAAAgAAAAMAAAAUAAMAAQAAABQABAAgAAAABAAEAAEAAAB+//8AAAB+////gwABAAAAAAAAAAAAHgAeAAEARgD6AhIBrgARAAATNjMyFxYzMjczBiMiJyYjIhVGBXg8Ny0oNwVLBX1BMjIjNwEOoEEyc7Q8N18AAAAABAA2AAEAAAAAAAEAEwAAAAEAAAAAAAIABwATAAMAAQQJAAEAJgAaAAMAAQQJAAIADgBAU3RyaWtldGhyb3VnaCBNYXJrc1JlZ3VsYXIAUwB0AHIAaQBrAGUAdABoAHIAbwB1AGcAaAAgAE0AYQByAGsAcwBSAGUAZwB1AGwAYQByAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwAAAGEBAgRtYXJrAAAAAAEAAAAKAB4ALgABREZMVAAIAAQAAAAA//8AAQAAAAFjY21wAAgAAAACAAAAAgAEAAoARAAkAEQABgAAAAEACAADAAAAAQBAAAEAQAABAAAAAQAGAAAAAQAIAAMAAQASAAEAJgAAAAEAAAADAAEAAQACAAEAAAABAAgAAQAGAAEAAQABAAEAAA==';
const LINE_ATTR = 'data-strikethrough';
const FONT_VAR = '--strikethrough-font';

const CSS_TEXT = `
[${LINE_ATTR}] > .line-div > :is(.lineitem-text, .lineitem-bold, .lineitem-italic) {
	font-family: "${MARKS_FAMILY}", var(${FONT_VAR}) !important;
}
.ti-strikethrough::before {
	content: "\\200b";
	display: inline-block;
	width: 1em;
	height: 1em;
	vertical-align: top;
	background-color: currentColor;
	-webkit-mask: url("data:image/svg+xml,${encodeURIComponent(ICON_SVG)}") center / contain no-repeat;
	mask: url("data:image/svg+xml,${encodeURIComponent(ICON_SVG)}") center / contain no-repeat;
}
::highlight(strikethrough-text) {
	text-decoration: line-through;
	text-decoration-thickness: 1.5px;
	color: var(--text-muted, currentColor);
}
::highlight(strikethrough-marks) {
	color: transparent;
}`;

// ---------------------------------------------------------------------------
// Pure logic (no DOM, no Thymer API) — covered by strikethrough.test.mjs
// ---------------------------------------------------------------------------

/** Stands for anything that is not editable text: links, dates, references, code… */
const ATOM = '\uFFFC';
const TEXT_TYPES = new Set(['text', 'bold', 'italic', LEGACY]);

/** @param {{type: string, text: any}} seg */
function isText(seg) {
	return TEXT_TYPES.has(seg.type) && typeof seg.text === 'string';
}

/**
 * The `~~…~~` pairs in a text: start of the opening mark, end of the closing one.
 * As in Markdown, marks hug the text, and three tildes in a row are not a mark.
 * @param {string} text
 * @returns {{start: number, end: number}[]}
 */
function findPairs(text) {
	const re = /(?<!~)~~(?![\s~])[\s\S]*?(?<![\s~])~~(?!~)/g;
	return Array.from(text.matchAll(re), (m) => ({ start: m.index, end: m.index + m[0].length }));
}

/** @param {{type: string, text: any}[]} segments */
function flatText(segments) {
	return segments.map((s) => (isText(s) ? s.text : ATOM)).join('');
}

/**
 * The line as single characters, without the marks: what each one is, and
 * whether it is struck. `at` is its place in flatText().
 * @param {{type: string, text: any}[]} segments
 */
function toCells(segments) {
	const flat = flatText(segments);
	const pairs = findPairs(flat);
	const cells = [];
	let at = 0;
	for (const seg of segments) {
		const chars = isText(seg) ? seg.text.length : 1;
		for (let i = 0; i < chars; i++, at++) {
			const pair = pairs.find((p) => at >= p.start && at < p.end);
			if (pair && (at < pair.start + MARK.length || at >= pair.end - MARK.length)) continue;
			const legacy = seg.type === LEGACY;
			cells.push({
				at,
				ch: flat[at],
				type: legacy ? 'text' : seg.type,
				atom: isText(seg) ? null : seg,
				struck: !!pair || legacy,
			});
		}
	}
	return cells;
}

/**
 * Back to segments, with marks around each struck run. Spaces at the ends of a
 * run stay outside the marks, or Markdown would not read them as a pair.
 */
function fromCells(cells) {
	/** @type {{type: string, text: any}[]} */
	const out = [];
	const add = (type, text) => {
		const last = out[out.length - 1];
		if (last && last.type === type && TEXT_TYPES.has(type)) last.text += text;
		else out.push({ type, text });
	};
	const blank = (c) => !c.atom && /\s/.test(c.ch);
	for (let i = 0; i < cells.length; ) {
		let end = i + 1;
		if (cells[i].struck && !blank(cells[i])) {
			while (end < cells.length && cells[end].struck) end++;
			while (blank(cells[end - 1])) end--;
			add('text', MARK);
		}
		for (let k = i; k < end; k++) {
			if (cells[k].atom) out.push(cells[k].atom);
			else add(cells[k].type, cells[k].ch);
		}
		if (cells[i].struck && !blank(cells[i])) add('text', MARK);
		i = end;
	}
	return out;
}

/** The cells inside [start, end) of flatText() that show something. */
function visibleIn(cells, range) {
	return cells.filter((c) => (c.atom || /\S/.test(c.ch)) && (!range || (c.at >= range.start && c.at < range.end)));
}

/**
 * Strike or unstrike a range (null = the whole line).
 * @param {{type: string, text: any}[]} segments
 * @param {{start: number, end: number}|null} range
 * @param {boolean} strike
 */
function setStrike(segments, range, strike) {
	const cells = toCells(segments);
	for (const c of cells) if (!range || (c.at >= range.start && c.at < range.end)) c.struck = strike;
	return fromCells(cells);
}

/**
 * Turn an offset in the line's rendered text into one in flatText().
 * The editor renders more than the segments (bullets, names of references…), so
 * each text segment is searched in order.
 * @param {{type: string, text: any}[]} segments
 * @param {string} rendered
 * @param {number} offset
 */
function toFlatOffset(segments, rendered, offset) {
	let flat = 0;
	let cursor = 0;
	for (const seg of segments) {
		if (!isText(seg)) {
			flat += 1;
			continue;
		}
		const pos = seg.text === '' ? -1 : rendered.indexOf(seg.text, cursor);
		if (pos >= 0) {
			if (offset <= pos) return flat;
			if (offset <= pos + seg.text.length) return flat + offset - pos;
			cursor = pos + seg.text.length;
		}
		flat += seg.text.length;
	}
	return flat;
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

/**
 * Text nodes that belong to this line itself (not to nested child lines).
 * @param {Element} li
 * @returns {Text[]}
 */
function ownTextNodes(li) {
	/** @type {Text[]} */
	const nodes = [];
	const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const parent = n.parentElement;
		if (parent && parent.closest(LISTITEM_SELECTOR) === li) nodes.push(/** @type {Text} */ (n));
	}
	return nodes;
}

/**
 * Character offset of a DOM point within the line's own rendered text.
 * Points before the line give 0, points after it give the full length.
 * @param {Text[]} texts
 * @param {Node} node
 * @param {number} offset
 */
function offsetInLine(texts, node, offset) {
	const point = document.createRange();
	point.setStart(node, offset);
	let idx = 0;
	for (const t of texts) {
		if (t === node) return idx + offset;
		if (point.comparePoint(t, t.length) <= 0) idx += t.length; // t ends at/before the point
		else break;
	}
	return idx;
}

/**
 * @param {any} doc
 * @param {number} x
 * @param {number} y
 * @returns {{node: Node, offset: number}|null}
 */
function caretAt(doc, x, y) {
	if (doc.caretPositionFromPoint) {
		const p = doc.caretPositionFromPoint(x, y);
		return p ? { node: p.offsetNode, offset: p.offset } : null;
	}
	if (doc.caretRangeFromPoint) {
		const r = doc.caretRangeFromPoint(x, y);
		return r ? { node: r.startContainer, offset: r.startOffset } : null;
	}
	return null;
}

/** @param {Node|null} node */
function closestLine(node) {
	const el = node && (node.nodeType === Node.ELEMENT_NODE ? /** @type {Element} */ (node) : node.parentElement);
	return el ? el.closest(LISTITEM_SELECTOR) : null;
}

/** @param {Element} li */
function renderedText(li) {
	return ownTextNodes(li)
		.map((t) => t.data)
		.join('');
}

/** The editable text the editor shows for this line, to compare with what is saved. */
function shownText(li) {
	return ownTextNodes(li)
		.filter((t) => t.parentElement.closest('.lineitem-text, .lineitem-bold, .lineitem-italic, .lineitem-underline'))
		.map((t) => t.data)
		.join('');
}

/** Spaces the editor may draw as non-breaking, and its filler for empty lines. */
function normalized(text) {
	return text.replace(/\u00a0/g, ' ').replace(/\u200b/g, '').trimEnd();
}

/** @param {string} guid @param {ParentNode} [root] */
function findLine(guid, root = document) {
	return root.querySelector(`${LISTITEM_SELECTOR}[data-guid="${CSS.escape(guid)}"]`);
}

/** Lines of a code block keep their tildes. @param {Element} li */
function inCode(li) {
	return !!li.closest('[class*="block-codelang"], [class*="block-lang-"]');
}

/**
 * What the editor shows as selected, as offsets in each line's rendered text.
 * @param {Element} root
 * @returns {Map<string, {guid: string, start: number, end: number}>}
 */
function readSelection(root) {
	const acc = new Map();
	const add = (li, start, end) => {
		const guid = li.getAttribute('data-guid');
		if (!guid || end <= start) return;
		const prev = acc.get(guid);
		acc.set(guid, prev ? { guid, start: Math.min(prev.start, start), end: Math.max(prev.end, end) } : { guid, start, end });
	};
	const highlights = /** @type {HTMLElement[]} */ (Array.from(root.querySelectorAll(SELECTION_HIGHLIGHT_SELECTOR)));
	// Let hit-testing see through the highlight rectangles to the text below.
	const saved = highlights.map((h) => h.style.pointerEvents);
	highlights.forEach((h) => (h.style.pointerEvents = 'none'));
	try {
		for (const h of highlights) {
			const r = h.getBoundingClientRect();
			if (r.width < 2 || r.height < 1) continue;
			const y = r.top + r.height / 2;
			const a = caretAt(document, r.left + 1, y);
			const b = caretAt(document, r.right - 1, y);
			const li = (a && closestLine(a.node)) || (b && closestLine(b.node));
			if (!li) continue;
			const texts = ownTextNodes(li);
			const s = a && closestLine(a.node) === li ? offsetInLine(texts, a.node, a.offset) : 0;
			const e = b && closestLine(b.node) === li ? offsetInLine(texts, b.node, b.offset) : renderedText(li).length;
			add(li, Math.min(s, e), Math.max(s, e));
		}
	} finally {
		highlights.forEach((h, i) => (h.style.pointerEvents = saved[i]));
	}
	const sel = window.getSelection();
	if (!highlights.length && sel && sel.rangeCount && !sel.isCollapsed) {
		const range = sel.getRangeAt(0);
		for (const li of Array.from(root.querySelectorAll(LISTITEM_SELECTOR))) {
			const texts = ownTextNodes(li);
			if (!texts.some((t) => range.intersectsNode(t))) continue;
			add(li, offsetInLine(texts, range.startContainer, range.startOffset), offsetInLine(texts, range.endContainer, range.endOffset));
		}
	}
	return acc;
}

/**
 * Ranges to draw for one line: the struck text and the marks around it.
 * @param {Element} li
 * @returns {{struck: Range[], marks: Range[]}|null}
 */
function lineRanges(li) {
	if (inCode(li)) return null;
	const nodes = ownTextNodes(li);
	// Same length as the real text, with inline code blanked out.
	const text = nodes.map((t) => (t.parentElement.closest('.lineitem-code') ? ATOM.repeat(t.length) : t.data)).join('');
	const pairs = findPairs(text);
	if (!pairs.length) return null;
	const point = (offset, atEnd) => {
		let rest = offset;
		for (const node of nodes) {
			if (atEnd ? rest <= node.length : rest < node.length) return { node, offset: rest };
			rest -= node.length;
		}
		const last = nodes[nodes.length - 1];
		return { node: last, offset: last.length };
	};
	const range = (from, to) => {
		const r = document.createRange();
		const a = point(from, false);
		const b = point(to, true);
		r.setStart(a.node, a.offset);
		r.setEnd(b.node, b.offset);
		return r;
	};
	const struck = [];
	const marks = [];
	for (const { start, end } of pairs) {
		marks.push(range(start, start + MARK.length), range(end - MARK.length, end));
		struck.push(range(start + MARK.length, end - MARK.length));
	}
	return { struck, marks };
}

const CARET_SELECTOR = '.listview-caret-self';

/** Where Thymer draws the cursor in this line, or null. @param {Element} li */
function caretX(li) {
	const box = li.getBoundingClientRect();
	for (const el of Array.from(document.querySelectorAll(CARET_SELECTOR))) {
		const r = el.getBoundingClientRect();
		const y = r.top + r.height / 2;
		if (r.height > 0 && y >= box.top && y <= box.bottom && r.left >= box.left - 2 && r.left <= box.right + 2) return { x: r.left, y };
	}
	return null;
}

/** True while the plugin itself is pressing keys. */
let pressing = false;

/** Press a key in the editor. @param {string} key */
function pressKey(key) {
	const input = document.getElementById('virtualinput-wrapper')?.shadowRoot?.getElementById('virtualinput');
	if (!input) return;
	pressing = true;
	input.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, composed: true, cancelable: true }));
	pressing = false;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Draws every struck text on screen, looking again only at the lines that change. */
class Painter {
	constructor() {
		this.registry = /** @type {any} */ (CSS).highlights;
		/** @type {Map<Element, {struck: Range[], marks: Range[]}>} */
		this.lines = new Map();
		/** @type {Set<Element>} */
		this.dirty = new Set();
		this.redrawTimer = 0;
		/** Lines known to be struck, so that a redraw never causes another one. @type {Set<string|null>} */
		this.known = new Set();
	}

	start() {
		if (!this.registry) return;
		// unicodeRange keeps the line's own font as the main one, so heights do not change.
		this.font = new FontFace(MARKS_FAMILY, Uint8Array.from(atob(MARKS_FONT), (c) => c.charCodeAt(0)), { unicodeRange: 'U+7E' });
		document.fonts.add(this.font);
		this.font.load().catch(() => {});
		this.observer = new MutationObserver((records) => this.onMutations(records));
		this.observer.observe(document.body, { childList: true, characterData: true, subtree: true });
		document.querySelectorAll(LISTITEM_SELECTOR).forEach((li) => this.dirty.add(li));
		this.paint();
	}

	stop() {
		if (this.observer) this.observer.disconnect();
		clearTimeout(this.redrawTimer);
		if (this.font) document.fonts.delete(this.font);
		for (const li of this.lines.keys()) this.unmark(li);
		if (this.registry) {
			this.registry.delete('strikethrough-text');
			this.registry.delete('strikethrough-marks');
		}
	}

	/** Give a struck line the font that hides the marks, in front of its own. */
	mark(li) {
		const span = li.querySelector(':scope > .line-div > :is(.lineitem-text, .lineitem-bold, .lineitem-italic)');
		if (!span) return;
		const guid = li.getAttribute('data-guid');
		if (!this.known.has(guid)) this.redrawEditor();
		this.known.add(guid);
		const family = getComputedStyle(span).fontFamily.replace(`"${MARKS_FAMILY}", `, '');
		li.style.setProperty(FONT_VAR, family);
		li.setAttribute(LINE_ATTR, '');
	}

	unmark(li) {
		if (li.isConnected && this.known.delete(li.getAttribute('data-guid'))) this.redrawEditor();
		li.removeAttribute(LINE_ATTR);
		li.style.removeProperty(FONT_VAR);
	}

	/**
	 * Thymer places the cursor and the selection before the marks lose their
	 * width: have it measure again, as it does when the theme changes.
	 */
	redrawEditor() {
		clearTimeout(this.redrawTimer);
		this.redrawTimer = window.setTimeout(() => {
			const nodeData = /** @type {any} */ (globalThis).g_node_data;
			for (const el of Array.from(document.querySelectorAll('listview-editor'))) {
				const data = nodeData && nodeData.get ? nodeData.get(el) : null;
				for (const editor of Object.values(data || {})) if (editor && editor.paintnext) editor.paintnext.selection = true;
			}
			document.dispatchEvent(new Event('themecsschange'));
		}, 0);
	}

	/** @param {MutationRecord[]} records */
	onMutations(records) {
		let removed = false;
		for (const rec of records) {
			const li = closestLine(rec.target);
			if (li) this.dirty.add(li);
			for (const n of Array.from(rec.addedNodes)) {
				if (n.nodeType === Node.ELEMENT_NODE) /** @type {Element} */ (n).querySelectorAll(LISTITEM_SELECTOR).forEach((x) => this.dirty.add(x));
				const own = closestLine(n);
				if (own) this.dirty.add(own);
			}
			if (rec.removedNodes.length) removed = true;
		}
		if (this.dirty.size || (removed && this.lines.size)) this.paint(); // before the browser draws: no flicker
	}

	paint() {
		let changed = false;
		for (const li of this.dirty) {
			const found = li.isConnected && (li.textContent || '').includes(MARK) ? lineRanges(li) : null;
			if (found) {
				this.lines.set(li, found);
				this.mark(li);
				changed = true;
			} else if (this.lines.delete(li)) {
				this.unmark(li);
				changed = true;
			}
		}
		this.dirty.clear();
		for (const li of Array.from(this.lines.keys())) if (!li.isConnected && this.lines.delete(li)) changed = true;
		if (!changed) return;
		const HighlightSet = /** @type {any} */ (window).Highlight;
		const all = Array.from(this.lines.values());
		this.registry.set('strikethrough-text', new HighlightSet(...all.flatMap((l) => l.struck)));
		this.registry.set('strikethrough-marks', new HighlightSet(...all.flatMap((l) => l.marks)));
	}
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

class Plugin extends AppPlugin {
	onLoad() {
		/** @type {{targets: {guid: string, start?: number, end?: number}[], at: number}|null} */
		this.stash = null;
		this.busy = false;
		/** What was just struck: pressing the keys again right away undoes exactly that. */
		this.last = null;

		this.ui.injectCSS(CSS_TEXT);
		this.painter = new Painter();
		this.painter.start();

		this.ui.addCommandPaletteCommand({
			label: 'Strikethrough',
			icon: 'strikethrough',
			onSelected: () => void this.toggle(this.recentTargets()),
		});

		this.onKey = (ev) => this.handleKey(ev);
		this.onPointer = () => (this.last = null);
		window.addEventListener('keydown', this.onKey, true);
		window.addEventListener('pointerdown', this.onPointer, true);
	}

	onUnload() {
		window.removeEventListener('keydown', this.onKey, true);
		window.removeEventListener('pointerdown', this.onPointer, true);
		if (this.painter) this.painter.stop();
	}

	/** Selected parts of lines or, with no selection, the line under the cursor. */
	readTargets() {
		const panel = this.ui.getActivePanel();
		const root = (panel && panel.getElement()) || document.body;
		const selected = Array.from(readSelection(root).values());
		// A selection that cannot be read must not turn into "the whole line".
		if (selected.length || root.querySelector(SELECTION_HIGHLIGHT_SELECTOR)) return selected;
		const li = root.querySelector(CARET_LINE_SELECTOR);
		const guid = li && li.getAttribute('data-guid');
		return guid ? [{ guid }] : [];
	}

	/** True while typing goes to a note, not to a title, a search box or a dialog. */
	inEditor() {
		const el = document.activeElement;
		return !!el && (el.id === 'virtualinput-wrapper' || !!el.closest('listview-editor, #virtualinput-wrapper'));
	}

	recentTargets() {
		// The Command Palette takes the focus: use what was selected when it was opened.
		if (this.stash && Date.now() - this.stash.at < STASH_MAX_AGE_MS) return this.stash.targets;
		return this.readTargets();
	}

	/** @param {KeyboardEvent} ev */
	handleKey(ev) {
		if (pressing || ['Control', 'Shift', 'Meta', 'Alt'].includes(ev.key)) return;
		const last = this.last;
		this.last = null;
		if (!ev.ctrlKey && !ev.metaKey) return;
		const ours = ev.code === 'KeyX' && ev.shiftKey && !ev.altKey && ev.ctrlKey !== ev.metaKey;
		let targets = [];
		try {
			if (!this.inEditor()) return;
			targets = this.readTargets();
		} catch (e) {
			return; // Never let this break typing.
		}
		this.stash = targets.length ? { targets, at: Date.now() } : null;
		if (!ours) return;
		ev.preventDefault();
		ev.stopImmediatePropagation();
		if (!ev.repeat) void this.toggle(last || targets);
	}

	/**
	 * The saved line, once it matches what is on screen. Thymer saves typing with
	 * a delay: writing over an older copy would lose the last words.
	 * @param {string} guid
	 */
	async savedLine(guid) {
		for (const deadline = Date.now() + SAVE_WAIT_MS; ; ) {
			const item = await this.data.getLineItem(guid);
			const li = findLine(guid);
			if (!item || !li) return null;
			const segments = item.segments || [];
			const saved = segments
				.filter(isText)
				.map((s) => s.text)
				.join('');
			if (normalized(saved) === normalized(shownText(li))) return { item, segments, rendered: renderedText(li) };
			if (Date.now() > deadline) return null;
			await sleep(100);
		}
	}

	/**
	 * Adding or removing the marks shifts the cursor by a couple of characters:
	 * walk it back to where it was on screen.
	 * @param {string} guid
	 * @param {{x: number, y: number}} before
	 */
	async restoreCaret(guid, before) {
		for (let i = 0; i < 5; i++) {
			await sleep(40);
			const li = findLine(guid);
			const now = li && caretX(li);
			if (!now || !this.inEditor() || Math.abs(now.y - before.y) > 4 || Math.abs(now.x - before.x) < 1) return;
			pressKey(now.x < before.x ? 'ArrowRight' : 'ArrowLeft');
		}
	}

	/**
	 * `cells` counts characters without the marks, so it stays valid when they change.
	 * @param {{guid: string, start?: number, end?: number, cells?: number[]}[]} targets
	 */
	async toggle(targets) {
		if (this.busy) return;
		this.busy = true;
		try {
			const lines = [];
			for (const t of targets) {
				const li = findLine(t.guid);
				if (li && inCode(li)) continue;
				const line = await this.savedLine(t.guid);
				if (!line) {
					this.toast('Nothing was changed', 'Thymer is still saving this line. Try again in a moment.');
					return;
				}
				const cells = toCells(line.segments);
				let range = null;
				if (t.cells) range = { start: cells[t.cells[0]].at, end: cells[t.cells[1]].at + 1 };
				else if (t.start !== undefined && t.end !== undefined)
					range = { start: toFlatOffset(line.segments, line.rendered, t.start), end: toFlatOffset(line.segments, line.rendered, t.end) };
				const visible = visibleIn(cells, range);
				if (!visible.length) continue;
				const again = range ? { guid: t.guid, cells: [cells.indexOf(visible[0]), cells.indexOf(visible[visible.length - 1])] } : { guid: t.guid };
				lines.push({ ...line, range, again, struck: visible.every((c) => c.struck) });
			}
			if (!lines.length) {
				this.toast('Nothing to strike', 'Put the cursor on a line with text, or select some text.');
				return;
			}
			const strike = !lines.every((l) => l.struck);
			const rects = Array.from(document.querySelectorAll(SELECTION_HIGHLIGHT_SELECTOR)).map((el) => el.getBoundingClientRect());
			const selected = targets.some((t) => t.start !== undefined) && rects.length > 0;
			const end = selected ? rects.reduce((p, q) => (q.bottom > p.bottom + 2 || (Math.abs(q.bottom - p.bottom) <= 2 && q.right > p.right) ? q : p)) : null;
			const caretGuid = lines[lines.length - 1].again.guid;
			const caretLine = findLine(caretGuid);
			const caret = !this.inEditor() ? null : end ? { x: end.right, y: end.top + end.height / 2 } : caretLine && caretX(caretLine);
			for (const l of lines) await l.item.setSegments(/** @type {any} */ (setStrike(l.segments, l.range, strike)));
			if (selected && this.inEditor()) pressKey('ArrowRight'); // close the selection
			if (caret) await this.restoreCaret(caretGuid, caret);
			this.last = lines.map((l) => l.again);
		} catch (e) {
			this.toast('Strikethrough: something went wrong', String((e && e.message) || e));
		} finally {
			this.busy = false;
			this.stash = null;
		}
	}

	/**
	 * @param {string} title
	 * @param {string} message
	 */
	toast(title, message) {
		this.ui.addToaster({ title, message, dismissible: true, autoDestroyTime: 4000 });
	}
}
