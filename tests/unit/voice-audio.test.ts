import { it, expect } from "vitest";
import { Activity, ClipQueue, PendingAudio } from "../../src/features/voiceAudio";

it("preserves order through a connection gap and limits memory", () => {
  const q = new PendingAudio();
  for (let i = 0; i < 1500; i++) expect(q.add(Int16Array.of(i))).toBe(true);
  expect(q.add(Int16Array.of(1500))).toBe(false);
  const seen = [];
  while (q.size) seen.push(...q.take().map(x => x[0]));
  expect(seen).toEqual(Array.from({length:1500}, (_, i) => i));
});

it("keeps more than three pending phrases within the WAV limit", () => {
  const q = new ClipQueue();
  for (let i = 0; i < 30; i++) expect(q.put(Array(100).fill(Int16Array.of(i)))).toBe(true);
  expect(q.put([Int16Array.of(31)])).toBe(false);
  const seen = [];
  for (let clip = q.next(); clip; clip = q.next()) {
    expect(clip.length).toBeLessThan(750);
    seen.push(...clip.map(x => x[0]));
  }
  expect(seen).toEqual(Array.from({length:3000}, (_, i) => Math.floor(i/100)));
});

it("adapts to a quiet room and pauses within a sentence", () => {
  const a = new Activity();
  for (let i = 0; i < 60; i++) a.detect(Int16Array.of(5));
  expect(a.detect(Int16Array.of(160))).toBe(true);
  for (let i = 0; i < 15; i++) a.detect(Int16Array.of(0));
  a.detect(Int16Array.of(800));
  expect(a.pauseFrames).toBeGreaterThan(36);
});
