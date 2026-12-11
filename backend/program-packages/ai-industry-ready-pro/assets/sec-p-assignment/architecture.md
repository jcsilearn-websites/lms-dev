## Saffron Cart (fictional online grocery)

- Web and mobile clients call `api.saffroncart.example.com` through a load balancer with a web application firewall in monitor-only mode.
- The API service (one container, 2 replicas) uses PostgreSQL in a private subnet 10.30.2.0/24.
- Product images: staff may give an image URL and the API downloads it and stores it in object storage.
- An internal admin service listens on 10.30.1.5:8080 and trusts any caller inside the network.
- Customers see orders at `/api/orders/{id}`. Order ids are sequential integers.
- Support agents use the same API with a `support` role.
- A deployment robot uses the cloud role `deploy-bot` (see `iam-policy.json`).
- Application logs go to a central store kept for 30 days. Database queries are not logged.
