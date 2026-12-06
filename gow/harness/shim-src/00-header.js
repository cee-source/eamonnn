/* ===========================================================================
 * three-shim: offline, API-faithful stand-in for THREE r128 (test harness only)
 * Concatenated from shim-src/*.js in filename order into one classic script.
 *   00-header.js   (author A)  opens the IIFE, defines tiny helpers
 *   90-footer.js   (author B)  closes the IIFE, exports THREE
 * Everything between lives in ONE function scope: files may use each other's
 * classes/constants by bare name (at call time, or at definition time when the
 * providing file has a lower number).
 * =========================================================================== */
(function (root) {
"use strict";

const THREE = {};

/* Internal, non-public helpers shared across the shim files. The footer
 * (author B) is free to hide/strictness-guard this; real code must never use it.
 * Documented members:
 *   THREE.__internal.warnOnce(key, message)  console.warn once per key
 *   THREE.__internal.unsupported(what)       records "unsupported for rendering" flags
 *   THREE.__internal.unsupportedLog          array of {what} entries seen so far
 *   (04-raycaster.js adds the raycast helpers, see the comment at its top)
 */
THREE.__internal = {};

const __warned = Object.create(null);
function __warnOnce(key, message) {
  if (__warned[key]) return;
  __warned[key] = true;
  if (typeof console !== 'undefined' && console.warn) console.warn(message);
}
THREE.__internal.warnOnce = __warnOnce;

const __unsupportedLog = [];
THREE.__internal.unsupportedLog = __unsupportedLog;
function __unsupported(what) {
  __unsupportedLog.push({ what: what });
  __warnOnce('unsupported:' + what, 'THREE shim: unsupported for rendering: ' + what);
}
THREE.__internal.unsupported = __unsupported;

/* r128 deprecation helper: console.warn once, return nothing. */
function __deprecated(name, replacement) {
  __warnOnce('deprecated:' + name, 'THREE.' + name + ' has been deprecated. ' + replacement);
}
THREE.__internal.deprecated = __deprecated;
