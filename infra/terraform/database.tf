# Cloud SQL for PostgreSQL 17 (the application refuses any other major). Private IP only.
resource "google_sql_database_instance" "main" {
  name                = "lms-pg17"
  region              = var.region
  database_version    = "POSTGRES_17"
  deletion_protection = true

  settings {
    # PostgreSQL 17 defaults to the Enterprise Plus edition, which has other (dearer) tiers
    edition                     = "ENTERPRISE"
    tier                        = var.db_tier
    availability_type           = var.db_availability
    disk_type                   = "PD_SSD"
    disk_size                   = 20
    disk_autoresize             = true
    deletion_protection_enabled = true

    ip_configuration {
      ipv4_enabled    = false
      private_network = google_compute_network.main.id
      ssl_mode        = "ENCRYPTED_ONLY"
      # a server certificate that names the instance's DNS name: the application verifies the host name (DB_SSL=verify-full)
      server_ca_mode = "GOOGLE_MANAGED_CAS_CA"
    }

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
      # 18:30 UTC is midnight in India
      start_time                     = "18:30"
      transaction_log_retention_days = 7
      backup_retention_settings {
        retained_backups = 7
      }
    }

    # docs/production-config.md: the planner switches of our functions must never be JIT-compiled, and dates must not move
    database_flags {
      name  = "jit"
      value = "off"
    }
    database_flags {
      name  = "timezone"
      value = "UTC"
    }

    maintenance_window {
      day  = 7
      hour = 20
    }

    insights_config {
      query_insights_enabled = true
    }
  }

  depends_on = [google_service_networking_connection.sql]
}

resource "google_sql_database" "lms" {
  name     = "lms"
  instance = google_sql_database_instance.main.name
}

# The OWNER user is created by hand (docs/deploy-gcp.md): its password never enters the Terraform state.

# The certificate names the instance's DNS name; inside the VPC that name must resolve to the private IP.
resource "google_dns_managed_zone" "sql" {
  name       = "lms-sql"
  dns_name   = google_sql_database_instance.main.dns_name
  visibility = "private"
  private_visibility_config {
    networks {
      network_url = google_compute_network.main.id
    }
  }
}

resource "google_dns_record_set" "sql" {
  managed_zone = google_dns_managed_zone.sql.name
  name         = google_sql_database_instance.main.dns_name
  type         = "A"
  ttl          = 300
  rrdatas      = [google_sql_database_instance.main.private_ip_address]
}
