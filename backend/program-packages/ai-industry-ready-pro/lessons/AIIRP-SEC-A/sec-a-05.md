---

id: sec-a-05
title: Cloud security architecture
minutes: 90
prerequisites:

- Basic cloud services, such as virtual machines and object storage

outcomes:

- Explain how responsibility is split between provider and customer for different service models
- Analyse IAM policies to determine the effective permission of a request
- Design a least-privilege and account-separation structure for a small system
- Evaluate posture findings and prioritise them by exposure and impact

---

## Core explanation

### Shared responsibility and least privilege

Cloud providers secure the infrastructure that runs their services (security **of** the cloud). Customers secure what they put on it (security **in** the cloud). The boundary moves with the service.

| Service model                 | Provider handles                     | You still handle                                 |
| ----------------------------- | ------------------------------------ | ------------------------------------------------ |
| Virtual machine               | Facilities, hardware, virtualisation | Guest OS patches, firewall rules, app, data, IAM |
| Managed container or database | Also the OS and platform             | Configuration, access, data, network exposure    |
| SaaS                          | Also the application                 | Users, sharing settings, your data               |

Your data and your identities are always yours to protect.

**Least privilege** means each identity gets only the actions, on only the resources, under only the conditions, that its job needs, and only for as long as needed. In practice:

- Humans sign in through single sign-on with multi-factor authentication and assume roles for short sessions.
- Workloads use **roles with temporary credentials**, not long-lived access keys in files.
- Policies name specific actions and resources; avoid `*`.
- Permissions are reviewed against what was actually used.

Policy evaluation in AWS (other providers differ in detail) follows these rules. Everything starts as an implicit deny. An allow grants. **An explicit deny overrides any allow.** Organisation-level service control policies and permission boundaries do not grant anything; they **cap** what can be granted, so the effective permission is the intersection with them. Within one account, identity-based and resource-based policies add up.

### Architecture patterns

- **Separate accounts or projects** per environment and per sensitive workload, so that a mistake in test cannot reach production data. This limits the **blast radius**.
- **Network segmentation**: public subnets only for load balancers; databases have no public address; private paths to provider services.
- **Encryption** at rest and in transit with managed keys, and key access separated from data access.
- **Central logging** into an account that workload administrators cannot modify.
- **Guardrails as code**: infrastructure defined in files, reviewed and scanned before apply.

### Cloud security posture management

**Cloud security posture management (CSPM)** tools read configuration through the provider's API and compare it with rules: public storage buckets, security groups open to `0.0.0.0/0` on administration ports, keys unrotated, logging disabled, missing MFA. They detect **drift**, a change made outside the reviewed code. They do not see vulnerabilities inside your application, and they produce many findings, so prioritisation is the skill.

Rank a finding by asking: Is it reachable from the internet? What data or privilege is behind it? Is it combined with another weakness (for example a public host that also has a broad role)? Is there a compensating control? Combinations (an _attack path_) matter more than single settings.

### Reading a policy in order

When you work out whether a request is allowed, follow the same steps every time. First look for an explicit deny that matches the action and resource; if there is one, stop. Next check that some statement allows it, remembering that a wildcard may allow far more than the author intended. Then apply every cap, such as an organisation policy or a permission boundary, which can only remove permission. Write the result down with the statement that decided it, so that a colleague can check your reasoning. Test your conclusion with the provider's policy simulator where one is available, since real evaluation has conditions that a short review can miss.

Review access over time as well. Remove permissions that logs show are never used, set an expiry on temporary grants, and treat any new wildcard in a change request as something that needs a written reason.

Do this with the owner of the workload present, because only the owner knows which permissions the job really needs.

## Worked example

