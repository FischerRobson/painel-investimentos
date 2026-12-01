import { afterEach, expect, it, vi } from "vitest";
import { registerFlush, saveStore } from "./salvar";

afterEach(() => saveStore.definir({ estado: "" }));

const leave = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event;
};

it("flushes pending writes and asks before leaving while a save is pending", () => {
  const flush = vi.fn();
  registerFlush(flush);
  saveStore.definir({ estado: "pendente" });
  expect(leave().defaultPrevented).toBe(true);
  expect(flush).toHaveBeenCalled();
});

it("lets the page close when nothing is pending", () => {
  expect(leave().defaultPrevented).toBe(false);
});
