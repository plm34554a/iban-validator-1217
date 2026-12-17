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
// is accumulated into a running value reduced mod 97 only when it nears the
// exact-integer limit; the first four characters are folded in at the end
// of the line, which is the rotation the rule asks for. A line known to be
// invalid is answered immediately and its remainder skipped by memchr.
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

// Per-line state: idx = non-space characters seen, rem = body value so far
// (reduced mod 97 only when it grows large), v0/v1 = leading letters,
// d2/d3 = check digits. Invariant while scanning a line: reaching idx >= 2
// means both leading characters were A-Z letters, because any line whose
// answer is already known to be invalid -- a leading character that is not
// a letter, a letter among the check digits, a character outside
// [A-Za-z0-9 ], or a 35th non-space character -- is answered at once and
// the rest of the line is skipped with a native memchr for its LF. Nothing
// later in such a line can change its answer: CC comes from the first two
// characters alone and validity is already false. So at an LF reached by
// scanning, the pattern holds for every character seen and idx <= 34; only
// the length floor and the checksum remain to decide. v0/v1/d2/d3 need no
// reset: they are rewritten before any use on each line.
let idx = 0;
let rem = 0;
let v0 = 0;
let v1 = 0;
let d2 = 0;
let d3 = 0;

for (let i = 0; i < n; i++) {
  const b = buf[i];
  const v = T[b];
  if (v >= 0) {
    if (idx >= 4) {
      if (idx === 34) {
        writeInvalid(v0, v1);
        i = buf.indexOf(10, i);
        idx = 0; rem = 0;
        continue;
      }
      // Defer the mod: rem stays an exact integer while rem * 100 + 35
      // is below 2^53, so reducing only past 9e13 is safe and turns most
      // per-character divisions into plain multiply-adds.
      if (v < 10) rem = rem * 10 + v;
      else rem = rem * 100 + v;
      if (rem > 9e13) rem %= 97;
    } else if (idx < 2) {
      if (v < 10) {
        writeXX();
        i = buf.indexOf(10, i);
        idx = 0; rem = 0;
        continue;
      }
      if (idx === 0) v0 = v; else v1 = v;
    } else {
      if (v >= 10) {
        writeInvalid(v0, v1);
        i = buf.indexOf(10, i);
        idx = 0; rem = 0;
        continue;
      }
      if (idx === 2) d2 = v; else d3 = v;
    }
    idx++;
  } else if (b === 10) {
    if (idx >= 15) {
      const r = ((((rem % 97) * 100 + v0) * 100 + v1) * 10 + d2) * 10 + d3;
      if (r % 97 === 1) writeValid(v0, v1);
      else writeInvalid(v0, v1);
    } else if (idx >= 2) {
      writeInvalid(v0, v1);
    } else {
      writeXX();
    }
    idx = 0; rem = 0;
  } else if (b !== 32) {
    if (idx < 2) writeXX();
    else writeInvalid(v0, v1);
    i = buf.indexOf(10, i);
    idx = 0; rem = 0;
  }
}

const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
writeFileSync((outDir.endsWith('/') ? outDir : outDir + '/') + outName,
  out.subarray(0, pos));
