/**
 * Configuration hash codec.
 *
 * A configuration is a sequence of ternary digits. The sequence is packed into one big
 * integer and rendered as a hexadecimal string, prefixed with the marker `CHO-`, which
 * yields the configuration ID. A leading sentinel digit is prepended before packing so
 * that a payload starting with zero digits keeps its exact length after a round trip:
 * without the sentinel the integer representation would drop leading zeros and decoding
 * could not restore the original digit sequence.
 *
 * The textual layout is:
 *
 *     CHO-<version>-<hexDigits>-<crc32>[-<payload>]
 *
 * `crc32` is a checksum of the version and the hex digits, so a corrupted paste is
 * detected instead of silently producing a wrong configuration. The optional trailing
 * segment carries a URL safe base 64 block, used for extra data that does not belong to
 * the ternary stream.
 */

/** Marker every configuration ID starts with. */
export const CONFIG_ID_PREFIX = 'CHO-';

/**
 * Configuration format version understood by this build.
 *
 * The registry layout is the format, so a version is raised whenever an entry is added, removed or
 * reordered — the digit stream of an older configuration would otherwise be read with the wrong field
 * boundaries. Version 4 dropped the board row and column entries: every configuration now plays on the
 * same four by four grid, and the two digits those entries occupied are gone. Version 5 dropped seven
 * entries that configured nothing: an atom conservation strength, a reachability analysis switch, a
 * hint switch, a debug panel switch, an export format, and the two UGC allowances for experimental
 * statuses and extra elements. Each of them was stored and shown in the settings while no part of the
 * game read it, so a configuration could claim a behaviour the game did not have. The hint switch is
 * the clearest case: whether a hint has been put away is a preference of this machine, kept apart from
 * the configuration on purpose.
 */
export const CONFIG_FORMAT_VERSION = 5;

/** Sentinel digit prepended before packing, see the module comment. */
const SENTINEL_DIGIT = 1;

/** Digits processed per big integer step. 3^38 is the largest power of three below 2^64. */
const CHUNK_DIGITS = 38;

/** Radix of one chunk, precomputed as a big integer. */
const CHUNK_RADIX = 3n ** BigInt(CHUNK_DIGITS);

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/**
 * Compute the CRC-32 checksum of a text.
 *
 * @param {string} text Input text, interpreted as UTF-8 bytes.
 * @returns {string} Eight lowercase hexadecimal digits.
 */
export function crc32Hex(text) {
  const bytes = new TextEncoder().encode(text);
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)) >>> 0;
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  return crc.toString(16).padStart(8, '0');
}

/**
 * Validate a ternary digit sequence.
 *
 * @param {number[]} digits Candidate digits.
 * @returns {{ ok: boolean, error: string }} Validation outcome.
 */
export function validateDigits(digits) {
  if (!Array.isArray(digits)) return { ok: false, error: '三进制位序列必须是数组' };
  for (let index = 0; index < digits.length; index += 1) {
    const digit = digits[index];
    if (!Number.isInteger(digit) || digit < 0 || digit > 2) {
      return { ok: false, error: `第 ${index} 位不是合法的三进制位：${String(digit)}` };
    }
  }
  return { ok: true, error: '' };
}

/**
 * Pack a ternary digit sequence into a big integer.
 *
 * @param {number[]} digits Digits, most significant first.
 * @returns {bigint} Packed integer.
 */
export function packDigits(digits) {
  const stream = [SENTINEL_DIGIT, ...digits];
  let value = 0n;
  for (let offset = 0; offset < stream.length; offset += CHUNK_DIGITS) {
    const chunk = stream.slice(offset, offset + CHUNK_DIGITS);
    let chunkValue = 0n;
    for (const digit of chunk) chunkValue = chunkValue * 3n + BigInt(digit);
    value = value * 3n ** BigInt(chunk.length) + chunkValue;
  }
  return value;
}

/**
 * Unpack a big integer into the original ternary digit sequence.
 *
 * @param {bigint} value Packed integer.
 * @returns {{ digits: number[], ok: boolean, error: string }} Payload digits without the sentinel.
 */