A role for a report generator at a fictional retailer, Nilgiri Mart:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "ReadAll", "Effect": "Allow", "Action": "s3:*", "Resource": "*" },
    {
      "Sid": "NoPayroll",
      "Effect": "Deny",
      "Action": "s3:*",
      "Resource": "arn:aws:s3:::nm-payroll/*"
    }
  ]
}
```

The role can delete any object in any bucket except objects in `nm-payroll`. The deny wins for payroll objects, but the allow is far too wide: the job only reads sales files. A least-privilege version:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": ["s3:GetObject"], "Resource": "arn:aws:s3:::nm-sales/daily/*" },
    { "Effect": "Allow", "Action": ["s3:PutObject"], "Resource": "arn:aws:s3:::nm-reports/*" }
  ]
}
```

A simplified evaluator (real engines have many more rules):

```python runnable
from fnmatch import fnmatchcase

def decide(policy, boundary, action, resource):
    def hit(s):
        return fnmatchcase(action, s[1]) and fnmatchcase(resource, s[2])
    if any(s[0] == "Deny" and hit(s) for s in policy):
        return "explicit deny"
    if not any(s[0] == "Allow" and hit(s) for s in policy):
        return "implicit deny"
    if boundary and not any(fnmatchcase(action, b) for b in boundary):
        return "denied by boundary"
    return "allow"

policy = [("Allow", "s3:*", "*"), ("Deny", "s3:*", "nm-payroll/*")]
boundary = ["s3:Get*", "s3:List*"]
for action, res in [("s3:GetObject", "nm-sales/a.csv"),
                    ("s3:DeleteObject", "nm-sales/a.csv"),
                    ("s3:GetObject", "nm-payroll/p.csv"),
                    ("ec2:RunInstances", "any")]:
    print(f"{action:18} {res:17} {decide(policy, boundary, action, res)}")
```

Output:

```text
s3:GetObject       nm-sales/a.csv    allow
s3:DeleteObject    nm-sales/a.csv    denied by boundary
s3:GetObject       nm-payroll/p.csv  explicit deny
ec2:RunInstances   any               implicit deny
```

The delete is allowed by the policy and still refused, because the boundary lists only read and list actions.

Now prioritise three posture findings: (A) a bucket with public read containing a company logo; (B) a database with no public address but encryption at rest off; (C) a virtual machine with SSH open to the internet **and** a role that can read all buckets. C comes first: it is reachable and a compromise reaches data. B is next (compliance and loss of media). A may be intended and can be recorded as an accepted exception with an owner.

## Common mistakes

- Assuming the provider backs up, patches or secures your configuration.
- Treating a permission boundary or service control policy as a grant.
- Creating long-lived access keys for a server that could use a role.
- Sorting findings by count or by the tool's severity alone, without exposure and data context.
- Fixing drift in the console, so the next deployment brings the mistake back.

## How this is done in industry

A cloud platform team builds a **landing zone**: account structure, central identity, logging and guardrails. Application teams receive accounts with these in place. Findings go to the owning team's backlog with a deadline by severity. Architects hold design reviews for new internet exposure and cross-account access.

The trade-off is central control against team speed: guardrails that block everything push people to ask for broad exceptions. A frequent failure pattern is a **forgotten resource**: a test bucket or key created for a demo stays public or active for months, because no one owned it. Tags naming an owner and expiry reduce this.

## Check yourself

1. In a managed database service, name one duty that stays with you.
2. An SCP allows only S3 read actions and an identity policy allows `s3:*`. What can the user do?
3. Why send logs to a separate account?

### Answers

1. Access control, network exposure, configuration or the data itself.
2. Only the read actions, since the result is the intersection.
3. So that someone who compromises the workload cannot erase the record.

## Do this now

Rewrite a policy with `"Action": "*"` for a job that reads one folder and writes one file. It worked if every action and resource is named.

## Practise it

Use the Security Lab (secure code review) to review infrastructure and policy text with care, and design the account layout for the Cyber Security Advanced assignment.

## Further study

- AWS Shared Responsibility Model: [aws.amazon.com](https://aws.amazon.com/compliance/shared-responsibility-model/)
- AWS IAM, Policy evaluation logic: [docs.aws.amazon.com](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html)
- The equivalent IAM documentation of Google Cloud or Microsoft Azure, which evaluate policies differently.
