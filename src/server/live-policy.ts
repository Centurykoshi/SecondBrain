// Production is public, unlike the exact protected preview branch.
// The browser hint improves UX only; the token endpoint independently
// validates the existing authenticated session and this allowlist.
export function protectedPreview() {
  return process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_GIT_COMMIT_REF === "preview/voice-notes";
}

export function productionRollout() {
  return process.env.VERCEL_ENV === "production" &&
    process.env.VERCEL_GIT_COMMIT_REF === "main" &&
    !!process.env.LIVE_DICTATION_OWNER_ID?.trim();
}

export function ownerMayDictate(userId?: string) {
  const ownerId = process.env.LIVE_DICTATION_OWNER_ID?.trim();
  return productionRollout() && !!userId && !!ownerId && userId === ownerId;
}

export function canUseLiveVoice(userId?: string) {
  return protectedPreview() || ownerMayDictate(userId);
}
