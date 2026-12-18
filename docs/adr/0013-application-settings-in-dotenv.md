# 0013. Application settings in dotenv

* Status: accepted
* Supersedes the application settings portion of [ADR 0012](0012-tfvars-in-key-vault.md)

## Context

Enabling an integration required values in `.env.<env>` and a feature switch in the shared `terraform.tfvars`. Recording names and some other app settings also had separate Terraform variables.

## Decision

- Use `.env` for local runs and `.env.<env>` for hosted app settings. The presence of validated settings enables each integration.
- `just config-pull <env>` imports the configured Container App settings and their referenced credentials. `just config-push <env>` validates the effective app configuration, writes credentials to Key Vault and updates the Container App environment. Existing revisions and older images still receive the same environment variables and Key Vault references.
- Terraform provisions the Azure resources and seeds the app's infrastructure environment variables on creation. It ignores the container environment list and secret references after creation, so infrastructure applies preserve app configuration. The infrastructure tfvars sharing procedure in ADR 0012 still applies.

## Consequences

- Existing environments can import their deployed values before removing old keys from the shared tfvars. An app setting change can create a new revision without applying Terraform.
- When replacing a Container App, restore its settings with `just config-push <env>`. If an infrastructure change alters the listening port, identity or storage names on an existing app, update the matching container environment variables with that change.