export function unpackDigits(value) {
  if (value <= 0n) return { digits: [], ok: false, error: '十六进制内容为空或为零' };
  const chunks = [];
  let rest = value;
  while (rest > 0n) {
    const chunk = rest % CHUNK_RADIX;
    rest /= CHUNK_RADIX;
    const digits = [];
    let local = chunk;
    for (let index = 0; index < CHUNK_DIGITS; index += 1) {
      digits.push(Number(local % 3n));
      local /= 3n;
    }
    chunks.push(digits);
  }
  const stream = [];
  for (let index = chunks.length - 1; index >= 0; index -= 1) {
    const chunk = chunks[index];
    if (index === chunks.length - 1) {
      // The most significant chunk has no padding zeros in front of it.
      let firstSignificant = chunk.length - 1;
      while (firstSignificant > 0 && chunk[firstSignificant] === 0) firstSignificant -= 1;
      for (let position = firstSignificant; position >= 0; position -= 1) stream.push(chunk[position]);
    } else {
      for (let position = CHUNK_DIGITS - 1; position >= 0; position -= 1) stream.push(chunk[position]);
    }
  }
  if (stream.length === 0 || stream[0] !== SENTINEL_DIGIT) {
    return { digits: [], ok: false, error: '十六进制内容缺少起始标记位，配置可能损坏' };
  }
  return { digits: stream.slice(1), ok: true, error: '' };
}

/**
 * Encode a ternary digit sequence into the hexadecimal payload.
 *
 * @param {number[]} digits Digits, most significant first.
 * @returns {string} Lowercase hexadecimal text without any prefix.
 */
export function digitsToHex(digits) {
  const validation = validateDigits(digits);
  if (!validation.ok) throw new Error(validation.error);
  return packDigits(digits).toString(16);
}

/**
 * Longest hexadecimal payload a configuration ID may carry.
 *
 * The payload is decoded with a big integer division per 38 digit chunk, so the cost grows with the
 * square of the length: a real configuration is a few thousand characters, and twenty thousand is
 * an order of magnitude of headroom over the longest one this game produces. Without a ceiling a
 * pasted ID of a few hundred thousand characters blocks the main thread long enough for the page to
 * look hung — and the paste can come from anywhere, which is what makes it worth bounding at the
 * entry point rather than hoping nobody tries.
 */
export const MAX_HEX_LENGTH = 20000;

/** Longest extra data block a configuration ID may carry. */
export const MAX_PAYLOAD_LENGTH = 200000;

/**
 * Decode a hexadecimal payload back into ternary digits.
 *
 * @param {string} hex Hexadecimal text.
 * @returns {{ ok: boolean, digits: number[], error: string }} Result.
 */
export function hexToDigits(hex) {
  if (typeof hex !== 'string' || hex.length === 0) {
    return { digits: [], ok: false, error: '十六进制内容为空' };
  }
  if (hex.length > MAX_HEX_LENGTH) {
    return {
      digits: [],
      ok: false,
      error: `十六进制内容过长（${hex.length} 字符，上限 ${MAX_HEX_LENGTH} 字符）`,
    };
  }
  if (!/^[0-9a-f]+$/.test(hex)) {
    return { digits: [], ok: false, error: '十六进制内容包含非法字符' };
  }
  return unpackDigits(BigInt(`0x${hex}`));
}

/**
 * Encode a byte array with the URL safe base 64 alphabet.
 *
 * @param {Uint8Array} bytes Input bytes.
 * @returns {string} Base 64 text without padding.
 */
export function bytesToBase64Url(bytes) {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += BASE64_ALPHABET[first >> 2];
    if (second === undefined) {
      output += BASE64_ALPHABET[(first & 0x03) << 4];
      break;
    }
    output += BASE64_ALPHABET[((first & 0x03) << 4) | (second >> 4)];
    if (third === undefined) {
      output += BASE64_ALPHABET[(second & 0x0f) << 2];
      break;
    }
    output += BASE64_ALPHABET[((second & 0x0f) << 2) | (third >> 6)];
    output += BASE64_ALPHABET[third & 0x3f];
  }
  return output;
}

/**
 * Decode URL safe base 64 text into bytes.
 *
 * @param {string} text Base 64 text without padding.
 * @returns {Uint8Array|null} Decoded bytes, or null when the text is malformed.
 */
