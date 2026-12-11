---

id: pbi-a-10
title: Embedded analytics and the REST and XMLA interfaces
minutes: 90
prerequisites:

- HTTP APIs and JSON
- Row-level security and workspaces

outcomes:

- Compare embedding for your customers with embedding for your organisation
- Design secure token issuance that applies row-level security per user
- Choose between the REST API and the XMLA endpoint for a given automation task
- Diagnose failures caused by permissions, limits, capacity settings and token lifetime

---

## Core explanation

### Embedded analytics

**Embedded analytics** puts reports inside your own application. Power BI offers two shapes:

| Aspect                          | For your customers (app owns data) | For your organisation (user owns data) |
| ------------------------------- | ---------------------------------- | -------------------------------------- |
| Audience                        | External users                     | Internal employees                     |
| App signs in as                 | Service principal or master user   | The signed-in user                     |
| Viewer needs a Power BI licence | No                                 | Yes                                    |
| Capacity                        | Required in production             | Depends on licensing                   |

For external users, your **server** authenticates to Microsoft with a **service principal** (an app identity), then asks for an **embed token** limited to specific reports and models (the Generate Token API, version 2), and your page uses the JavaScript SDK with that token. Free trial tokens are for development only; production needs a capacity.

Security design:

- Keep the service principal's secret on the server only. The browser gets a short-lived embed token, never the secret.
- For a model with row-level security, pass an **effective identity** (user name and roles) derived from **your** authenticated session, never from a request parameter. Microsoft notes that a service principal must always provide an identity for an item with an RLS model.
- Separate tenants by workspace where possible; RLS in one shared model is the other approach.
- Token lifetime follows the remaining life of the underlying sign-in token, so the page must **renew** it before expiry.
- Direct Lake models need V2 tokens and, with a service principal, a fixed identity connection.

### REST and XMLA overview

Two automation interfaces, different jobs:

- The **Power BI REST API** manages the service over HTTPS and JSON: workspaces, imports, refresh triggers and history, embed tokens, and `executeQueries`, which runs one DAX query against a model.
- The **XMLA endpoint** is the Analysis Services protocol, reached with a workspace address such as `powerbi://api.powerbi.com/v1.0/myorg/Sales%20Workspace`. It is used by SSMS, Tabular Editor, DAX Studio and libraries to query and, when **read-write** is enabled by a capacity administrator, to change metadata and process individual partitions. It is read-only by default and requires a Premium, Premium Per User, Embedded or Fabric capacity. A write through XMLA means the model can no longer be downloaded as a `.pbix`, so keep the source in Git.

Documented limits for `executeQueries` (as of December 2026): one query and one table per request, up to 100,000 rows or 1,000,000 values, about 15 MB, and 120 requests per minute per user; build permission is required, a tenant setting must allow it, and service principals are not supported for models with RLS or single sign-on.

| Task                                    | Better choice       |
| --------------------------------------- | ------------------- |
| Trigger a refresh from a scheduler      | REST                |
| Reprocess one historical partition      | XMLA                |
| Return a small result to an application | REST executeQueries |
| Edit measures and tables with a tool    | XMLA (read-write)   |
| Issue embed tokens                      | REST                |

### Testing as each user

Row-level security and embedding fail in ways that a developer account never sees, because the developer usually has wide rights. Test with at least two real role identities and one identity that should see nothing. For each, check the totals as well as the visible rows, and try to change what the client controls: the page address, the request body and the filters. The server must ignore all of them when it chooses the identity. Test what happens when a token expires while the page is open, and when the capacity is busy.

Log each token request with the user, the report and the expiry time, but never log the token itself or the client secret. These logs let you answer who could see what at a given time, which is the first question after a suspected exposure.

Keep a short checklist of these tests with the application, and run it again after any change to roles, models or the token service.

## Worked example

Kaveri Retail's dealer portal embeds a sales report. Each dealer must see only their own region. The server flow, written as a request body for the Generate Token API (illustrative identifiers):

```json
{
  "datasets": [{ "id": "11111111-1111-1111-1111-111111111111" }],
  "reports": [{ "id": "22222222-2222-2222-2222-222222222222" }],
  "identities": [
    {
      "username": "dealer.4471@dealers.example.test",
      "roles": ["Dealer"],
      "datasets": ["11111111-1111-1111-1111-111111111111"]
    }
  ]
}
```

The `username` and role come from the portal's session record, and the RLS role filter is `Dealer[Email] = USERPRINCIPALNAME ()`. The browser receives only the token.

A scheduled job that asks the model for a total, through the REST API:

```python docs
import json
import urllib.request

def run_query(token, dataset_id, dax):
    url = f"https://api.powerbi.com/v1.0/myorg/datasets/{dataset_id}/executeQueries"
    body = json.dumps({"queries": [{"query": dax}]}).encode()
    request = urllib.request.Request(
        url,
        data=body,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)["results"][0]["tables"][0]["rows"]
```

Because of the rate limit, a loop over 600 stores calling once per store needs at least 5 minutes at 120 a minute, and one query grouped by store would be better:

```python runnable
stores, limit_per_minute = 600, 120
print("calls one per store:", stores, "-> minutes:", stores / limit_per_minute)
print("calls with one grouped query: 1")
print("rows returned:", stores, "of the 100,000 limit")
```

Output:

```text
calls one per store: 600 -> minutes: 5.0
calls with one grouped query: 1
rows returned: 600 of the 100,000 limit
```

Also note that a response can be successful (status 200) yet incomplete when a limit is exceeded, so check the response for errors.

## Common mistakes

- Putting the client secret in front-end code or in a repository.
- Taking the user name for RLS from a URL or request body that the client controls.
- Not renewing tokens, so dashboards go blank after some time.
- Using `executeQueries` as a bulk export tool.
- Editing a model through XMLA and later expecting to download it as `.pbix`.
- Assuming XMLA writes are possible when the capacity is still read-only.

## How this is done in industry

The application team owns the token service, logs every token issued (user, report, expiry) and rate limits it. The BI team owns models and RLS and tests it as each role. Security review checks which service principal can access which workspaces and applies least privilege. Automation uses REST for operations and XMLA for model management, with the pipeline's own service principal. Capacity sizing considers peak concurrent viewers, tested with realistic load.

Failure patterns: one shared identity without RLS that lets any dealer see everything after a bug; a secret expiring on a weekend; and a report that is fine for 10 users and throttled for 2,000. Monitor token failures and secret expiry dates.

## Check yourself

1. Where must the service principal secret live?
2. A dealer changes the `region` value in the page URL and sees another region. What was designed wrongly?
3. Which interface would you use to reprocess one partition?
4. Why might a successful `executeQueries` response still be incomplete?

### Answers

1. On the server or a secret store, never in the browser.
2. The identity used for RLS came from client-controlled input instead of the authenticated session.
3. XMLA with read-write enabled.
4. Exceeding row, value or size limits returns limited data with an error in the body while the status is 200.

## Do this now

Draw the sequence from "user opens page" to "report rendered", marking which step holds the secret and which holds the token. You know it worked if the secret never appears on the browser side.

## Practise it

Use the Security Lab "secure code review" to practise spotting trust of client input, then the Data Analytics with Power BI Advanced assignment for the embedding design.

## Further study

- Microsoft Learn: Power BI embedded analytics overview
- Microsoft Learn: Generate an embed token
- Microsoft Learn: Datasets - Execute Queries (REST API)
- Microsoft Learn: Semantic model connectivity with the XMLA endpoint
