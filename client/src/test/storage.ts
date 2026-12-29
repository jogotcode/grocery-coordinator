/** `sessionStorage` for the tests, which run without a browser. */
export function memoryStorage(start: Record<string, string> = {}) {
  const all = new Map(Object.entries(start))
  return {
    get length() { return all.size },
    key: (at: number) => [...all.keys()][at] ?? null,
    getItem: (key: string) => all.get(key) ?? null,
    setItem: (key: string, value: string) => { all.set(key, value) },
    removeItem: (key: string) => { all.delete(key) },
  }
}
