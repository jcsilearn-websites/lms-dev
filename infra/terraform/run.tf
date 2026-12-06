locals {
  run_count = var.deploy_services ? 1 : 0

  common_env = merge({
    NODE_ENV           = "production"
    APP_BASE_DOMAIN    = var.domain
    # the common sign-in page lives on the apex (docs/adr/0027-common-login.md); the web image is built with the same value
    COMMON_LOGIN_HOSTS = var.domain
    DB_SSL             = "verify-full"
    DB_SSL_CA          = "/secrets/db/server-ca.pem"
    DB_POOL_MAX        = tostring(var.db_pool_max)
    EMAIL_PROVIDER     = "smtp"
    EMAIL_FROM_DEFAULT = var.email_from
    SMTP_HOST          = var.smtp_host
    SMTP_PORT          = tostring(var.smtp_port)
    STORAGE_DRIVER     = "gcs"
    STORAGE_GCS_BUCKET = google_storage_bucket.files.name
    # the erasure ledger: the worker may only create objects in it
    ERASURE_LEDGER_BUCKET = google_storage_bucket.ledger.name
    VIDEO_PROVIDER     = "gcp"
    GCP_PROJECT_ID     = var.project_id
    GCP_REGION         = var.region
    VIDEO_GCS_BUCKET   = google_storage_bucket.video.name
    VIDEO_CDN_KEY_NAME = var.video_cdn_key_name
    LOG_LEVEL          = "info"
  }, var.sendgrid_webhook_public_key == "" ? {} : { SENDGRID_WEBHOOK_PUBLIC_KEY = var.sendgrid_webhook_public_key })

  api_env = merge(local.common_env, {
    # Two proxies stand in front of the API and append to X-Forwarded-For (docs/deploy-gcp.md, "TRUST_PROXY_HOPS"):
    # the load balancer appends "<client>, <load balancer>". The ingress setting below is what makes this number safe.
    TRUST_PROXY      = "true"
    TRUST_PROXY_HOPS = "2"
  })
}

resource "google_cloud_run_v2_service" "api" {
  count    = local.run_count
  name     = "lms-api"
  location = var.region
  # ONLY through the load balancer: a direct call to the run.app address would pass one proxy fewer, and with two trusted
  # hops the caller could then write its own client address
  ingress             = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  deletion_protection = false

  template {
    service_account                  = google_service_account.app["api"].email
    max_instance_request_concurrency = 80
    timeout                          = "300s"
    scaling {
      min_instance_count = var.api_min_instances
      max_instance_count = var.api_max_instances
    }
    vpc_access {
      network_interfaces {
        network    = google_compute_network.main.id
        subnetwork = google_compute_subnetwork.run.id
      }
      egress = "PRIVATE_RANGES_ONLY"
    }
    containers {
      image = var.images.api
      ports {
        container_port = 3000
      }
      resources {
        limits = { cpu = "2", memory = "1Gi" }
      }
      dynamic "env" {
        for_each = local.api_env
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = toset(local.api_secrets)
        content {
          name = env.value
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.app[env.value].secret_id
              version = "latest"
            }
          }
        }
      }
      volume_mounts {
        name       = "db-ca"
        mount_path = "/secrets/db"
      }
      startup_probe {
        http_get {
          path = "/health/ready"
        }
        period_seconds    = 5
        failure_threshold = 12
      }
      liveness_probe {
        http_get {
          path = "/health/live"
        }
        period_seconds = 30
      }
    }
    volumes {
      name = "db-ca"
      secret {
        secret = google_secret_manager_secret.app["DB_SSL_CA"].secret_id
        items {
          version = "latest"
          path    = "server-ca.pem"
        }
      }
    }
  }

  lifecycle {
    # deploys change the image (the pipeline), not Terraform
    ignore_changes = [template[0].containers[0].image, client, client_version, traffic]
  }
  # the database host name must resolve before the first start
  depends_on = [google_secret_manager_secret_iam_member.app, google_dns_record_set.sql, google_sql_database.lms]
}

# The worker runs the job queue and every scheduled job: at least one instance, always with CPU.
resource "google_cloud_run_v2_service" "worker" {
  count               = local.run_count
  name                = "lms-worker"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  deletion_protection = false

  template {
    service_account = google_service_account.app["worker"].email
    scaling {
      min_instance_count = 1
      max_instance_count = 2
    }
    vpc_access {
      network_interfaces {
        network    = google_compute_network.main.id
        subnetwork = google_compute_subnetwork.run.id
      }
      egress = "PRIVATE_RANGES_ONLY"
    }
    containers {
      image = var.images.worker
      ports {
        container_port = 3001
      }
      resources {
        limits            = { cpu = "1", memory = "1Gi" }
        cpu_idle          = false
        startup_cpu_boost = true
      }
      dynamic "env" {
        for_each = local.common_env
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = toset(local.worker_secrets)
        content {
          name = env.value
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.app[env.value].secret_id
              version = "latest"
            }
          }
        }
      }
      volume_mounts {
        name       = "db-ca"
        mount_path = "/secrets/db"
      }
      startup_probe {
        http_get {
          path = "/health/ready"
        }
        period_seconds    = 5
        failure_threshold = 12
      }
      liveness_probe {
        http_get {
          path = "/health/live"
        }
        period_seconds = 30
      }
    }
    volumes {
      name = "db-ca"
      secret {
        secret = google_secret_manager_secret.app["DB_SSL_CA"].secret_id
        items {
          version = "latest"
          path    = "server-ca.pem"
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version, traffic]
  }
  # the database host name must resolve before the first start
  depends_on = [google_secret_manager_secret_iam_member.app, google_dns_record_set.sql, google_sql_database.lms]
}

