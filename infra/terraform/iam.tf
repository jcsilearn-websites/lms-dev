# One identity per job, each with only what it needs (no project-wide editor, no key files).

locals {
  # Every secret of docs/production-config.md. Terraform creates the ENTRIES; values are added by hand and never enter the state.
  all_secrets = [
    "DATABASE_URL",
    "DATABASE_APP_URL",
    "LMS_APP_PASSWORD",
    "DB_SSL_CA",
    "SIGNING_KEYS",
    "SUPPRESSION_HASH_KEYS",
    "MFA_ENCRYPTION_KEYS",
    "VIDEO_CDN_KEY",
    "METRICS_TOKEN",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SENDGRID_API_KEY",
    "STORAGE_SIGNING_SECRET",
    "VIDEO_SIGNING_SECRET",
    "NOTIFY_SIGNING_SECRET",
    "DEADLINE_RECEIPT_SECRET",
    "ADMIN_PASSWORD",
  ]
  shared_secrets = concat(
    ["DATABASE_APP_URL", "SIGNING_KEYS", "SUPPRESSION_HASH_KEYS", "VIDEO_CDN_KEY", "SMTP_USER", "SMTP_PASSWORD"],
    var.optional_secrets,
  )
  api_secrets     = concat(local.shared_secrets, ["MFA_ENCRYPTION_KEYS"])
  worker_secrets  = local.shared_secrets
  migrate_secrets = ["DATABASE_URL", "DATABASE_APP_URL", "LMS_APP_PASSWORD"]

  secret_access = merge(
    { for s in concat(local.api_secrets, ["DB_SSL_CA"]) : "api/${s}" => { account = "api", secret = s } },
    { for s in concat(local.worker_secrets, ["DB_SSL_CA"]) : "worker/${s}" => { account = "worker", secret = s } },
    # ADMIN_PASSWORD: mounted on the job only while the first platform administrator is created (docs/deploy-gcp.md)
    { for s in concat(local.migrate_secrets, ["DB_SSL_CA", "ADMIN_PASSWORD"]) : "migrate/${s}" => { account = "migrate", secret = s } },
    # the job that re-applies erasures after a restore starts the application's modules, under the identity that may READ the ledger
    { for s in concat(local.api_secrets, ["DB_SSL_CA"]) : "ledger-reader/${s}" => { account = "ledger-reader", secret = s } },
  )
}

resource "google_secret_manager_secret" "app" {
  for_each  = toset(local.all_secrets)
  secret_id = each.value
  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
  depends_on = [google_project_service.apis]
}

resource "google_service_account" "app" {
  for_each     = toset(["api", "worker", "web", "migrate", "ledger-reader", "deployer"])
  account_id   = "lms-${each.value}"
  display_name = "LMS ${each.value}"
  depends_on   = [google_project_service.apis]
}

resource "google_secret_manager_secret_iam_member" "app" {
  for_each  = local.secret_access
  secret_id = google_secret_manager_secret.app[each.value.secret].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.app[each.value.account].email}"
}

resource "google_storage_bucket_iam_member" "files" {
  for_each = toset(["api", "worker"])
  bucket   = google_storage_bucket.files.name
  role     = "roles/storage.objectAdmin"
  member   = "serviceAccount:${google_service_account.app[each.value].email}"
}

resource "google_storage_bucket_iam_member" "video" {
  for_each = toset(["api", "worker"])
  bucket   = google_storage_bucket.video.name
  role     = "roles/storage.objectAdmin"
  member   = "serviceAccount:${google_service_account.app[each.value].email}"
}

# signed upload / download URLs: the API signs as ITSELF through IAM signBlob (no key file, no HMAC key)
resource "google_service_account_iam_member" "api_signs_urls" {
  service_account_id = google_service_account.app["api"].name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.app["api"].email}"
}

resource "google_project_iam_member" "worker_transcoder" {
  project = var.project_id
  role    = "roles/transcoder.admin"
  member  = "serviceAccount:${google_service_account.app["worker"].email}"
}

# write-only: the application can add ledger entries, never read, change or delete them
resource "google_storage_bucket_iam_member" "ledger_writer" {
  bucket = google_storage_bucket.ledger.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.app["worker"].email}"
}

resource "google_storage_bucket_iam_member" "ledger_reader" {
  bucket = google_storage_bucket.ledger.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.app["ledger-reader"].email}"
}

resource "google_storage_bucket_iam_member" "cdn_fill" {
  count  = var.video_cdn_key_added ? 1 : 0
  bucket = google_storage_bucket.video.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:service-${data.google_project.this.number}@cloud-cdn-fill.iam.gserviceaccount.com"
}

# ---------------------------------------------------------------- GitHub Actions through Workload Identity Federation

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  depends_on                = [google_project_service.apis]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github"
  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.repository" = "assertion.repository"
  }
  # only jobs of THIS repository running in THIS GitHub environment (production's environment requires an approval)
  attribute_condition = "assertion.repository == '${var.github_repository}' && assertion.sub == 'repo:${var.github_repository}:environment:${var.github_environment}'"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "github" {
  service_account_id = google_service_account.app["deployer"].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/${var.github_repository}"
}

resource "google_artifact_registry_repository_iam_member" "deployer" {
  repository = google_artifact_registry_repository.images.name
  location   = var.region
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.app["deployer"].email}"
}

resource "google_artifact_registry_repository_iam_member" "promotion" {
  count      = var.promotion_reader == "" ? 0 : 1
  repository = google_artifact_registry_repository.images.name
  location   = var.region
  role       = "roles/artifactregistry.reader"
  member     = "serviceAccount:${var.promotion_reader}"
}

resource "google_project_iam_member" "deployer_run" {
  project = var.project_id
  role    = "roles/run.developer"
  member  = "serviceAccount:${google_service_account.app["deployer"].email}"
}

resource "google_service_account_iam_member" "deployer_acts_as" {
  for_each           = toset(["api", "worker", "web", "migrate", "ledger-reader"])
  service_account_id = google_service_account.app[each.value].name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.app["deployer"].email}"
}
