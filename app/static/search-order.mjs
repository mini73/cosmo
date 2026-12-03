// Editing the form invalidates the old request even during the input debounce.
export function searchSequence(request) {
  let latest = 0;
  return {
    invalidate() { latest++; },
    async load(params) {
      const id = ++latest;
      try {
        const data = await request(params);
        if (id === latest) return data;
      } catch (error) {
        if (id === latest) throw error;
      }
    }
  };
}
