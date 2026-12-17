// Fastest Bulk IBAN Checksum Validator (Node.js, standard library only).
//
// Reads the single .in file in $MAKEFUN_INPUT_DIR (default /input) and writes
// one answer line per input line to the matching .out file in
// $MAKEFUN_OUTPUT_DIR (default /output).
//
// Per line: spaces are removed and letters upper-cased. If the first two
// characters are not both A-Z the answer is "XX INVALID". Otherwise CC is
// those two letters and the line is VALID exactly when it is 15-34
// characters, matches /^[A-Z]{2}\d{2}[A-Z0-9]+$/, and the integer formed by
// moving the first four characters to the end (letters as 10-35) is 1 mod 97.
//
// One pass over the raw bytes: a 256-entry table maps each byte to its
// checksum value (digit 0-9, letter 10-35, either case) or -1 for anything
// else, so no string is built per line. The body (from the fifth character)
// is accumulated into the running remainder; the first four characters are
// folded in at the end of the line, which is the rotation the rule asks for.
// Non-ASCII bytes are all >= 128, hence -1 in the table: a multi-byte letter
// is never a leading A-Z letter and never matches the pattern, exactly as
// required, and its extra bytes only keep the line invalid.

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const names = readdirSync(inDir);
let name = names[0];
for (let i = 0; i < names.length; i++) {
  if (names[i].endsWith('.in')) { name = names[i]; break; }
}
let buf = readFileSync((inDir.endsWith('/') ? inDir : inDir + '/') + name);
const n0 = buf.length;
if (n0 > 0 && buf[n0 - 1] !== 10) buf = Buffer.concat([buf, Buffer.from([10])]);
const n = buf.length;

const T = new Int8Array(256).fill(-1);
for (let i = 0; i < 10; i++) T[48 + i] = i;
for (let i = 0; i < 26; i++) { T[65 + i] = 10 + i; T[97 + i] = 10 + i; }

let out = Buffer.allocUnsafe(n > 65536 ? n : 65536);
let pos = 0;

function grow() {
  const nb = Buffer.allocUnsafe(out.length * 2);
  out.copy(nb, 0, 0, pos);
  out = nb;
}

// Answer writers: CC is passed as its two checksum values (10-35), so the
// ASCII bytes are value + 55. XX is 88, 88.
function writeValid(v0, v1) {
  if (pos + 11 > out.length) grow();
  out[pos] = v0 + 55; out[pos + 1] = v1 + 55; out[pos + 2] = 32;
  out[pos + 3] = 86; out[pos + 4] = 65; out[pos + 5] = 76;
  out[pos + 6] = 73; out[pos + 7] = 68; out[pos + 8] = 10;
  pos += 9;
}
function writeInvalid(v0, v1) {
  if (pos + 11 > out.length) grow();
  out[pos] = v0 + 55; out[pos + 1] = v1 + 55; out[pos + 2] = 32;
  out[pos + 3] = 73; out[pos + 4] = 78; out[pos + 5] = 86; out[pos + 6] = 65;
  out[pos + 7] = 76; out[pos + 8] = 73; out[pos + 9] = 68; out[pos + 10] = 10;
  pos += 11;
}
function writeXX() {
  if (pos + 11 > out.length) grow();
  out[pos] = 88; out[pos + 1] = 88; out[pos + 2] = 32;
  out[pos + 3] = 73; out[pos + 4] = 78; out[pos + 5] = 86; out[pos + 6] = 65;
  out[pos + 7] = 76; out[pos + 8] = 73; out[pos + 9] = 68; out[pos + 10] = 10;
  pos += 11;
}

// Per-line state: idx = non-space characters seen, rem = body remainder,
// v0/v1 = leading letters, d2/d3 = check digits, bad = pattern broken.
let idx = 0;
let rem = 0;
let v0 = 0;
let v1 = 0;
let d2 = 0;
let d3 = 0;
let bad = false;

for (let i = 0; i < n; i++) {
  const b = buf[i];
  const v = T[b];
  if (v >= 0) {
    if (idx >= 4) {
      if (v < 10) rem = (rem * 10 + v) % 97;
      else rem = (rem * 100 + v) % 97;
    } else if (idx < 2) {
      if (v < 10) bad = true;
      else if (idx === 0) v0 = v;
      else v1 = v;
    } else {
      if (v >= 10) bad = true;
      else if (idx === 2) d2 = v;
      else d3 = v;
    }
    idx++;
  } else if (b === 10) {
    if (idx < 2 || bad && idx < 2) {
      writeXX();
    } else if (!bad && idx >= 15 && idx <= 34 &&
        (((rem * 100 + v0) * 100 + v1) * 10 + d2) * 10 + d3 === 1 ||
        !bad && idx >= 15 && idx <= 34 &&
        ((((rem * 100 + v0) * 100 + v1) * 10 + d2) * 10 + d3) % 97 === 1) {
      writeValid(v0, v1);
    } else if (idx >= 2 && v0 >= 10 && v1 >= 10 && !(bad && idx === 2)) {
      // CC is known only when both leading characters were letters; the
      // bad flag alone does not say where the pattern broke, so this first
      // version re-derives it from v0/v1 (0 when never set as a letter).
      writeInvalid(v0, v1);
    } else {
      writeXX();
    }
    idx = 0; rem = 0; v0 = 0; v1 = 0; d2 = 0; d3 = 0; bad = false;
  } else if (b !== 32) {
    bad = true;
    idx++;
  }
}

const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
writeFileSync((outDir.endsWith('/') ? outDir : outDir + '/') + outName,
  out.subarray(0, pos));
