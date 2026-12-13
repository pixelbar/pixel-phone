import { z } from "zod";

const stateResponse = z.object({ state: z.enum(["open", "closed"]) });
const TIMEOUT_MS = 2_000;

/** Reads the public Pixelbar SpaceState API without credentials. */
export async function readSpaceState(
	url: string,
	fetcher: typeof fetch = fetch,
): Promise<"open" | "closed" | "unknown"> {
	try {
		const response = await fetcher(url, {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!response.ok) return "unknown";
		return stateResponse.parse(await response.json()).state;
	} catch {
		return "unknown";
	}
}
