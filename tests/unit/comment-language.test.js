/**
 * Comment language test.
 *
 * The project requires every comment in code to be written in English; interface text, assertion
 * messages, `echo` output, configuration files, documentation and page markup stay in Chinese.
 *
 * This used to be verified with a shell `grep`, and that verification silently stopped working: BSD
 * grep in extended-regex mode does not match multibyte characters in this environment, so a pattern
 * looking for Han characters in comments reported zero hits while the very line it was looking for
 * was still in the file. The scan therefore runs in Node, where `\p{Script=Han}` behaves, and it
 * lives behind a test so it cannot quietly turn back into a no-op — the first case below is the
 * positive control that guards exactly that failure mode.
 *
 * A naive pattern match is not enough either. A line that holds a URL whose host is not ASCII has Han
 * characters *and* slashes; a regular expression literal that matches an interface word has Han
 * characters inside slashes; a route string starts with the same character a shell comment does.
 * Only a scan that knows where the literals are can tell a comment from code, so the file is
 * tokenised into code, string, regular expression and comment regions, and only comment regions are
 * inspected. Shell scripts are simple enough to get a line based rule of their own, documented below.
 */

import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';

const PROJECT_ROOT = resolve(new URL('../..', import.meta.url).pathname);

/** Directories whose code files must carry English comments only. */
const SCANNED_DIRECTORIES = Object.freeze(['src', 'tests', 'scripts']);

/** Files outside those directories that also have to comply. */
const SCANNED_FILES = Object.freeze(['run.sh']);

/** Extensions handled by the tokeniser. */
const LITERAL_AWARE_EXTENSIONS = Object.freeze(['.js', '.mjs', '.css']);

/** A Han character anywhere in a comment. */
const HAN = /\p{Script=Han}/u;

/** Characters after which a slash opens a regular expression literal rather than dividing. */
const REGEX_PRECEDING = new Set([...'(,=:[!&|?{};+-*%^~<>']);

/**
 * Recursively collect files with a scanned extension.
 *
 * @param {string} directory Directory to walk.
 * @returns {Promise<string[]>} Absolute file paths, sorted.
 */
async function collect(directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await collect(full));
    else if (LITERAL_AWARE_EXTENSIONS.includes(full.slice(full.lastIndexOf('.'))) || full.endsWith('.sh')) {
      found.push(full);
    }
  }
  return found.sort();
}

/**
 * Extract every comment from a JavaScript-like source file.
 *
 * Template literals are treated as opaque. In this project they hold page expressions passed to the
 * browser, which are data from the perspective of the file that contains them.
 *
 * @param {string} source File content.
 * @returns {string[]} Comment bodies, without the markers.
 */
export function extractComments(source) {
  const comments = [];
  let state = 'code';
  let buffer = '';
  let index = 0;
  // The last character that was real code, used to tell a regular expression from a division.
  let lastCode = '';

  const flush = () => {
    comments.push(buffer);
    buffer = '';
  };

  while (index < source.length) {
    const character = source[index];
    const next = source[index + 1];

    if (state === 'line-comment') {
      if (character === '\n') { flush(); state = 'code'; } else buffer += character;
      index += 1;
      continue;
    }
    if (state === 'block-comment') {
      if (character === '*' && next === '/') { flush(); state = 'code'; index += 2; continue; }
      buffer += character;
      index += 1;
      continue;
    }
    if (state === 'single' || state === 'double') {
      if (character === '\\') { index += 2; continue; }
      if ((state === 'single' && character === '\'') || (state === 'double' && character === '"')) state = 'code';
      index += 1;
      continue;
    }
    if (state === 'template') {
      if (character === '\\') { index += 2; continue; }
      if (character === '`') state = 'code';
      index += 1;
      continue;
    }
    if (state === 'regex') {
      if (character === '\\') { index += 2; continue; }
      if (character === '/') { state = 'code'; lastCode = '/'; }
      index += 1;
      continue;
    }

    // Code.
    if (character === '/' && next === '/') { state = 'line-comment'; index += 2; continue; }
    if (character === '/' && next === '*') { state = 'block-comment'; index += 2; continue; }
    if (character === '\'') { state = 'single'; index += 1; continue; }
    if (character === '"') { state = 'double'; index += 1; continue; }
    if (character === '`') { state = 'template'; index += 1; continue; }
    if (character === '/' && (lastCode === '' || REGEX_PRECEDING.has(lastCode))) {
      state = 'regex';
      index += 1;
      continue;
    }
    if (!/\s/.test(character)) lastCode = character;
    index += 1;
  }
  if (state === 'line-comment' || state === 'block-comment') flush();
  return comments;
}

