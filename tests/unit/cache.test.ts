import { test, expect, vi } from "vitest";
import { Cache } from "../../src/features/cache";
test("evict least recent bitmap and close it", () => {
  const c = new Cache(
    { get: vi.fn(), remove: vi.fn(), save: vi.fn() },
    vi.fn(),
    vi.fn(),
    800,
  );
  const bitmap = () => ({ width: 10, height: 10, close: vi.fn() });
  const a = bitmap(),
    b = bitmap();
  c.put("a", a);
  c.put("b", b);
  c.use("a");
  c.put("c", bitmap());
  expect(b.close).toHaveBeenCalledOnce();
  expect(c.bytes).toBe(800);
  expect(c.evictions).toBe(1);
});
