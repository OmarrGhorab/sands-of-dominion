import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyDelta } from "./delta";
import { ackFrame, checkBuildFrame, commandsFrame, decodeFrame, inflate, inspectFrame, pingFrame } from "./wire";

/** Written by the Rust encoder, see `server/crates/protocol/tests/views.rs`. */
const golden = JSON.parse(readFileSync(new URL("../../../../server/crates/protocol/tests/golden.json", import.meta.url), "utf8")) as {
  views: { payload: string; frame: string; view: number[] }[];
  client: (Record<string, unknown> & { frame: string })[];
  server: (Record<string, unknown> & { frame: string })[];
};
const hex = (text: string): Uint8Array => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));

describe("frames shared with the server", () => {
  it("rebuilds every view from its difference", async () => {
    let base: Int32Array | undefined;
    for (const { payload, frame, view } of golden.views) {
      const decoded = decodeFrame(hex(frame));
      if (decoded.kind !== "view") throw new Error("not a view");
      const bytes = decoded.deflated ? await inflate(decoded.payload) : decoded.payload;
      expect(bytes).toEqual(hex(payload));
      base = applyDelta(decoded.base === 0 ? undefined : base, bytes);
      expect(base).toEqual(Int32Array.from(view));
    }
  });

  it("refuses damaged differences instead of looping or reading beyond the end", () => {
    const payload = hex(golden.views[0]!.payload);
    for (let length = 0; length < payload.length; length += 7) expect(() => applyDelta(undefined, payload.subarray(0, length))).toThrow(RangeError);
  });

  it("writes the same client frames", () => {
    const write: Record<string, (value: never) => Uint8Array> = {
      commands: ({ seq, commands }: { seq: number; commands: number[][] }) => commandsFrame(seq, commands),
      ack: ackFrame,
      ping: pingFrame,
      inspect: ([seq, building]: [number, number]) => inspectFrame(seq, building),
      check: ([seq, kind, x, y, rotation]: [number, number, number, number, number]) => checkBuildFrame(seq, kind, x, y, rotation),
    };
    for (const { frame, ...message } of golden.client) {
      const [kind, value] = Object.entries(message)[0]!;
      expect(write[kind]!(value as never), kind).toEqual(hex(frame));
    }
  });

  it("reads the same server frames", () => {
    for (const { frame, ...message } of golden.server) {
      const [kind, value] = Object.entries(message)[0]!;
      const decoded = decodeFrame(hex(frame));
      expect(decoded.kind).toBe(kind);
      if (decoded.kind === "reply") expect([decoded.seq, decoded.code]).toEqual(value);
      if (decoded.kind === "inspected") expect([decoded.seq, [...decoded.words]]).toEqual(value);
      if (decoded.kind === "pong") expect(decoded.sent).toBe(value);
    }
  });
});