resource "google_cloud_run_v2_service" "web" {
  count               = local.run_count
  name                = "lms-web"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  deletion_protection = false

  template {
    service_account = google_service_account.app["web"].email
    scaling {
      min_instance_count = 0
      max_instance_count = 4
    }
    containers {
      image = var.images.web
      ports {
        container_port = 8080
      }
      resources {
        limits = { cpu = "1", memory = "256Mi" }
      }
      startup_probe {
        http_get {
          path = "/healthz"
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version, traffic]
  }
}

# The load balancer calls these without an identity token; the ingress setting keeps everybody else out.
resource "google_cloud_run_v2_service_iam_member" "public" {
  for_each = var.deploy_services ? {
    api = google_cloud_run_v2_service.api[0].name
    web = google_cloud_run_v2_service.web[0].name
  } : {}
  name     = each.value
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# Migrations and operator commands, with the OWNER connection. The pipeline runs it before every deploy.
resource "google_cloud_run_v2_job" "migrate" {
  count               = local.run_count
  name                = "lms-migrate"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.app["migrate"].email
      max_retries     = 0
      timeout         = "900s"
      vpc_access {
        network_interfaces {
          network    = google_compute_network.main.id
          subnetwork = google_compute_subnetwork.run.id
        }
        egress = "PRIVATE_RANGES_ONLY"
      }
      containers {
        image = var.images.migrate
        env {
          name  = "NODE_ENV"
          value = "production"
        }
        env {
          name  = "APP_BASE_DOMAIN"
          value = var.domain
        }
        env {
          name  = "DB_SSL"
          value = "verify-full"
        }
        env {
          name  = "DB_SSL_CA"
          value = "/secrets/db/server-ca.pem"
        }
        dynamic "env" {
          for_each = toset(local.migrate_secrets)
          content {
            name = env.value
            value_source {
              secret_key_ref {
                secret  = google_secret_manager_secret.app[env.value].secret_id
                version = "latest"
              }
            }
          }
        }
        volume_mounts {
          name       = "db-ca"
          mount_path = "/secrets/db"
        }
      }
      volumes {
        name = "db-ca"
        secret {
          secret = google_secret_manager_secret.app["DB_SSL_CA"].secret_id
          items {
            version = "latest"
            path    = "server-ca.pem"
          }
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].template[0].containers[0].image, client, client_version]
  }
  # the database host name must resolve before the first start
  depends_on = [google_secret_manager_secret_iam_member.app, google_dns_record_set.sql, google_sql_database.lms]
}

# After a restore, BEFORE the application takes traffic again: erase everybody in the ledger once more (docs/deploy-gcp.md).
# The only identity that may read the ledger. Never run by the pipeline; a person executes it.
resource "google_cloud_run_v2_job" "reapply_erasures" {
  count               = local.run_count
  name                = "lms-reapply-erasures"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.app["ledger-reader"].email
      max_retries     = 0
      timeout         = "3600s"
      vpc_access {
        network_interfaces {
          network    = google_compute_network.main.id
          subnetwork = google_compute_subnetwork.run.id
        }
        egress = "PRIVATE_RANGES_ONLY"
      }
      containers {
        image = var.images.migrate
        args  = ["src/cli/privacy-reapply-erasures.ts", "--yes"]
        dynamic "env" {
          for_each = local.common_env
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = toset(local.api_secrets)
          content {
            name = env.value
            value_source {
              secret_key_ref {
                secret  = google_secret_manager_secret.app[env.value].secret_id
                version = "latest"
              }
            }
          }
        }
        volume_mounts {
          name       = "db-ca"
          mount_path = "/secrets/db"
        }
      }
      volumes {
        name = "db-ca"
        secret {
          secret = google_secret_manager_secret.app["DB_SSL_CA"].secret_id
          items {
            version = "latest"
            path    = "server-ca.pem"
          }
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].template[0].containers[0].image, client, client_version]
  }
  depends_on = [google_secret_manager_secret_iam_member.app, google_dns_record_set.sql, google_sql_database.lms]
}
