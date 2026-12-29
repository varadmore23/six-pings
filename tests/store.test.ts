import { describe, expect, test } from "vitest";
import { createStore } from "../src/store.ts";

function memory(start: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(start));
  return {
    get length() { return m.size; }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k),
  };
}

describe("what the device keeps", () => {
  test("one player key, made on the first visit and kept", () => {
    const s = memory();
    const key = createStore(s).key();
    expect(key).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(createStore(s).key()).toBe(key);
    expect(createStore(memory()).key()).not.toBe(key);
  });
  test("a damaged key is replaced", () => {
    const s = memory({ "six-pings:key": '"short"' });
    expect(createStore(s).key()).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
  test("a new key can be asked for, after deleting an account", () => {
    const store = createStore(memory());
    const key = store.key();
    store.dropKey();
    expect(store.key()).not.toBe(key);
  });
  test("the introduction and the sound switch", () => {
    const s = memory();
    expect(createStore(s).seenIntro()).toBe(false);
    expect(createStore(s).sound()).toBe(true);
    createStore(s).markIntro();
    createStore(s).setSound(false);
    expect(createStore(s).seenIntro()).toBe(true);
    expect(createStore(s).sound()).toBe(false);
  });
  test("still works for this visit when storage is missing or throws", () => {
    const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("full"); } } as unknown as Storage;
    for (const storage of [null, broken]) {
      const store = createStore(storage);
      expect(store.key()).toBe(store.key());
    }
  });
});
