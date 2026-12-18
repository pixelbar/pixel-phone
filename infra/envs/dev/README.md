# `envs/dev`

The dev environment: module [`pixel-phone`](../../modules/pixel-phone) in resource group `pixel-phone-dev`, state in container `pixel-phone-dev` of `pixelbartfstate`.

```sh
just pull dev        # terraform.tfvars (and .env.dev) from Key Vault
just tf-plan dev
just tf-apply dev    # maintainers, from a laptop; needs rights to write role assignments
```

Settings live in `terraform.tfvars` (gitignored), shared through Key Vault with `just pull dev` / `just push dev`. CI plans with `terraform.example.tfvars`. See [Terraform settings](../../../docs/runbook.md#terraform-settings).

The Container App is created with a placeholder image that answers on port 3000. After the first create, deploys own the image (`just deploy dev`, the Deploy dev workflow) and Terraform ignores it.

Set `HOME_ASSISTANT_RINGING_ENTITY=input_boolean.pixel_phone_ringing_dev` in `.env.dev` when connecting dev to Home Assistant. Apply the app settings with `just config-push dev`.
