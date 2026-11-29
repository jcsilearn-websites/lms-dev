output "load_balancer_ip" {
  value       = google_compute_global_address.lb.address
  description = "Point A records for <domain> and *.<domain> here."
}

output "certificate_dns_record" {
  value       = google_certificate_manager_dns_authorization.main.dns_resource_record
  description = "Add this CNAME so the wildcard certificate can be issued and renewed."
}

output "database_host" {
  value       = trimsuffix(google_sql_database_instance.main.dns_name, ".")
  description = "Host to put in DATABASE_URL and DATABASE_APP_URL (the certificate names it)."
}

output "image_repository" {
  value = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.images.repository_id}"
}

output "workload_identity_provider" {
  value = google_iam_workload_identity_pool_provider.github.name
}

output "deployer_service_account" {
  value = google_service_account.app["deployer"].email
}

output "video_bucket" {
  value = google_storage_bucket.video.name
}

output "ledger_bucket" {
  value = google_storage_bucket.ledger.name
}
