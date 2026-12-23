// Tests for how plugin.js finds the editor's formatting function. Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8');
const { findFormatMethod } = new Function('AppPlugin', `${src}\nreturn { findFormatMethod };`)(class {});
// Built from strings: the function is recognised by its minified source.
const handler = (body) => new (new Function('B', 'I', 'C', `return class{${body}}`)('b', 'i', 'c'))();

const BOLD = 'Us(e){this.ur(e,B),e.preventDefault()}';
const ITALIC = 'Ws(e){this.ur(e,I),e.preventDefault()}';
const CODE = 'Pn(e){this.ur(e,C),e.preventDefault()}';

test('finds the method shared by bold, italic and code', () => {
	assert.equal(findFormatMethod(handler(`ur(e,t){}${BOLD}${ITALIC}${CODE}`)), 'ur');
});

test('gives up when there are too few wrappers', () => {
	assert.equal(findFormatMethod(handler(`ur(e,t){}${BOLD}${ITALIC}`)), null);
});

test('gives up when two methods look alike', () => {
	const others = [1, 2, 3].map((n) => `z${n}(e){this.other(e,B),e.preventDefault()}`).join('');
	assert.equal(findFormatMethod(handler(`ur(e,t){}other(e,t){}${BOLD}${ITALIC}${CODE}${others}`)), null);
});
