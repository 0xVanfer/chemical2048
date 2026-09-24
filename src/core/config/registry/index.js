/**
 * Configuration registry.
 *
 * The registry is the single ordered list of everything a configuration can express: the codec
 * walks it in one direction to produce the ternary digits of a hash and in the other direction to
 * read them back. This module is the entry point the rest of the project imports; the parts live in
 * sibling modules so that the ordered list, the step builders, the encode-side collectors and the
 * execution passes can each be read on their own.
 *
 * Two invariants keep the format sound and are asserted by the tests: a derived step never consumes
 * digits, and every step that produces digits produces exactly as many as the decoder reads.
 */

export { REGISTRY } from './entries.js?v=03a485c98b';
export { createContext, describeConfig, measureConfig, runDecode, runEncode } from './runtime.js?v=50a5fbd3be';
export { SUBSTANCE_STATE_DIGITS } from './steps.js?v=40cc5ff124';
