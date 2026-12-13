/** A reservation is spent before attempting to answer to play the closed recording. */
export type ClosedMessageReservation = "reserved" | "duplicate" | "limit_reached";

export interface ClosedMessageBudget {
	/**
	 * Only "reserved" allows an answer. One reservation per Telnyx call leg in the
	 * rolling window. Keep the reservation even if the answer fails or its result is unknown.
	 */
	reserve(callControlId: string): Promise<ClosedMessageReservation>;
}
