import { screenActions } from "./actions.mjs";

// These three controls are exercised with synthetic state until their product days.
export function renderActions(root, state, dispatch) {
  const actions = screenActions(dispatch);
  const file = document.createElement("input");
  file.type = "file";
  file.setAttribute("aria-label", "추가할 파일");
  file.onchange = () => actions.addFile(file.files[0]);
  const preview = document.createElement("button");
  preview.type = "button";
  preview.textContent = state.documentTitle;
  preview.onclick = () => actions.selectResult(state.documentId);
  const approve = document.createElement("button");
  approve.type = "button";
  approve.textContent = "검토한 제안 승인";
  approve.disabled = !state.reviewed;
  approve.onclick = () => actions.approve(state.suggestionId, state.revision);
  root.replaceChildren(file, preview, approve);
}
