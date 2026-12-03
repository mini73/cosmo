export function evidencePosition(blocks, hash, requestedPage = null) {
  let index;
  if (hash) {
    const match = /^#block-([1-9]\d*)$/.exec(hash);
    if (!match) return null;
    index = Number(match[1]) - 1;
  } else if (requestedPage) {
    index = blocks.findIndex(block => String(block.anchor?.page ?? "") === requestedPage);
  } else return null;
  const block = blocks[index];
  if (!block) return null;
  const page = block.anchor?.page ?? null;
  if (requestedPage && String(page ?? "") !== requestedPage) return null;
  return {block: index + 1, page};
}
