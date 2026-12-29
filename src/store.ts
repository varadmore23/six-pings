/** What stays on the device: two switches, and the key that says which player this is. */
export interface Store {
  key(): string;
  dropKey(): void;
  seenIntro(): boolean;
  markIntro(): void;
  sound(): boolean;
  setSound(on: boolean): void;
}

const PREFIX = "six-pings:";
const KEY = /^[A-Za-z0-9_-]{32}$/;

const newKey = (): string =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll("+", "-").replaceAll("/", "_");

/** Falls back to memory when the browser blocks storage. */
export function createStore(storage: Storage | null): Store {
  const memory = new Map<string, unknown>();

  function read(name: string): unknown {
    if (memory.has(name)) return memory.get(name);
    try {
      return JSON.parse(storage?.getItem(PREFIX + name) ?? "null");
    } catch {
      return null;
    }
  }
  function write(name: string, value: unknown): void {
    memory.set(name, value);
    try {
      storage?.setItem(PREFIX + name, JSON.stringify(value));
    } catch {
      // Blocked or full: memory still holds it for this visit.
    }
  }
  function key(): string {
    const saved = read("key");
    if (typeof saved === "string" && KEY.test(saved)) return saved;
    const made = newKey();
    write("key", made);
    return made;
  }

  return {
    key,
    dropKey: () => write("key", null),
    seenIntro: () => read("intro") === true,
    markIntro: () => write("intro", true),
    sound: () => read("sound") !== false,
    setSound: (on) => write("sound", on),
  };
}
