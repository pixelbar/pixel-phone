import { createHash } from "node:crypto";
import type { TableClient } from "@azure/data-tables";
import { z } from "zod";
import type { Config } from "../../config.ts";
import type {
	ClosedMessageBudget,
	ClosedMessageReservation,
} from "../../core/closed-message-budget.ts";
import { isStatus } from "./clients.ts";

const WINDOW_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 3_000;
const MAX_ATTEMPTS = 4;

// Use the Calls table, in a partition outside the UTC day keys used by call history.
const PARTITION = "closed-messages";
const ROW = "budget";
const reservationsSchema = z.array(
	z.object({ callKey: z.string().regex(/^[0-9a-f]{64}$/), reservedAtMs: z.int() }),
);

/** One ETag-protected budget per environment, shared across callers and replicas. */
export class TableClosedMessageBudget implements ClosedMessageBudget {
	constructor(
		private readonly table: TableClient,
		private readonly config: Pick<Config, "closedMessageLimit">,
		private readonly now: () => Date = () => new Date(),
	) {}

	async reserve(callControlId: string): Promise<ClosedMessageReservation> {
		const { closedMessageLimit: limit } = this.config;
		if (limit === 0) return "limit_reached";
		const callKey = createHash("sha256").update(callControlId).digest("hex");
		const options = { abortSignal: AbortSignal.timeout(TIMEOUT_MS) };

		for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
			const current = await this.table
				.getEntity<{ reservations: string }>(PARTITION, ROW, options)
				.catch((error: unknown) => {
					if (isStatus(error, 404)) return undefined;
					throw error;
				});
			const now = this.now().getTime();
			const recent = current
				? reservationsSchema
						.parse(JSON.parse(current.reservations))
						.filter(({ reservedAtMs }) => reservedAtMs > now - WINDOW_MS)
				: [];
			if (recent.some((reservation) => reservation.callKey === callKey)) return "duplicate";
			if (recent.length >= limit) return "limit_reached";

			const entity = {
				partitionKey: PARTITION,
				rowKey: ROW,
				reservations: JSON.stringify([...recent, { callKey, reservedAtMs: now }]),
			};
			try {
				if (current) {
					// The SDK defaults to an unconditional write when the ETag is absent.
					if (!current.etag) throw new Error("Closed message budget has no ETag");
					await this.table.updateEntity(entity, "Replace", { ...options, etag: current.etag });
				} else {
					await this.table.createEntity(entity, options);
				}
				return "reserved";
			} catch (error) {
				// Reload after a competing writer wins. If our own write landed but its
				// response was lost, the stored reservation prevents a second answer.
				if (!isStatus(error, 409) && !isStatus(error, 412)) throw error;
			}
		}
		throw new Error("Closed message budget changed during every reservation attempt");
	}
}
