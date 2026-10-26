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

test('no document means no crash', () => {
  const dispose = mountStyle(undefined);
  assert.equal(typeof dispose, 'function');
  dispose();
});