/**
 * Extract every comment from a shell script.
 *
 * A hash at the start of a line, or preceded by whitespace, opens a comment; quotes are tracked within
 * the line so that a hash inside a message is not mistaken for one. Shell scripts in this project have
 * no multi-line strings, so a line based scan is sufficient.
 *
 * @param {string} source File content.
 * @returns {string[]} Comment bodies, without the marker.
 */
export function extractShellComments(source) {
  const comments = [];
  for (const line of source.split('\n')) {
    let quote = '';
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (quote) {
        if (character === '\\') { index += 1; continue; }
        if (character === quote) quote = '';
        continue;
      }
      if (character === '\'' || character === '"') { quote = character; continue; }
      if (character === '#') {
        if (index === 0 || /\s/.test(line[index - 1])) comments.push(line.slice(index + 1));
        break;
      }
    }
  }
  return comments;
}

test('扫描器必须能发现中文注释', () => {
  // The positive control. The shell version of this check failed silently because its pattern stopped
  // matching multibyte characters; without this case the same regression would make the scan below
  // pass while looking at nothing.
  const source = [
    '/**',
    ' * 这是中文注释',
    ' */',
    'const value = 1; // 行尾中文注释',
    'const other = 2;',
    '',
  ].join('\n');
  const hits = extractComments(source).filter((text) => HAN.test(text));
  assert.equal(hits.length, 2, `应当恰好报告两处，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].includes('这是中文注释'), '块注释里的中文必须被发现');
  assert.ok(hits[1].includes('行尾中文注释'), '行尾注释里的中文必须被发现');

  const shell = ['#!/bin/bash', '# 这是中文注释', 'echo "有 # 号但无障碍"', 'value=1  # 行尾中文', ''].join('\n');
  const shellHits = extractShellComments(shell).filter((text) => HAN.test(text));
  assert.equal(shellHits.length, 2, `shell 里应当恰好报告两处，实际 ${JSON.stringify(shellHits)}`);
  assert.ok(shellHits[0].includes('这是中文注释'));
  assert.ok(shellHits[1].includes('行尾中文'));
});

test('扫描器必须放过字符串与正则字面量里的中文', () => {
  const source = [
    "const url = 'https://例子.com';",
    "const route = '#/play/中文';",
    'const pattern = /原子/;',
    'if (/^剩 [123] 步$/.test(text)) report();',
    'const escaped = /src\\/ui\\//;',
    'const template = `步数 ${value} 中文`;',
    '',
  ].join('\n');
  assert.deepEqual(extractComments(source).filter((text) => HAN.test(text)), []);
});

test('扫描器必须放过 URL 与路由里的斜杠', () => {
  const source = [
    "const url = 'https://example.com/中文';",
    "const route = '#/play/中文';",
    'const ratio = total / count; // 中文注释在这里',
    '',
  ].join('\n');
  assert.deepEqual(
    extractComments(source).filter((text) => HAN.test(text)),
    [' 中文注释在这里'],
    '只有真正的行尾注释应当被报告',
  );
});

test('代码文件的注释全部为英文', async () => {
  const files = [];
  for (const directory of SCANNED_DIRECTORIES) files.push(...await collect(join(PROJECT_ROOT, directory)));
  for (const file of SCANNED_FILES) files.push(join(PROJECT_ROOT, file));

  const problems = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const comments = file.endsWith('.sh') ? extractShellComments(source) : extractComments(source);
    for (const comment of comments) {
      if (HAN.test(comment)) problems.push(`${relative(PROJECT_ROOT, file)}  ${comment.trim()}`);
    }
  }
  assert.deepEqual(problems, [], `以下注释不是英文：\n${problems.join('\n')}`);
});

test('界面文案与断言消息不受这条规则约束', async () => {
  // The rule is about comments, not about the text the interface shows. A file whose only Han
  // characters live in string literals must pass, while a file that keeps Chinese test names and
  // assertion messages must still have no Chinese in its comments.
  const plain = await readFile(join(PROJECT_ROOT, 'src/ui/layout.js'), 'utf8');
  assert.equal(HAN.test(plain), false, 'src/ui/layout.js 不应含中文');
  const flow = await readFile(join(PROJECT_ROOT, 'tests/flow/ui-boot.test.js'), 'utf8');
  assert.equal(HAN.test(flow), true, '流程测试里应当保留中文测试名与断言消息');
  assert.deepEqual(extractComments(flow).filter((text) => HAN.test(text)), [], '但它不得在注释里出现中文');
});
