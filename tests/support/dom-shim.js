/**
 * Minimal DOM shim for browser free flow tests.
 *
 * The frontend layer is written against a small slice of the DOM: element creation, class and
 * style manipulation, child management, simple event dispatch, timers and local storage. This
 * shim implements exactly that slice so the real application module can boot inside Node and be
 * driven like a user would: pressing keys, clicking toolbar buttons and changing form controls.
 *
 * It is intentionally not a general purpose DOM implementation: anything the application does
 * not use is missing, which keeps the shim small and keeps the tests honest about what the
 * interface actually touches.
 */

/**
 * Reject class tokens the real DOMTokenList would reject.
 *
 * A real browser throws on `classList.add('formula small')` because a token may not contain a
 * space. Accepting it here would hide a bug that only appears in the browser: the whole render
 * aborts and tiles silently stop updating. The shim therefore throws as well.
 *
 * @param {unknown[]} tokens Class tokens.
 * @returns {void}
 */
function assertValidTokens(tokens) {
  for (const token of tokens) {
    if (/\s/.test(String(token))) {
      throw new Error(`Failed to execute 'add' on 'DOMTokenList': 类名不得包含空格：${token}`);
    }
  }
}

/** Element node stub. */
class StubElement {  /**
   * @param {string} tag Tag name.
   */
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.childNodes = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.textContent = '';
    this.value = '';
    this.hidden = false;
    this.title = '';
    this.disabled = false;
    this.isConnected = false;
    this.selectedIndex = 0;
    const self = this;
    this.style = new Proxy({
      setProperty(name, value) {
        self.styleValues[name] = value;
      },
      getPropertyValue(name) {
        return self.styleValues[name] ?? '';
      },
      removeProperty(name) {
        delete self.styleValues[name];
      },
      animationPlayState: 'running',
      animationDuration: '',
    }, {
      get(target, key) {
        if (key in target) return target[key];
        return self.styleValues[key] ?? '';
      },
      set(target, key, value) {
        if (key in target) target[key] = value;
        else self.styleValues[key] = value;
        return true;
      },
    });
    this.styleValues = {};
    this.classList = {
      add: (...names) => {
        assertValidTokens(names);
        const set = new Set(String(this.className ?? '').split(/\s+/).filter(Boolean));
        names.forEach((name) => set.add(name));
        this.className = [...set].join(' ');
      },
      remove: (...names) => {
        assertValidTokens(names);
        const set = new Set(String(this.className ?? '').split(/\s+/).filter(Boolean));
        names.forEach((name) => set.delete(name));
        this.className = [...set].join(' ');
      },
      contains: (name) => String(this.className ?? '').split(/\s+/).includes(name),
      toggle: (name, force) => {
        const has = this.classList.contains(name);
        const shouldHave = force === undefined ? !has : Boolean(force);
        if (shouldHave) this.classList.add(name);
        else this.classList.remove(name);
        return shouldHave;
      },
    };
  }

  /** @returns {string} Class name text. */
  get classNameValue() {
    return this.className ?? '';
  }

  set className(value) {
    this._className = String(value ?? '');
  }

  get className() {
    return this._className ?? '';
  }

  /**
   * Text of the node and everything below it, the way the DOM defines it.
   *
   * A control whose label sits in a child span (an icon followed by text, which is how the shell and
   * the pages build buttons) has no text of its own. Reading only the own text would report such a
   * button as unlabelled and make the flow tests disagree with a real browser, so the subtree is
   * concatenated here exactly as `Node.textContent` does.
   *
   * @returns {string} Concatenated text.
   */
  get textContent() {
    return [this._text ?? '', ...this.children.map((child) => child.textContent)].join('');
  }

  set textContent(value) {
    // Setting the text replaces the children, as it does in the DOM.
    for (const child of this.children) child.isConnected = false;
    this.children = [];
    this._text = String(value ?? '');
  }

  /** @returns {number} Child count. */
  get childElementCount() {
    return this.children.length;
  }

  /** @returns {StubElement|null} First child element. */
  get firstElementChild() {
    return this.children[0] ?? null;
  }

  /** @returns {StubElement|null} Last child element. */
  get lastElementChild() {
    return this.children[this.children.length - 1] ?? null;
  }

  /** @returns {string} Concatenated text of the subtree, one line per child. */
  get innerText() {
    return this.collectText();
  }

  /**
   * Collect text of the subtree with a line break between children.
   *
   * The application's tests read a subtree the way a player sees it, line by line, so this keeps the
   * separators that `textContent` deliberately leaves out.
   *
   * @returns {string} Text with newlines between children.
   */
  collectText() {
    const own = this._text ?? '';
    const inner = this.children.map((child) => child.collectText()).join('\n');
    return [own, inner].filter(Boolean).join('\n');
  }

  /**
   * Append a child.
   *
   * @param {...StubElement} nodes Nodes.
   * @returns {void}
   */
  append(...nodes) {
    for (const node of nodes) this.appendChild(node);
  }

  /**
   * Append a child.
   *
   * @param {StubElement} node Node.
   * @returns {StubElement} The appended node.
   */
  appendChild(node) {
    this.children.push(node);
    node.parentElement = this;
    node.isConnected = true;
    return node;
  }

  /**
   * Replace all children.
   *
   * @param {...StubElement} nodes Nodes.
   * @returns {void}
   */
  replaceChildren(...nodes) {
    for (const child of this.children) child.isConnected = false;
    this.children = [];
    this.append(...nodes.filter(Boolean));
  }

  /**
   * Remove a child.
   *
   * @param {StubElement} node Node.
   * @returns {void}
   */
  removeChild(node) {
    this.children = this.children.filter((child) => child !== node);
    node.isConnected = false;
  }

  /** Detach from the parent. */
  remove() {
    this.parentElement?.removeChild(this);
    this.isConnected = false;
  }

  /**
   * Check whether a node is inside this subtree.
   *
   * @param {StubElement} node Candidate node.
   * @returns {boolean} True when the node is a descendant.
   */
  contains(node) {
    for (const child of this.children) {
      if (child === node || child.contains(node)) return true;
    }
    return false;
  }

  /**
   * Set an attribute.
   *
   * @param {string} name Attribute name.
   * @param {unknown} value Attribute value.
   * @returns {void}
   */
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  /**
   * Read an attribute.
   *
   * @param {string} name Attribute name.
   * @returns {string|null} Attribute value.
   */
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  /**
   * Register an event listener.
   *
   * @param {string} type Event type.
   * @param {(event: object) => void} handler Handler.
   * @returns {void}
   */
  addEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  /**
   * Remove an event listener.
   *
   * @param {string} type Event type.
   * @param {(event: object) => void} handler Handler.
   * @returns {void}
   */
  removeEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, list.filter((entry) => entry !== handler));
  }

  /**
   * Dispatch an event to the registered listeners.
   *
   * @param {object} event Event object with at least a type.
   * @returns {void}
   */
  dispatch(event) {
    const prepared = { target: this, preventDefault() {}, stopPropagation() {}, ...event };
    for (const handler of this.listeners.get(prepared.type) ?? []) handler(prepared);
  }

  /**
   * Simulate a user click.
   *
   * @returns {void}
   */
  click() {
    this.dispatch({ type: 'click' });
  }

  /**
   * Focus, used by dialogs.
   *
   * @returns {void}
   */
  focus() {
    this.focused = true;
  }

  /**
   * Geometry placeholder.
   *
   * @returns {{ width: number, height: number, top: number, left: number }} Box.
   */
  getBoundingClientRect() {
    return { width: 640, height: 480, top: 0, left: 0, right: 640, bottom: 480 };
  }

  /**
   * Query descendants with the subset of CSS selectors the application and the tests use:
   * tag names, single class names and descendant combinators.
   *
   * @param {string} selector Selector text.
   * @returns {StubElement[]} Matches in document order.
   */
  querySelectorAll(selector) {
    const parts = String(selector).trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return [];
    let scope = [this];
    for (const part of parts) {
      const next = [];
      for (const node of scope) collectMatches(node, part, next);
      scope = next;
    }
    return scope;
  }

  /**
   * First match of querySelectorAll.
   *
   * @param {string} selector Selector.
   * @returns {StubElement|null} Match or null.
   */
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/**
 * Check one compound selector part against a node.
 *
 * @param {StubElement} node Candidate node.
 * @param {string} part Selector part such as "tr" or "table.grid".
 * @returns {boolean} True when the node matches.
 */
