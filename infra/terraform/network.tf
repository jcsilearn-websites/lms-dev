resource "google_compute_network" "main" {
  name                    = "lms"
  auto_create_subnetworks = false
  depends_on              = [google_project_service.apis]
}

# Cloud Run reaches the database through this subnet (direct VPC egress, private ranges only: mail and Google APIs leave directly).
resource "google_compute_subnetwork" "run" {
  name                     = "lms-run"
  network                  = google_compute_network.main.id
  region                   = var.region
  ip_cidr_range            = "10.10.0.0/24"
  private_ip_google_access = true
}

resource "google_compute_global_address" "sql_range" {
  name          = "lms-sql-range"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 20
  network       = google_compute_network.main.id
}

resource "google_service_networking_connection" "sql" {
  network                 = google_compute_network.main.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.sql_range.name]
}
