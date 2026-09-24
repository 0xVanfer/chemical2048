/**
 * Hash codec tests.
 *
 * The configuration ID has to be reversible even when the ternary stream starts with zeros,
 * has to detect a corrupted paste through its checksum, and has to refuse a stream coming from a
 * higher format version. These tests cover those three guarantees plus the payload block.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CONFIG_FORMAT_VERSION,
  CONFIG_ID_PREFIX,
  base64UrlToBytes,
  buildConfigId,
  bytesToBase64Url,
  crc32Hex,
  digitsToHex,
  hexToDigits,
  packDigits,
  parseConfigId,
  parsePayload,
  serializePayload,
  unpackDigits,
  validateDigits,
} from '../../src/core/config/codec.js';

test('CRC-32 使用标准实现', () => {
  // Standard test vectors: the empty string is 0 and "123456789" is 0xCBF43926.
  assert.equal(crc32Hex(''), '00000000');
  assert.equal(crc32Hex('123456789'), 'cbf43926');
});

test('三进制位序列能无损往返，包括前导零', () => {
  const cases = [
    [],
    [0],
    [0, 0, 0],
    [1, 0, 0, 2, 0],
    [2, 2, 2],
    [0, 1, 2, 0, 1, 2, 0, 0, 0, 1],
  ];
  for (const digits of cases) {
    const hex = digitsToHex(digits);
    const restored = hexToDigits(hex);
    assert.equal(restored.ok, true);
    assert.deepEqual(restored.digits, digits, `${digits.join('')} 应当无损还原`);
  }
});

test('空序列也能往返，起始标记位保证长度为 0', () => {
  const packed = packDigits([]);
  const restored = unpackDigits(packed);
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.digits, []);
});

test('非法三进制位被拒绝', () => {
  assert.equal(validateDigits([0, 1, 2]).ok, true);
  assert.equal(validateDigits([0, 3]).ok, false);
  assert.equal(validateDigits([-1]).ok, false);
  assert.equal(validateDigits([1.5]).ok, false);
  assert.throws(() => digitsToHex([3]), /三进制位/);
});

test('十六进制解析拒绝非法内容', () => {
  assert.equal(hexToDigits('').ok, false);
  assert.equal(hexToDigits('zz').ok, false);
  assert.equal(hexToDigits('0').ok, false, '零值缺少起始标记位');
});

test('配置 ID 结构、校验码与附加数据块', () => {
  const digits = [1, 0, 2, 1, 0, 0, 2];
  const payload = { ugc: { substances: [{ formula: 'CH4O' }] }, note: '测试' };
  const id = buildConfigId({ digits, version: CONFIG_FORMAT_VERSION, payload });
  assert.ok(id.startsWith(CONFIG_ID_PREFIX));

  const parsed = parseConfigId(id);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.version, CONFIG_FORMAT_VERSION);
  assert.equal(parsed.checksumOk, true);
  assert.deepEqual(parsed.payload, payload);
  assert.equal(parsed.payloadText.includes('CH4O'), true);
  assert.deepEqual(hexToDigits(parsed.hex).digits, digits);

  const tampered = id.replace(parsed.hex, `${parsed.hex.slice(0, -1)}${parsed.hex.endsWith('0') ? '1' : '0'}`);
  const tamperedParse = parseConfigId(tampered);
  assert.equal(tamperedParse.ok, true);
  assert.equal(tamperedParse.checksumOk, false, '篡改后的内容必须校验失败');
});

test('超长的配置 ID 在运算之前就被拒绝', () => {
  // A pasted ID is not trusted input: decoding cost grows with the square of the length, and a few
  // hundred thousand characters is enough to freeze the main thread while the page looks hung. The
  // refusal therefore has to happen before the checksum and the big integer walk, not after them.
  const hex = 'a'.repeat(30000);
  const parsed = parseConfigId(`CHO-5-${hex}-deadbeef`);
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /过长/, '要说明是长度问题，而不是含糊的格式错误');

  const digits = hexToDigits(hex);
  assert.equal(digits.ok, false);
  assert.match(digits.error, /过长/, '解析函数自己也要守住上限');

  // The extra data block is decoded in the same single pass, so it is bounded as well.
  const longPayload = serializePayload('x'.repeat(250000));
  const withPayload = parseConfigId(`CHO-5-1-00000000-${longPayload}`);
  assert.equal(withPayload.ok, false);
  assert.match(withPayload.error, /过长/);
});

test('配置 ID 的错误输入被明确拒绝', () => {
  assert.equal(parseConfigId('').ok, false);
  assert.equal(parseConfigId('XXX-1-ff-00000000').ok, false);
  assert.equal(parseConfigId('CHO-').ok, false);
  assert.equal(parseConfigId('CHO-abc-ff-00000000').error.includes('版本'), true);
});

test('URL 安全 Base64 与文本负载互通', () => {
  const texts = ['', 'a', 'ab', 'abc', '中文与 emoji 🧪', JSON.stringify({ a: [1, 2, 3] })];
  for (const text of texts) {
    const bytes = new TextEncoder().encode(text);
    const encoded = bytesToBase64Url(bytes);
    const decoded = new TextDecoder().decode(base64UrlToBytes(encoded));
    assert.equal(decoded, text);
  }
  assert.equal(base64UrlToBytes('!'), null);
});

test('负载序列化与解析', () => {
  assert.equal(serializePayload(null), '');
  assert.equal(serializePayload(''), '');
  const segment = serializePayload({ hello: '世界' });
  const parsed = parsePayload(segment);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.value, { hello: '世界' });
  const broken = parsePayload('!!!!');
  assert.equal(broken.ok, false);
});