function matchesPart(node, part) {
  const [tag, className] = part.includes('.') ? part.split('.') : [part, null];
  if (tag && tag !== '*' && node.tagName !== tag.toUpperCase()) return false;
  if (className && !String(node.className ?? '').split(/\s+/).includes(className)) return false;
  return true;
}

/**
 * Collect matching descendants of a node.
 *
 * @param {StubElement} root Root node.
 * @param {string} part Selector part.
 * @param {StubElement[]} output Collector.
 * @returns {void}
 */
function collectMatches(root, part, output) {
  for (const child of root.children) {
    if (matchesPart(child, part)) output.push(child);
    collectMatches(child, part, output);
  }
}

/**
 * Create a fake window, document and local storage and install them as globals.
 *
 * @returns {{ window: object, document: object, restore: () => void, errors: Error[] }} Environment.
 */
export function installDomShim() {
  const previous = new Map();
  const store = new Map();
  const errors = [];

  const byId = new Map();
  const document = {
    body: new StubElement('body'),
    documentElement: new StubElement('html'),
    createElement: (tag) => new StubElement(tag),
    createTextNode: (text) => {
      const node = new StubElement('#text');
      node.textContent = String(text);
      return node;
    },
    getElementById(id) {
      if (!byId.has(id)) {
        const node = new StubElement(id === 'board' || id === 'toolbar' ? 'div' : 'div');
        node.id = id;
        node.isConnected = true;
        byId.set(id, node);
      }
      return byId.get(id);
    },
    querySelectorAll(selector) {
      if (selector === '.modal') return byId.get('modal-root')?.querySelectorAll('.modal') ?? [];
      return [];
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    },
    addEventListener() {},
    removeEventListener() {},
  };

  const timers = new Set();
  const window = {
    innerHeight: 900,
    innerWidth: 1600,
    devicePixelRatio: 1,
    listeners: new Map(),
    addEventListener(type, handler) {
      const list = window.listeners.get(type) ?? [];
      list.push(handler);
      window.listeners.set(type, list);
    },
    removeEventListener(type, handler) {
      const list = window.listeners.get(type) ?? [];
      window.listeners.set(type, list.filter((entry) => entry !== handler));
    },
    dispatch(type, event) {
      const prepared = { preventDefault() {}, stopPropagation() {}, ...event, type };
      for (const handler of window.listeners.get(type) ?? []) handler(prepared);
    },
    setTimeout(handler, delay) {
      const id = setTimeout(handler, delay);
      timers.add(id);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
      clearTimeout(id);
    },
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
      clear: () => store.clear(),
      key: (index) => [...store.keys()][index] ?? null,
      get length() {
        return store.size;
      },
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    location: { href: 'http://127.0.0.1/', search: '' },
    prompt: () => null,
    confirm: () => false,
  };

  const install = (name, value) => {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  install('window', window);
  install('document', document);
  install('navigator', { clipboard: { writeText: async () => {} }, userAgent: 'dom-shim' });
  install('HTMLElement', StubElement);
  install('requestAnimationFrame', (handler) => window.setTimeout(handler, 16));

  return {
    window,
    document,
    byId,
    errors,
    /**
     * Restore the previous globals and clear pending timers.
     *
     * @returns {void}
     */
    restore() {
      for (const id of timers) clearTimeout(id);
      for (const [name, descriptor] of previous.entries()) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    },
  };
}

export { StubElement };
