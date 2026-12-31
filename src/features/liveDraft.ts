// Native editor previews are displayed, but are not user input or saved text.
type Draft = { base: string; shown: string; start: number; end: number; height: string };
const drafts = new WeakMap<HTMLTextAreaElement, Draft>();

export function restoreVoiceDraft(input: HTMLTextAreaElement) {
  const draft = drafts.get(input);
  if (!draft) return false;
  drafts.delete(input);
  // A direct manual replacement (e.g. accessibility/OS text insertion)
  // is authoritative; normal typing restores the draft before input.
  if (input.value === draft.shown) {
    input.value = draft.base;
    input.style.height = draft.height;
    input.setSelectionRange(Math.min(draft.start, draft.base.length), Math.min(draft.end, draft.base.length));
  }
  return true;
}

export function confirmedVoiceText(input: HTMLTextAreaElement, value: string) {
  const draft = drafts.get(input);
  if (!draft || value !== draft.shown) return value;
  restoreVoiceDraft(input);
  return input.value;
}

export function showVoiceDraft(input: HTMLTextAreaElement, text: string, minimumHeight: number) {
  restoreVoiceDraft(input);
  if (input.value === text) return;
  const record = { base: input.value, shown: text, start: input.selectionStart, end: input.selectionEnd, height: input.style.height };
  drafts.set(input, record);
  input.value = text;
  input.setSelectionRange(text.length, text.length);
  if (input.dataset.areaInput === "true") {
    input.style.height = "auto";
    input.style.height = Math.max(minimumHeight, input.scrollHeight) + "px";
  }
}

export function stillShowingDraft(input: HTMLTextAreaElement) {
  return drafts.get(input)?.shown === input.value;
}
