import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import {
	appSecrets,
	loadSecretsManifest,
	parseSecretsManifest,
	SecretsManifestError,
} from "../../scripts/secrets-manifest.ts";
import { stackVariables } from "../../scripts/secrets-sync-lib.ts";
import { HOSTED_SETTINGS } from "../../src/config.ts";

const read = (file: string) => readFileSync(file, "utf8");

const valid = `
version: 1
secrets:
  - vault: telnyx-api-key
    group: app
    env: TELNYX_API_KEY
    description: A key.
`;

const tooling = `${valid}
  - vault: terraform-tfvars
    group: tooling
    description: The settings.
`;

describe("parseSecretsManifest", () => {
	it("reads a valid manifest", () => {
		const manifest = parseSecretsManifest(valid);
		expect(manifest.secrets.map((s) => s.vault)).toEqual(["telnyx-api-key"]);
	});

	it("refuses text that isn't YAML", () => {
		expect(() => parseSecretsManifest("a: [")).toThrow(/not valid YAML/);
	});

	it("refuses unknown keys and bad names, listing each problem", () => {
		const bad = valid
			.replace("telnyx-api-key", "Telnyx_Key")
			.replace("TELNYX_API_KEY", "telnyx")
			.replace("    description", "    value: oops\n    description");
		const error = (() => {
			try {
				parseSecretsManifest(bad);
			} catch (e) {
				return e as Error;
			}
		})();
		expect(error).toBeInstanceOf(SecretsManifestError);
		expect(error?.message).toMatch(/vault/);
		expect(error?.message).toMatch(/env/);
		expect(error?.message).toMatch(/Unrecognized key/i);
		expect(error?.message).not.toContain("oops");
	});

	it("refuses duplicate vault names and environment variables", () => {
		const twice = `${valid}  - vault: telnyx-api-key\n    group: app\n    env: TELNYX_API_KEY\n    description: Again.\n`;
		expect(() => parseSecretsManifest(twice)).toThrow(/listed twice/);
		expect(() => parseSecretsManifest(twice)).toThrow(/reuses the env TELNYX_API_KEY/);
	});

	it("reads a tooling entry, which has no env, and leaves it out of appSecrets", () => {
		const manifest = parseSecretsManifest(tooling);
		expect(manifest.secrets.map((s) => s.vault)).toEqual(["telnyx-api-key", "terraform-tfvars"]);
		expect(appSecrets(manifest).map((s) => s.vault)).toEqual(["telnyx-api-key"]);
	});

	it("refuses an entry without a group, an app entry without env, and a tooling entry with one", () => {
		expect(() => parseSecretsManifest(valid.replace("    group: app\n", ""))).toThrow(/group/);
		expect(() => parseSecretsManifest(valid.replace("    env: TELNYX_API_KEY\n", ""))).toThrow(
			/env/,
		);
		expect(() =>
			parseSecretsManifest(
				tooling.replace("    group: tooling\n", "    group: tooling\n    env: X\n"),
			),
		).toThrow(/Unrecognized key/i);
	});

	it("says when the file can't be read", () => {
		expect(() => loadSecretsManifest("does/not/exist.yaml")).toThrow(/cannot read/);
	});
});

describe("hosted configuration agrees with its examples and infrastructure", () => {
	const manifest = loadSecretsManifest();
	const appKeys = [...HOSTED_SETTINGS, ...appSecrets(manifest).map((secret) => secret.env)];

	it("is valid", () => {
		expect(manifest.secrets.length).toBeGreaterThan(0);
	});

	it("lists every hosted app setting in .env.example and the configuration reference", () => {
		const example = parseEnv(read(".env.example").replace(/^# ([A-Z][A-Z0-9_]+=)/gm, "$1"));
		const reference = read("docs/architecture.md");
		for (const key of appKeys) {
			expect(example, key).toHaveProperty(key);
			expect(reference, key).toContain(`\`${key}\``);
		}
	});

	it("keeps app settings and credentials out of Terraform inputs and env wiring", () => {
		const locals = read("infra/modules/pixel-phone/locals.tf");
		const appInputs = [
			...appKeys.map((key) => key.toLowerCase()),
			"telnyx_enabled",
			"accept_api_enabled",
			"sentry_enabled",
			"extra_env",
		];
		for (const key of appKeys) expect(locals, key).not.toMatch(new RegExp(`\\b${key}\\s*=`));
		for (const dir of ["infra/envs/dev", "infra/envs/prod", "infra/modules/pixel-phone"]) {
			const { all } = stackVariables(read(`${dir}/variables.tf`));
			for (const key of appInputs) expect(all.has(key), `${dir}: ${key}`).toBe(false);
		}
	});

	it("reads every app secret's variable in src/config.ts", () => {
		const config = read("src/config.ts");
		for (const secret of appSecrets(manifest))
			expect(config, secret.env).toMatch(new RegExp(`\\b${secret.env}:`));
	});

	it("describes every secret in the runbook", () => {
		const runbook = read("docs/runbook.md");
		for (const secret of manifest.secrets) {
			expect(runbook, secret.vault).toContain(`\`${secret.vault}\``);
			if (secret.group === "app") expect(runbook, secret.env).toContain(`\`${secret.env}\``);
		}
	});
});
