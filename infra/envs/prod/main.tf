module "pixel_phone" {
  source = "../../modules/pixel-phone"

  environment              = "prod"
  resource_group_name      = "pixel-phone-prod"
  key_vault_name           = "pixel-phone-prod-kv"
  storage_account_name     = "pixelphoneprodst"
  container_image          = var.container_image
  pixel_principal_id       = var.pixel_principal_id
  maintainer_principal_ids = var.maintainer_principal_ids
  purge_protection_enabled = true
  custom_domains           = var.custom_domains
}
