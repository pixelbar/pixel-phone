import * as Sentry from "@sentry/node";
import { expect, it, vi } from "vitest";
import { recordInboundCall } from "../../src/observability/call-metrics.ts";

vi.mock("@sentry/node", () => ({ metrics: { count: vi.fn() } }));

it.each(["open", "closed"] as const)(
	"counts inbound calls while %s with number attributes",
	(state) => {
		recordInboundCall(state, { from: "+12025550123", to: "+12025550124" });
		expect(Sentry.metrics.count).toHaveBeenLastCalledWith("pixel_phone.inbound_calls", 1, {
			attributes: {
				"space.state": state,
				"caller.number": "+12025550123",
				"destination.number": "+12025550124",
			},
		});
	},
);

it("keeps the call count when the state or caller number is unknown", () => {
	recordInboundCall("unknown", { from: "anonymous" });
	expect(Sentry.metrics.count).toHaveBeenLastCalledWith("pixel_phone.inbound_calls", 1, {
		attributes: { "space.state": "unknown" },
	});
});
