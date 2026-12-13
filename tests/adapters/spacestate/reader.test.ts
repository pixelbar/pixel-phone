import { describe, expect, it, vi } from "vitest";
import { readSpaceState } from "../../../src/adapters/spacestate/reader.ts";

const URL = "https://spacestate.example.invalid/api/v1/state";

describe("readSpaceState", () => {
	it.each(["open", "closed"] as const)("reads a current %s state", async (state) => {
		const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ state }));
		expect(await readSpaceState(URL, fetcher)).toBe(state);
		expect(fetcher).toHaveBeenCalledWith(
			URL,
			expect.objectContaining({ signal: expect.any(AbortSignal) }),
		);
	});

	it("reports unavailable, malformed and failed lookups as unknown", async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response(null, { status: 503 }))
			.mockResolvedValueOnce(Response.json({ state: "invalid" }))
			.mockRejectedValueOnce(new Error("network error"));
		for (let i = 0; i < 3; i++) {
			expect(await readSpaceState(URL, fetcher)).toBe("unknown");
		}
	});
});
