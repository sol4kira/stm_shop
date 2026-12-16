export function normalizeSearchValue(value) {
  return String(value ?? "").toLowerCase().trim();
}

/**
 * One search box for tables. Splits the query on whitespace and requires every
 * token to appear somewhere in the searchable values, so "abebe 500" finds a
 * sale whose customer is Abebe and whose amount contains 500. Values may be
 * strings, numbers, or arrays; numbers are matched as text on purpose, which
 * lets a price typed as "500" find 1500.5 as well as 500.
 */
export function matchesSearch(query, values = []) {
  const tokens = normalizeSearchValue(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = values
    .flat(Infinity)
    .map((value) => normalizeSearchValue(value))
    .filter(Boolean)
    .join(" ");

  return tokens.every((token) => haystack.includes(token));
}
