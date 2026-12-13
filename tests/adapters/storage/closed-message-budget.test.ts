import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TableCallStore } from "../../../src/adapters/storage/call-store.ts";
import { tableClient } from "../../../src/adapters/storage/clients.ts";
import { TableClosedMessageBudget } from "../../../src/adapters/storage/closed-message-budget.ts";
import { loadConfig } from "../../../src/config.ts";
import { FakeClock } from "../../../src/testing/fake-clock.ts";
import { AZURITE, azuriteUp, uniqueName } from "../../helpers/azurite.ts";

const WINDOW_MS = 24 * 60 * 60 * 1000;
const target = { kind: "connection-string", connectionString: AZURITE } as const;
const config = loadConfig({});

describe.skipIf(!azuriteUp)("TableClosedMessageBudget (Azurite)", () => {
	let table: ReturnType<typeof tableClient>;
	let budget: TableClosedMessageBudget;
	let clock: FakeClock;
	let name: string;

	beforeEach(async () => {
		name = uniqueName("Calls");
		table = tableClient(target, name);
		clock = new FakeClock();
		budget = new TableClosedMessageBudget(table, config, () => clock.now());
		await table.createTable();
	});

	afterEach(() => table.deleteTable());

	it("allows ten reservations and reopens one slot at its rolling 24-hour boundary", async () => {
		expect(await budget.reserve("v3:first")).toBe("reserved");
		await clock.advance(1_000);
		for (let i = 1; i < 10; i++) {
			expect(await budget.reserve(`v3:call-${i}`)).toBe("reserved");
		}
		await clock.advance(WINDOW_MS - 1_001);
		expect(await budget.reserve("v3:extra")).toBe("limit_reached");
		await clock.advance(1);
		expect(await budget.reserve("v3:extra")).toBe("reserved");
		expect(await budget.reserve("v3:another")).toBe("limit_reached");
	});

	it("recognizes the same call across replicas and survives call-history pruning", async () => {
		const replica = new TableClosedMessageBudget(tableClient(target, name), config, () =>
			clock.now(),
		);
		const outcomes = await Promise.all([budget.reserve("v3:same"), replica.reserve("v3:same")]);
		expect(outcomes.sort()).toEqual(["duplicate", "reserved"]);
		expect(await new TableCallStore(table).prune(clock.now())).toBe(0);
		expect(await replica.reserve("v3:same")).toBe("duplicate");
		for (let i = 1; i < 10; i++) {
			expect(await replica.reserve(`v3:call-${i}`)).toBe("reserved");
		}
		expect(await budget.reserve("v3:extra")).toBe("limit_reached");
	});

	it("gives the last slot to only one of two concurrent calls", async () => {
		for (let i = 0; i < 9; i++) {
			expect(await budget.reserve(`v3:call-${i}`)).toBe("reserved");
		}
		const replica = new TableClosedMessageBudget(tableClient(target, name), config, () =>
			clock.now(),
		);
		const outcomes = await Promise.all([budget.reserve("v3:a"), replica.reserve("v3:b")]);
		expect(outcomes.sort()).toEqual(["limit_reached", "reserved"]);
	});

	it("applies a lower configured limit to the existing shared reservations", async () => {
		expect(await budget.reserve("v3:first")).toBe("reserved");
		const lower = new TableClosedMessageBudget(
			table,
			loadConfig({ CLOSED_MESSAGE_LIMIT: "1" }),
			() => clock.now(),
		);
		expect(await lower.reserve("v3:extra")).toBe("limit_reached");
		expect(await budget.reserve("v3:extra")).toBe("reserved");
	});

	it("disables reservations when the configured limit is zero", async () => {
		const disabled = new TableClosedMessageBudget(table, loadConfig({ CLOSED_MESSAGE_LIMIT: "0" }));
		expect(await disabled.reserve("v3:disabled")).toBe("limit_reached");
		expect(await budget.reserve("v3:disabled")).toBe("reserved");
	});

	it("fails closed when the stored budget is unreadable", async () => {
		await budget.reserve("v3:first");
		await table.updateEntity({
			partitionKey: "closed-messages",
			rowKey: "budget",
			reservations: JSON.stringify([{ callKey: "invalid" }]),
		});
		await expect(budget.reserve("v3:extra")).rejects.toThrow();
	});
});
