// Tests for the pure logic in plugin.js. Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8');
const t = new Function('AppPlugin', `${src}\nreturn { findPairs, toCells, visibleIn, setStrike, toFlatOffset };`)(class {});

const T = (text) => ({ type: 'text', text });
const B = (text) => ({ type: 'bold', text });
const toggle = (segs, range = null) => t.setStrike(segs, range, !t.visibleIn(t.toCells(segs), range).every((c) => c.struck));
const pairs = (s) => t.findPairs(s).map((p) => s.slice(p.start, p.end));

test('pairs follow Markdown', () => {
	assert.deepEqual(pairs('a ~~b c~~ d ~~e~~'), ['~~b c~~', '~~e~~']);
	for (const s of ['~~ a~~', '~~a ~~', '~~~a~~~', '~~a', '~~~~', '~a~', '']) assert.deepEqual(pairs(s), [], s);
});

test('a whole line toggles on and off', () => {
	assert.deepEqual(toggle([T('Profumo')]), [T('~~Profumo~~')]);
	assert.deepEqual(toggle([T('~~Profumo~~')]), [T('Profumo')]);
});

test('part of a line, and unstriking the middle of a struck text', () => {
	assert.deepEqual(toggle([T('uno due tre')], { start: 4, end: 7 }), [T('uno ~~due~~ tre')]);
	assert.deepEqual(toggle([T('uno ~~due~~ tre')], { start: 4, end: 11 }), [T('uno due tre')]);
	assert.deepEqual(toggle([T('~~uno due tre~~')], { start: 6, end: 9 }), [T('~~uno~~ due ~~tre~~')]);
});

test('spaces at the ends stay outside the marks', () => {
	assert.deepEqual(toggle([T('uno due tre')], { start: 3, end: 8 }), [T('uno ~~due~~ tre')]);
	assert.deepEqual(toggle([T(' uno ')]), [T(' ~~uno~~ ')]);
});

test('a partly struck line becomes one struck text', () => {
	assert.deepEqual(toggle([T('a ~~b~~ c')]), [T('~~a b c~~')]);
});

test('bold survives both ways', () => {
	const on = toggle([T('a '), B('b'), T(' c')]);
	assert.deepEqual(on, [T('~~a '), B('b'), T(' c~~')]);
	assert.deepEqual(toggle(on), [T('a '), B('b'), T(' c')]);
	assert.deepEqual(toggle([B('b')]), [T('~~'), B('b'), T('~~')]);
});

test('links, references and code are kept as they are', () => {
	const ref = { type: 'ref', text: { guid: 'X' } };
	const code = { type: 'code', text: 'a ~~b~~' };
	const on = toggle([ref, T(' e '), code]);
	assert.deepEqual(on, [T('~~'), ref, T(' e '), code, T('~~')]);
	assert.deepEqual(toggle(on), [ref, T(' e '), code]);
});

test('version 1 text is struck, and is never lost', () => {
	const old = [T('a '), { type: 'underline', text: 'b' }];
	assert.deepEqual(t.setStrike(old, { start: 0, end: 0 }, true), [T('a ~~b~~')]);
	assert.deepEqual(toggle([{ type: 'underline', text: 'b' }]), [T('b')]);
});

test('selection offsets skip bullets and reference names', () => {
	const segs = [T('vedi '), { type: 'ref', text: { guid: 'X' } }, T(' qui')];
	const rendered = '•vedi Pagina qui';
	assert.equal(t.toFlatOffset(segs, rendered, 0), 0);
	assert.equal(t.toFlatOffset(segs, rendered, 3), 2);
	assert.equal(t.toFlatOffset(segs, rendered, 13), 7);
	assert.equal(t.toFlatOffset(segs, rendered, 16), 10);
});

test('random toggles never change the visible text', () => {
	let seed = 7;
	const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
	for (let k = 0; k < 3000; k++) {
		let segs = Array.from({ length: 1 + rnd(3) }, () => (rnd(3) ? T : B)(Array.from({ length: 1 + rnd(6) }, () => 'ab '[rnd(3)]).join('')));
		const plain = segs.map((s) => s.text).join('');
		for (let i = 0; i < 4; i++) {
			const len = segs.map((s) => s.text).join('').length;
			const a = rnd(len + 1);
			segs = toggle(segs, { start: a, end: a + rnd(len + 1 - a) });
			assert.equal(segs.map((s) => s.text).join('').replaceAll('~~', ''), plain);
			assert.equal(t.toCells(segs).map((c) => c.ch).join(''), plain);
		}
	}
});
