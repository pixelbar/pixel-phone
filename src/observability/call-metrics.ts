import * as Sentry from "@sentry/node";
import type { Call } from "../core/calls.ts";

const phoneNumber = /^\+?\d{1,15}$/;

export function recordInboundCall(
	state: "open" | "closed" | "unknown",
	{ from, to }: Pick<Call, "from" | "to">,
): void {
	Sentry.metrics.count("pixel_phone.inbound_calls", 1, {
		attributes: {
			"space.state": state,
			...(from && phoneNumber.test(from) ? { "caller.number": from } : {}),
			...(to && phoneNumber.test(to) ? { "destination.number": to } : {}),
		},
	});
}
