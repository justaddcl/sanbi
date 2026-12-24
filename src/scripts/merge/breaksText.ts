import { redact } from "../verify/report";

const MAX_LENGTH = 300;
const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/;
/** Control and format characters can make a terminal show other text. */
const HIDDEN_CHARACTER = /[\p{Cc}\p{Cf}]/u;

/** Shapes beyond those that `redact` already knows. */
const CREDENTIAL_SHAPES = [
  // GitHub
  /gh[pousr]_[A-Za-z0-9]{8,}/,
  /github_pat_\w{8,}/,
  // AWS access key IDs. Secret keys are caught by their names below.
  /(?:AKIA|ASIA)[A-Z0-9]{16}/,
  // Slack
  /xox[a-z]-[A-Za-z0-9-]{8,}/,
  /xapp-[A-Za-z0-9-]{8,}/,
  /hooks\.slack\.com\/(?:services|workflows|triggers)\/\S/,
  // Other keys, headers and assignments
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bwhsec_[A-Za-z0-9+/=]{8,}/,
  /\bnpm_[A-Za-z0-9]{20,}/,
  /\bbearer\s+[A-Za-z0-9._~+/-]{16,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /:\/\/[^\s/@]+:[^\s/@]+@/,
  /(?:secret|token|passw(?:or)?d|api_?key|access_?key)\w*["']?\s*[=:]\s*["']?[^\s"']{8,}/i,
];

/**
 * Why this text must not be posted on a public pull request, if it must not.
 * The text is meant to be a short statement, so pasted output, which is where
 * credentials come from, is refused outright. The reason never repeats it.
 */
export const findUnpublishableText = (text: string) => {
  if (LINE_BREAK.test(text)) {
    return "it has a line break, so write one short statement rather than pasting output";
  }
  if (HIDDEN_CHARACTER.test(text)) {
    return "it has a hidden control character, so what you see may not be what is posted";
  }
  if (text.length > MAX_LENGTH) {
    return `it is ${text.length} characters, over ${MAX_LENGTH}, so write one short statement rather than pasting output`;
  }
  if (
    redact(text) !== text ||
    CREDENTIAL_SHAPES.some((shape) => shape.test(text))
  ) {
    return "it holds something shaped like a credential, or a link with a query or anchor, and it would be posted publicly";
  }
  return undefined;
};
