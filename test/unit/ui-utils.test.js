import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { showError } from '../../js/ui-utils.js';

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.listeners = {};
        this.style = {};
        this.textContent = '';
    }

    append(...children) {
        this.children.push(...children);
    }

    replaceChildren(...children) {
        this.children = [...children];
    }

    addEventListener(type, listener) {
        this.listeners[type] = listener;
    }
}

afterEach(() => {
    delete globalThis.document;
});

test('showError renders untrusted messages as text and keeps the dismiss action', () => {
    const loading = new FakeElement('div');
    globalThis.document = {
        getElementById: (id) => id === 'loading' ? loading : null,
        createElement: (tagName) => new FakeElement(tagName),
    };

    const untrustedMessage = '<img src=x onerror=alert(1)>\nSecond line';
    showError(untrustedMessage);

    assert.equal(loading.style.display, 'block');
    assert.equal(loading.children.length, 1);
    const [title, message, dismissButton] = loading.children[0].children;
    assert.equal(title.textContent, '⚠️ Error');
    assert.equal(message.textContent, untrustedMessage);
    assert.deepEqual(
        loading.children[0].children.map((child) => child.tagName),
        ['H3', 'P', 'BUTTON'],
    );

    dismissButton.listeners.click();
    assert.equal(loading.style.display, 'none');
});
