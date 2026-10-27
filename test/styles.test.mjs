import test from 'node:test';
import assert from 'node:assert/strict';

import { CSS, mountStyle } from '../src/client/styles.js';

// A document stub that has no querySelector at all: the previous implementation
// called it with an attribute selector containing a colon, which throws in a real
// browser, and the stub makes that failure loud instead of silent.
function fakeDocument() {
  const head = {
    children: [],
    appendChild(element) {
      this.children.push(element);
    }
  };
  return {
    head,
    createElement(tag) {
      const element = {
        tag,
        attributes: {},
        textContent: '',
        removed: false,
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        remove() {
          this.removed = true;
          head.children = head.children.filter((entry) => entry !== element);
        }
      };
      return element;
    }
  };
}

test('mounting adds one style element with a plugin attribute', () => {
  const document = fakeDocument();
  const dispose = mountStyle(document);
  assert.equal(document.head.children.length, 1);
  const element = document.head.children[0];
  assert.equal(element.tag, 'style');
  assert.equal(element.attributes['data-plugin'], 'dsh-assistants');
  assert.equal(element.textContent, CSS);
  dispose();
  assert.equal(document.head.children.length, 0);
});

test('a second mount does not add a duplicate element', () => {
  const document = fakeDocument();
  const first = mountStyle(document);
  const second = mountStyle(document);
  assert.equal(document.head.children.length, 1);
  second();
  assert.equal(document.head.children.length, 1, 'the non-owner disposer leaves it alone');
  first();
  assert.equal(document.head.children.length, 0);
});

test('details sizing belongs to the tab frame, not the textarea', () => {
  assert.match(CSS, /\.da-details[^\n]*min-height: max\(50%, 220px\)/);
  assert.match(CSS, /\.da-details[^\n]*min-width: 0/);
  assert.match(CSS, /\.da-details[^\n]*max-width: 100%/);
  assert.match(CSS, /\.da-details[^\n]*overflow: hidden/);
  assert.match(CSS, /\.da-area \{[^}]*min-height: 0/);
  assert.doesNotMatch(CSS, /\.da-area \{[^}]*min-height: 110px/);
});

test('virtual-user first row reserves 40/20/40 for name, icon and access', () => {
  assert.match(CSS, /\.da-grid--user \{ grid-template-columns: minmax\(0, 2fr\) minmax\(60px, 1fr\) minmax\(0, 2fr\);/);
  assert.match(CSS, /\.da-grid--user > \.da-field:nth-child\(3\) \{ grid-column: 1 \/ -1; \}/);
});

test('no document means no crash', () => {
  const dispose = mountStyle(undefined);
  assert.equal(typeof dispose, 'function');
  dispose();
});
