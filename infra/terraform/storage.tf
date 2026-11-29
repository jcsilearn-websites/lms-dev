locals {
  bucket_prefix = var.project_id
}

# Course files and submissions: the application's `gcs` storage driver.
resource "google_storage_bucket" "files" {
  name                        = "${local.bucket_prefix}-files"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  versioning {
    enabled = true
  }
  # The browser uploads and reads through signed URLs from a college's own host. Cloud Storage cannot list "every subdomain",
  # so any origin may ASK; only the signature in the URL grants anything, and no cookie is ever sent.
  cors {
    origin          = ["*"]
    method          = ["GET", "HEAD", "PUT"]
    response_header = ["content-type", "content-length", "content-disposition", "x-goog-content-length-range"]
    max_age_seconds = 3600
  }
  lifecycle_rule {
    condition {
      days_since_noncurrent_time = 30
    }
    action {
      type = "Delete"
    }
  }
}

# Video originals and renditions. Private; Cloud CDN reads it with its own account for signed requests only.
resource "google_storage_bucket" "video" {
  name                        = "${local.bucket_prefix}-video"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  lifecycle_rule {
    condition {
      age = 7
    }
    action {
      type = "AbortIncompleteMultipartUpload"
    }
  }
}

# Logical database backups (personal data): deleted at 30 days, the window the erasure screens state.
resource "google_storage_bucket" "backups" {
  name                        = "${local.bucket_prefix}-db-backups"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  lifecycle_rule {
    condition {
      age = 30
    }
    action {
      type = "Delete"
    }
  }
}

# The erasure ledger: apart from the backups, versioned, retention-locked, write-only for the application.
resource "google_storage_bucket" "ledger" {
  name                        = "${local.bucket_prefix}-erasure-ledger"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  versioning {
    enabled = true
  }
  retention_policy {
    retention_period = var.ledger_retention_days * 86400
    is_locked        = var.ledger_retention_locked
  }
  lifecycle {
    prevent_destroy = true
  }
}