export function base64UrlToBytes(text) {
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const character of text) {
    const value = BASE64_ALPHABET.indexOf(character);
    if (value < 0) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/**
 * Serialise an optional payload object into the trailing segment of a configuration ID.
 *
 * @param {unknown} payload Payload data.
 * @returns {string} Empty string when there is nothing to carry.
 */
export function serializePayload(payload) {
  if (payload === null || payload === undefined) return '';
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  if (text.length === 0) return '';
  return bytesToBase64Url(new TextEncoder().encode(text));
}

/**
 * Read back a payload produced by serializePayload.
 *
 * @param {string} segment Trailing segment text.
 * @returns {{ ok: boolean, value: unknown, text: string, error: string }} Result.
 */
export function parsePayload(segment) {
  if (!segment) return { ok: true, value: null, text: '', error: '' };
  const bytes = base64UrlToBytes(segment);
  if (bytes === null) return { ok: false, value: null, text: '', error: '附加数据块不是合法的编码内容' };
  const text = new TextDecoder().decode(bytes);
  try {
    return { ok: true, value: JSON.parse(text), text, error: '' };
  } catch {
    return { ok: true, value: null, text, error: '' };
  }
}

/**
 * Build a complete configuration ID from ternary digits.
 *
 * @param {object} input ID input.
 * @param {number[]} input.digits Ternary digits.
 * @param {number} [input.version] Configuration format version.
 * @param {unknown} [input.payload] Optional payload for the trailing segment.
 * @returns {string} Configuration ID such as "CHO-1-…-1a2b3c4d".
 */
export function buildConfigId(input) {
  const version = Number.isInteger(input.version) ? input.version : CONFIG_FORMAT_VERSION;
  const hex = digitsToHex(input.digits);
  const checksum = crc32Hex(`${version}:${hex}`);
  const payload = serializePayload(input.payload);
  const base = `${CONFIG_ID_PREFIX}${version}-${hex}-${checksum}`;
  return payload ? `${base}-${payload}` : base;
}

/**
 * Parse a configuration ID into its parts.
 *
 * @param {string} text Configuration ID text.
 * @returns {{
 *   ok: boolean,
 *   error: string,
 *   version: number,
 *   hex: string,
 *   checksum: string,
 *   checksumOk: boolean,
 *   payloadSegment: string,
 *   payload: unknown,
 *   payloadText: string
 * }} Parse result.
 */
export function parseConfigId(text) {
  const empty = {
    ok: false,
    error: '',
    version: 0,
    hex: '',
    checksum: '',
    checksumOk: false,
    payloadSegment: '',
    payload: null,
    payloadText: '',
  };
  if (typeof text !== 'string') return { ...empty, error: '配置 ID 必须是字符串' };
  const trimmed = text.trim();
  if (trimmed.length === 0) return { ...empty, error: '配置 ID 不能为空' };
  if (!trimmed.startsWith(CONFIG_ID_PREFIX)) {
    return { ...empty, error: `配置 ID 必须以 ${CONFIG_ID_PREFIX} 开头` };
  }
  const parts = trimmed.split('-');
  if (parts.length < 4) return { ...empty, error: '配置 ID 结构不完整，缺少版本、哈希或校验码' };
  const version = Number.parseInt(parts[1], 10);
  if (!Number.isInteger(version) || version <= 0) {
    return { ...empty, error: `无法识别的版本标识：${parts[1]}` };
  }
  // Length is checked before anything is computed from the text: the checksum, the decoding and the
  // payload parsing all walk the whole string, so a paste that is too long has to be refused while
  // refusing is still the cheap thing to do.
  const hex = parts[2];
  if (hex.length > MAX_HEX_LENGTH) {
    return {
      ...empty,
      error: `配置 ID 的十六进制部分过长（${hex.length} 字符，上限 ${MAX_HEX_LENGTH} 字符）`,
    };
  }
  const checksum = parts[3];
  const payloadSegment = parts.length > 4 ? parts.slice(4).join('-') : '';
  if (payloadSegment.length > MAX_PAYLOAD_LENGTH) {
    return {
      ...empty,
      error: `配置 ID 的附加数据过长（${payloadSegment.length} 字符，上限 ${MAX_PAYLOAD_LENGTH} 字符）`,
    };
  }
  const expected = crc32Hex(`${version}:${hex}`);
  const payload = parsePayload(payloadSegment);
  return {
    ok: true,
    error: '',
    version,
    hex,
    checksum,
    checksumOk: checksum === expected,
    payloadSegment,
    payload: payload.value,
    payloadText: payload.text,
  };
}
