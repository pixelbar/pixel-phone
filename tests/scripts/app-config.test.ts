import { describe, expect, it } from "vitest";
import { appSnapshot, planAppConfig, runningConfig } from "../../scripts/app-config.ts";
import { appSecrets, loadSecretsManifest } from "../../scripts/secrets-manifest.ts";

const secrets = appSecrets(loadSecretsManifest());
const vault = new Map([
	["telnyx-api-key", "fake-token-for-tests"],
	["telnyx-public-key", "fake-test-public-key"],
	["sentry-dsn", "https://example.test/123"],
]);

function deployedApp(target = "dev") {
	return appSnapshot(
		target === "prod" ? "prod" : "dev",
		JSON.stringify({
			env: [
				{ name: "PIXEL_PHONE_ENV", value: target },
				{ name: "AZURE_STORAGE_ACCOUNT_NAME", value: "teststorage" },
				{ name: "PORT", value: "3000" },
				{ name: "RECORDING_ACCEPTED", value: "accepted.wav" },
				{ name: "SENTRY_DSN", secretRef: "sentry-dsn" },
			],
			secretNames: ["sentry-dsn"],
			identities: {},
		}),
	);
}

describe("hosted dotenv configuration", () => {
	it("imports deployed app settings and active secrets without infrastructure values or staged credentials", () => {
		const running = runningConfig(deployedApp(), secrets, vault);
		expect(running.RECORDING_ACCEPTED).toBe("accepted.wav");
		expect(running.SENTRY_DSN).toBe(vault.get("sentry-dsn"));
		expect(running.TELNYX_API_KEY).toBeUndefined();
		expect(running.PORT).toBeUndefined();
		expect(running.AZURE_STORAGE_ACCOUNT_NAME).toBeUndefined();
		expect(planAppConfig("dev", deployedApp(), secrets, running, vault)).toEqual({
			set: [],
			remove: [],
			changed: [],
			references: [],
		});
	});

	it("builds one env update with references for new secrets and explicit removals", () => {
		const plan = planAppConfig(
			"dev",
			deployedApp(),
			secrets,
			{
				PORT: "1234",
				CLOSED_MESSAGE_LIMIT: "0",
				RECORDING_CLOSED: "closed.wav",
				SENTRY_DSN: "",
				TELNYX_API_KEY: "fake-token-for-tests",
				TELNYX_PUBLIC_KEY: "fake-test-public-key",
			},
			vault,
		);
		expect(plan.set).toEqual([
			"CLOSED_MESSAGE_LIMIT=0",
			"RECORDING_CLOSED=closed.wav",
			"TELNYX_API_KEY=secretref:telnyx-api-key",
			"TELNYX_PUBLIC_KEY=secretref:telnyx-public-key",
		]);
		expect(plan.remove).toEqual(["SENTRY_DSN"]);
		expect(plan.references).toEqual(["telnyx-api-key", "telnyx-public-key"]);
	});

	it("validates effective settings before a secret can be registered or an env changed", () => {
		expect(() =>
			planAppConfig(
				"dev",
				deployedApp(),
				secrets,
				{
					TELNYX_API_KEY: "fake-token-for-tests",
				},
				vault,
			),
		).toThrow(/TELNYX_PUBLIC_KEY must be set/);
		expect(() =>
			planAppConfig(
				"dev",
				deployedApp(),
				secrets,
				{
					HOME_ASSISTANT_RINGING_ENTITY: "input_boolean.pixel_phone_ringing",
				},
				vault,
			),
		).toThrow(/must be a _dev helper/);
		expect(() =>
			planAppConfig(
				"prod",
				deployedApp("prod"),
				secrets,
				{
					HOME_ASSISTANT_RINGING_ENTITY: "input_boolean.pixel_phone_ringing_dev",
				},
				vault,
			),
		).toThrow(/must use the prod helper/);
	});
});
