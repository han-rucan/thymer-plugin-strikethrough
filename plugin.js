/**
 * Strikethrough — global Thymer plugin.
 *
 * Ctrl/Cmd+Shift+X (or the Command Palette command "Strikethrough") strikes
 * through the selection, or, with nothing selected, the whole line under the
 * cursor. The same command again removes it. Lines keep their type, so a struck
 * bullet never becomes a task.
 *
 * Thymer has no strikethrough format. Its editor does support an `underline`
 * format that no menu or key uses: this plugin applies that one, and injects CSS
 * that draws the line through the text instead of under it.
 *
 * WARNING: never write struck lines with the SDK. `lineItem.setSegments()`
 * silently drops `underline` segments, which deletes the text. That is why this
 * plugin calls the editor's own formatting function (the one behind Bold)
 * instead. That function is internal and its name changes with every Thymer
 * build, so it is recognised by its shape; if it cannot be recognised with
 * certainty, the plugin does nothing and says so.
 */

const FORMAT = 'underline';

// Thymer's icon font has no strikethrough glyph, so the plugin draws Tabler's
// (MIT, https://tabler.io/icons/icon/strikethrough) as a mask in the text colour.
// `content` must not be empty, or Thymer shows the plugin's initial instead.
const ICON_SVG =
	"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>" +
	"<path d='M5 12h14'/><path d='M16 6.5a4 2 0 0 0 -4 -1.5h-1a3.5 3.5 0 0 0 0 7h2a3.5 3.5 0 0 1 0 7h-1.5a4 2 0 0 1 -4 -1.5'/></svg>";

const CSS_TEXT = `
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
.listitem .line-div .lineitem-underline {
	text-decoration: line-through;
	text-decoration-thickness: 1.5px;
	opacity: .65;
}`;

/**
 * Name of the editor's "toggle this format" method. Bold, italic, code and
 * underline are each a one-line wrapper around it:
 *   Us(e){this.ur(e,BOLD),e.preventDefault()}
 * @param {any} handler  the editor's action handler
 * @returns {string|null} null unless exactly one method has 3+ such wrappers
 */
function findFormatMethod(handler) {
	const wrapper = /^[\w$]+\(([\w$]+)\)\{this\.([\w$]+)\(\1,[\w$]+\),\1\.preventDefault\(\);?\}$/;
	/** @type {Map<string, number>} */
	const uses = new Map();
	const proto = Object.getPrototypeOf(handler);
	for (const name of Object.getOwnPropertyNames(proto)) {
		const value = Object.getOwnPropertyDescriptor(proto, name)?.value;
		if (typeof value !== 'function') continue;
		const m = Function.prototype.toString.call(value).match(wrapper);
		if (m) uses.set(m[2], (uses.get(m[2]) || 0) + 1);
	}
	const found = Array.from(uses).filter(([name, n]) => n >= 3 && typeof handler[name] === 'function');
	return found.length === 1 ? found[0][0] : null;
}

/**
 * The editor object behind a <listview-editor> element.
 * @param {Element} el
 */
function editorOf(el) {
	const nodeData = /** @type {any} */ (globalThis).g_node_data;
	const data = nodeData && typeof nodeData.get === 'function' ? nodeData.get(el) : null;
	if (!data) return null;
	return Object.values(data).find((v) => v && v.action_handler && typeof v.hasFocus === 'function') || null;
}

/**
 * Send a key to the editor's hidden input, as if it had been pressed.
 * @param {string} key
 * @param {string} code
 * @param {KeyboardEventInit} [mods]
 */
function pressKey(key, code, mods = {}) {
	const input = document.getElementById('virtualinput-wrapper')?.shadowRoot?.getElementById('virtualinput');
	if (!input) return;
	input.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, composed: true, cancelable: true, ...mods }));
}

/**
 * True when the selection covers text of exactly one line.
 * @param {any} editor
 */
function selectsOneLine(editor) {
	const range = editor.selection && editor.selection._range;
	if (!range || !range.first_pos || !range.last_pos || editor.selection.isCollapsed()) return false;
	return range.first_pos.list_item === range.last_pos.list_item;
}

class Plugin extends AppPlugin {
	onLoad() {
		/** The editor that last had the cursor: the Command Palette takes focus away. */
		this.lastEditor = null;

		this.ui.injectCSS(CSS_TEXT);
		this.ui.addCommandPaletteCommand({
			label: 'Strikethrough',
			icon: 'strikethrough',
			onSelected: () => this.toggle(this.focusedEditor() || this.lastEditor),
		});

		this.onKey = (ev) => this.handleKey(ev);
		window.addEventListener('keydown', this.onKey, true);
	}

	onUnload() {
		window.removeEventListener('keydown', this.onKey, true);
	}

	focusedEditor() {
		for (const el of Array.from(document.querySelectorAll('listview-editor'))) {
			const editor = editorOf(el);
			if (editor && editor.hasFocus()) return editor;
		}
		return null;
	}

	/** @param {KeyboardEvent} ev */
	handleKey(ev) {
		if (!ev.ctrlKey && !ev.metaKey) return;
		let editor = null;
		try {
			editor = this.focusedEditor();
		} catch (e) {
			return; // Never let this break typing.
		}
		if (!editor) return;
		this.lastEditor = editor;
		if (ev.code !== 'KeyX' || !ev.shiftKey || ev.altKey || ev.ctrlKey === ev.metaKey) return;
		ev.preventDefault();
		ev.stopImmediatePropagation();
		if (!ev.repeat) this.toggle(editor);
	}

	/** @param {any} editor */
	toggle(editor) {
		if (!editor || (typeof editor.isDestroyed === 'function' && editor.isDestroyed())) {
			this.toast('Nothing to strike', 'Select some text in a page first.');
			return;
		}
		const handler = editor.action_handler;
		const method = findFormatMethod(handler);
		if (!method) {
			this.toast('Strikethrough is not available', 'This version of Thymer changed its editor. Nothing was modified.');
			return;
		}
		try {
			const wholeLine = editor.selection.isCollapsed();
			if (wholeLine) {
				// Thymer's own Select All takes just the line the first time it is pressed.
				const mac = /Mac|iPhone|iPad/.test(navigator.platform);
				if (editor.hasFocus()) pressKey('a', 'KeyA', mac ? { metaKey: true } : { ctrlKey: true });
				if (!selectsOneLine(editor)) {
					if (!editor.selection.isCollapsed()) pressKey('ArrowLeft', 'ArrowLeft');
					this.toast('Nothing to strike', 'Put the cursor on a line with text, or select some text.');
					return;
				}
			}
			editor.undoHandler?.newUndoChunk?.();
			handler[method](null, FORMAT);
			if (wholeLine) pressKey('ArrowRight', 'ArrowRight'); // drop the selection, cursor at the end
		} catch (e) {
			this.toast('Strikethrough: something went wrong', String((e && e.message) || e));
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
