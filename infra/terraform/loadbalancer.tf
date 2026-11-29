# One global HTTPS load balancer: /api/* -> API, /video/* -> the video bucket through Cloud CDN (signed cookies), everything
# else -> the SPA through Cloud CDN. No path or Host rewrite: the application resolves the college from Host.

resource "google_compute_global_address" "lb" {
  name       = "lms-lb"
  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------- wildcard certificate (DNS authorisation)

resource "google_certificate_manager_dns_authorization" "main" {
  name       = "lms-dns-auth"
  domain     = var.domain
  depends_on = [google_project_service.apis]
}

resource "google_certificate_manager_certificate" "main" {
  name = "lms-wildcard"
  managed {
    domains            = [var.domain, "*.${var.domain}"]
    dns_authorizations = [google_certificate_manager_dns_authorization.main.id]
  }
}

resource "google_certificate_manager_certificate_map" "main" {
  name       = "lms"
  depends_on = [google_project_service.apis]
}

resource "google_certificate_manager_certificate_map_entry" "main" {
  for_each     = { apex = var.domain, wildcard = "*.${var.domain}" }
  name         = "lms-${each.key}"
  map          = google_certificate_manager_certificate_map.main.name
  certificates = [google_certificate_manager_certificate.main.id]
  hostname     = each.value
}

# ---------------------------------------------------------------- video: backend bucket behind Cloud CDN

resource "google_compute_backend_bucket" "video" {
  name        = "lms-video"
  bucket_name = google_storage_bucket.video.name
  enable_cdn  = true
  cdn_policy {
    cache_mode = "CACHE_ALL_STATIC"
    # how long the edge keeps a segment of a signed request; the signature is still checked on every request
    signed_url_cache_max_age_sec = 3600
  }
  custom_response_headers = [
    "X-Content-Type-Options: nosniff",
    "Referrer-Policy: no-referrer",
    "Content-Security-Policy: default-src 'none'; sandbox",
  ]
  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------- Cloud Run behind serverless NEGs

resource "google_compute_region_network_endpoint_group" "run" {
  for_each              = var.deploy_services ? toset(["api", "web"]) : toset([])
  name                  = "lms-${each.value}"
  region                = var.region
  network_endpoint_type = "SERVERLESS"
  cloud_run {
    service = "lms-${each.value}"
  }
  depends_on = [google_cloud_run_v2_service.api, google_cloud_run_v2_service.web]
}

resource "google_compute_backend_service" "api" {
  count                 = local.run_count
  name                  = "lms-api"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  backend {
    group = google_compute_region_network_endpoint_group.run["api"].id
  }
  log_config {
    enable      = true
    sample_rate = 0.1
  }
}

resource "google_compute_backend_service" "web" {
  count                 = local.run_count
  name                  = "lms-web"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  enable_cdn            = true
  compression_mode      = "AUTOMATIC"
  cdn_policy {
    # the SPA's own headers decide: hashed assets for a year, the HTML revalidated, sw.js and sw-control.json never stored
    cache_mode = "USE_ORIGIN_HEADERS"
    cache_key_policy {
      include_host         = true
      include_protocol     = true
      include_query_string = false
    }
  }
  backend {
    group = google_compute_region_network_endpoint_group.run["web"].id
  }
}

resource "google_compute_url_map" "main" {
  count           = local.run_count
  name            = "lms"
  default_service = google_compute_backend_service.web[0].id

  host_rule {
    hosts        = ["*"]
    path_matcher = "app"
  }

  path_matcher {
    name            = "app"
    default_service = google_compute_backend_service.web[0].id

    path_rule {
      paths   = ["/api", "/api/*"]
      service = google_compute_backend_service.api[0].id
    }
    path_rule {
      paths   = ["/video/*"]
      service = google_compute_backend_bucket.video.id
    }
  }
}

resource "google_compute_ssl_policy" "modern" {
  name            = "lms-modern"
  profile         = "MODERN"
  min_tls_version = "TLS_1_2"
  depends_on      = [google_project_service.apis]
}

resource "google_compute_target_https_proxy" "main" {
  count           = local.run_count
  name            = "lms"
  url_map         = google_compute_url_map.main[0].id
  certificate_map = "//certificatemanager.googleapis.com/${google_certificate_manager_certificate_map.main.id}"
  ssl_policy      = google_compute_ssl_policy.modern.id
}

resource "google_compute_global_forwarding_rule" "https" {
  count                 = local.run_count
  name                  = "lms-https"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb.id
  port_range            = "443"
  target                = google_compute_target_https_proxy.main[0].id
}

# port 80 only redirects
resource "google_compute_url_map" "redirect" {
  count = local.run_count
  name  = "lms-redirect"
  default_url_redirect {
    https_redirect = true
    strip_query    = false
  }
}

resource "google_compute_target_http_proxy" "redirect" {
  count   = local.run_count
  name    = "lms-redirect"
  url_map = google_compute_url_map.redirect[0].id
}

resource "google_compute_global_forwarding_rule" "http" {
  count                 = local.run_count
  name                  = "lms-http"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb.id
  port_range            = "80"
  target                = google_compute_target_http_proxy.redirect[0].id
}
