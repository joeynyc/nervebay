import { diffArrays, diffLines } from "diff";

// Same result shape as diffLines. A line found in only one file can never
// match, so only the shared lines go through the slow search.
export function lineDiff(oldText, newText, options) {
  // Files with few changes are quickest to compare directly.
  const small = diffLines(oldText, newText, { maxEditLength: 50 });
  if (small) return small;
  const a = splitLines(oldText),
    b = splitLines(newText);
  const sharedA = sharedLines(a, b),
    sharedB = sharedLines(b, a);
  const parts = diffArrays(
    sharedA.map((n) => a[n]),
    sharedB.map((n) => b[n]),
    options,
  );
  if (!parts) return;
  const out = [];
  const push = (lines, from, to, added, removed) => {
    if (from < to)
      out.push({
        count: to - from,
        added,
        removed,
        value: lines.slice(from, to).join(""),
      });
  };
  // x and y are the next lines to write; i and j are the next shared lines.
  let x = 0,
    y = 0,
    i = 0,
    j = 0;
  for (const part of parts) {
    if (part.removed) i += part.count;
    else if (part.added) j += part.count;
    else
      for (const end = i + part.count; i < end;) {
        push(a, x, sharedA[i], false, true);
        push(b, y, sharedB[j], true, false);
        const start = (x = sharedA[i]);
        y = sharedB[j];
        do {
          x++;
          y++;
          i++;
          j++;
        } while (i < end && sharedA[i] === x && sharedB[j] === y);
        push(a, start, x, false, false);
      }
  }
  push(a, x, a.length, false, true);
  push(b, y, b.length, true, false);
  return out;
}

// Each line keeps its own ending, so joining the lines gives the text back.
const splitLines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

function sharedLines(lines, others) {
  const seen = new Set(others),
    found = [];
  lines.forEach((line, n) => {
    if (seen.has(line)) found.push(n);
  });
  return found;
}
