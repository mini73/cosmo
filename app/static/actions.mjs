export function screenActions(onAction) {
  return {
    selectResult(documentId) { onAction({ type: "preview", documentId }); },
    addFile(file) { if (file) onAction({ type: "add", file }); },
    approve(suggestionId, revision) {
      onAction({ type: "approve", suggestionId, revision });
    }
  };
}
