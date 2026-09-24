/**
 * Configuration hashing facade.
 *
 * Encoding turns a configuration into its ternary digit stream and then into the textual
 * configuration ID; decoding does the reverse and reports every problem it can detect:
 * unknown structure, a version from the future, a checksum mismatch and any validation
 * error. Both directions share the registry, so a configuration ID is a lossless
 * representation of the game.
 */

import { CONFIG_FORMAT_VERSION, buildConfigId, hexToDigits, parseConfigId } from './codec.js?v=b33392ea8b';
import { runDecode, runEncode } from './registry/index.js?v=1e40725fe8';
import { validateConfig } from './validate-config.js?v=76d522e9fe';

/**
 * Encode a configuration into its ID.
 *
 * @param {object} config Configuration object.
 * @returns {{ id: string, digits: number[], digitsCount: number, warnings: string[], errors: string[] }} Result.
 */
export function encodeConfig(config) {
  const result = runEncode(config);
  const version = Number.isInteger(config?.version) ? config.version : CONFIG_FORMAT_VERSION;
  const id = buildConfigId({ digits: result.digits, version });
  return {
    id,
    digits: result.digits,
    digitsCount: result.digits.length,
    warnings: result.warnings,
    errors: result.errors,
  };
}

/**
 * Compute the configuration ID of a configuration.
 *
 * @param {object} config Configuration object.
 * @returns {string} Configuration ID.
 */
export function configIdOf(config) {
  return encodeConfig(config).id;
}

/**
 * Encode a configuration and attach an extra data block.
 *
 * The extra block is what lets an exported configuration carry user generated content or a
 * whole readable configuration while the ternary stream stays the authoritative part.
 *
 * @param {object} config Configuration object.
 * @param {object} [options] Encode options.
 * @param {unknown} [options.payload] Extra data block, null for none.
 * @returns {{ id: string, digitsCount: number, warnings: string[], errors: string[] }} Result.
 */
export function encodeConfigId(config, options = {}) {
  const result = runEncode(config);
  const version = Number.isInteger(config?.version) ? config.version : CONFIG_FORMAT_VERSION;
  return {
    id: buildConfigId({ digits: result.digits, version, payload: options.payload ?? null }),
    digitsCount: result.digits.length,
    warnings: result.warnings,
    errors: result.errors,
  };
}

/**
 * Decode a configuration ID back into a configuration.
 *
 * @param {string} id Configuration ID text.
 * @param {object} [options] Decode options.
 * @param {boolean} [options.ignoreChecksum] Accept a configuration whose checksum fails.
 * @returns {{
 *   ok: boolean,
 *   error: string,
 *   config: object|null,
 *   warnings: string[],
 *   errors: string[],
 *   version: number,
 *   checksumOk: boolean,
 *   payload: unknown,
 *   payloadText: string,
 *   roundTripOk: boolean
 * }} Decode result.
 */
export function decodeConfig(id, options = {}) {
  const failure = (error, extra = {}) => ({
    ok: false,
    error,
    config: null,
    warnings: [],
    errors: [error],
    version: 0,
    checksumOk: false,
    payload: null,
    payloadText: '',
    roundTripOk: false,
    ...extra,
  });

  const parsed = parseConfigId(id);
  if (!parsed.ok) return failure(parsed.error);
  if (parsed.version > CONFIG_FORMAT_VERSION) {
    return failure(`配置来自更高版本（v${parsed.version}），当前支持到 v${CONFIG_FORMAT_VERSION}`);
  }
  // A configuration ID is a digit stream whose meaning comes from the registry, so a stream written
  // under another registry layout cannot be read back: every field would land in the wrong place.
  if (parsed.version < CONFIG_FORMAT_VERSION) {
    return failure(`配置来自旧格式（v${parsed.version}），字段布局与当前 v${CONFIG_FORMAT_VERSION} 不同，无法解读，请重新生成`);
  }
  if (!parsed.checksumOk && !options.ignoreChecksum) {
    return failure('配置校验码不匹配，内容可能已损坏或被截断');
  }
  const unpacked = hexToDigits(parsed.hex);
  if (!unpacked.ok) return failure(unpacked.error);

  const decoded = runDecode(unpacked.digits);
  if (decoded.errors.length > 0) {
    return failure(`配置解析失败：${decoded.errors.join('；')}`, { warnings: decoded.warnings });
  }

  const validation = validateConfig(decoded.config);
  const warnings = [...decoded.warnings, ...validation.warnings];
  let roundTripOk = true;
  try {
    const reencoded = encodeConfig(decoded.config);
    roundTripOk = reencoded.id === buildConfigId({
      digits: unpacked.digits,
      version: parsed.version,
    });
    if (!roundTripOk) warnings.push('配置往返校验未通过，可能是物质库在编解码之间发生了变化');
  } catch (error) {
    roundTripOk = false;
    warnings.push(`配置往返校验失败：${error.message}`);
  }

  if (validation.errors.length > 0) {
    return {
      ok: false,
      error: `配置内容非法：${validation.errors.join('；')}`,
      config: decoded.config,
      warnings,
      errors: validation.errors,
      version: parsed.version,
      checksumOk: parsed.checksumOk,
      payload: parsed.payload,
      payloadText: parsed.payloadText,
      roundTripOk,
    };
  }

  return {
    ok: true,
    error: '',
    config: decoded.config,
    warnings,
    errors: [],
    version: parsed.version,
    checksumOk: parsed.checksumOk,
    payload: parsed.payload,
    payloadText: parsed.payloadText,
    roundTripOk,
  };
}
