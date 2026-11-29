variable "project_id" {
  type        = string
  description = "Google Cloud project (one project per environment: staging and production)."
}

variable "region" {
  type    = string
  default = "asia-south1"
}

variable "domain" {
  type        = string
  description = "Base domain of the application: colleges are <slug>.<domain>, the platform area admin.<domain>."
}

variable "email_from" {
  type        = string
  description = "Sender address of all e-mail (EMAIL_FROM_DEFAULT); its domain needs SPF, DKIM and DMARC."
}

variable "smtp_host" {
  type = string
}

variable "smtp_port" {
  type    = number
  default = 587
}

variable "sendgrid_webhook_public_key" {
  type        = string
  default     = ""
  description = "Public key of SendGrid's signed event webhook (bounces). Empty: no bounce feed."
}

variable "github_repository" {
  type        = string
  description = "owner/name of the GitHub repository allowed to deploy (Workload Identity Federation)."
}

variable "github_environment" {
  type        = string
  description = "The GitHub environment whose jobs may deploy to this project: staging or production."
}

variable "promotion_reader" {
  type        = string
  default     = ""
  description = "STAGING only: e-mail of the PRODUCTION deployer service account, which copies the images it promotes."
}

variable "deploy_services" {
  type        = bool
  default     = false
  description = "false on the first apply: Cloud Run needs images and secret values to exist first."
}

variable "db_tier" {
  type    = string
  default = "db-custom-2-7680"
}

variable "db_availability" {
  type        = string
  default     = "ZONAL"
  description = "ZONAL, or REGIONAL for a standby in another zone (about twice the database cost)."
}

variable "api_min_instances" {
  type    = number
  default = 1
}

variable "api_max_instances" {
  type        = number
  default     = 8
  description = "api_max_instances x db_pool_max + the worker's pool must stay well below the database's max_connections."
}

variable "db_pool_max" {
  type    = number
  default = 10
}

variable "video_cdn_key_name" {
  type    = string
  default = "k1"
}

variable "video_cdn_key_added" {
  type        = bool
  default     = false
  description = "true once the signed-request key was added to the video backend bucket (docs/deploy-gcp.md): Cloud CDN's reader account exists only then."
}

variable "optional_secrets" {
  type        = list(string)
  default     = []
  description = "Secrets to mount that are only needed in some setups, e.g. [\"METRICS_TOKEN\", \"SENDGRID_API_KEY\"]."
}

variable "ledger_retention_days" {
  type    = number
  default = 2555
}

variable "ledger_retention_locked" {
  type        = bool
  default     = false
  description = "Locking is IRREVERSIBLE. Turn on only after counsel agreed the period (docs/deploy-gcp.md)."
}

variable "images" {
  type = object({ api = string, worker = string, migrate = string, web = string })
  default = {
    api     = ""
    worker  = ""
    migrate = ""
    web     = ""
  }
  description = "Images of the FIRST creation of the services. Later deploys change them outside Terraform."
}
