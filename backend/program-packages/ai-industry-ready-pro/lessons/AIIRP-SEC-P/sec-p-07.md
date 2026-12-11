---

id: sec-p-07
title: Cloud IAM and misconfiguration
minutes: 75
prerequisites:

- Authentication and sessions basics
- Familiarity with any cloud console is helpful

outcomes:

- Explain principals, policies, roles and the evaluation order of cloud IAM
- Analyse an IAM policy for excessive permissions and rewrite it for least privilege
- Diagnose common cloud misconfigurations and their detection signals
- Design preventive guardrails and monitoring for a cloud account

---

## Core explanation

### Cloud IAM

**IAM** (identity and access management) decides who can do what on which cloud resource. The vocabulary below is AWS-style; other providers use similar ideas with different names.

- **Principal**: who is asking (a user, a role, a service).
- **Action**: the operation, such as `s3:GetObject`.
- **Resource**: the target, such as a bucket or its objects.
- **Condition**: extra limits (source network, MFA present, encrypted transport).
- **Policy**: a document of allow and deny statements.
- **Role**: an identity assumed temporarily that issues short-lived credentials.

Evaluation follows three rules (as documented by AWS): by default a request is **implicitly denied**; an **allow** grants it; an **explicit deny** overrides any allow. Further layers such as organisation-level service control policies and permission boundaries only narrow what is allowed.

**Least privilege** means granting only the actions, on only the resources, for only the time needed. Prefer roles with short-lived credentials over long-lived access keys. Give workloads their own roles instead of sharing one. Require MFA for people. Remove unused identities and permissions; access reviews catch what accumulates.

The **shared responsibility** idea: the provider secures the underlying infrastructure; you are responsible for your identities, data, configuration and often the operating system.

### Cloud misconfiguration

Many cloud incidents are not clever exploits but settings left open. Typical ones:

| Misconfiguration                  | Detection                                      | Fix                                        |
| --------------------------------- | ---------------------------------------------- | ------------------------------------------ |
| Public storage bucket             | Posture scan; access logs from unknown sources | Block public access at account level       |
| Database port open to 0.0.0.0/0   | Inventory of security group rules              | Allow only the application's network       |
| Long-lived keys in code or images | Secret scanning; key age report                | Roles, secret manager, rotation            |
| Wildcard permissions              | Policy analysis                                | Narrow actions and resources               |
| Audit logging off                 | Alert on trail changes                         | Organisation-wide logging, protected store |
| No MFA on privileged account      | Identity report                                | Enforce MFA                                |

**Cloud security posture management (CSPM)** tools check configurations continuously against rules and report drift. **Infrastructure as code** (for example Terraform) lets you review a change before it exists and scan it in the pipeline, which is cheaper than fixing a live exposure.

Detection signals worth alerting on: a policy that grants `*`, a bucket becoming public, logging being stopped, a new access key for a privileged user, sign-in from an unusual region, and API calls from an identity that never made them before.

Two refinements help in practice. First, conditions can tie access to context, for example requiring MFA for deletion or allowing calls only from the organisation's network; test them, because a condition key that is misspelled or absent can make a statement behave differently from what you meant. Second, separate duties: the identity that writes audit logs should not be able to delete them, and the person who can grant a permission should not be the only one who reviews grants. For a CI pipeline, prefer short-lived federated credentials bound to a specific repository and branch, so that a copied token is useless elsewhere and soon expires.

Review access as a routine, not as a response to an incident. For each role ask who uses it, when it was last used and which permissions were never exercised. Remove what is unused, replace long-lived keys with short-lived credentials where the platform allows it, and keep an alert on changes to public access settings. Record the owner of every exception together with the date on which it must be reviewed again.

## Worked example

A fictional college, Meridian Institute of Technology, gives its report service this policy. All names are invented.

```json
{
  "Version": "2012-10-17",
  "Statement": [{ "Effect": "Allow", "Action": "s3:*", "Resource": "*" }]
}
```

The service only needs to read objects under `reports/` in one bucket. The least-privilege version also denies unencrypted transport:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::meridian-reports-example/reports/*"
    },
    {
      "Effect": "Deny",
      "Action": "s3:*",
      "Resource": "*",
      "Condition": { "Bool": { "aws:SecureTransport": "false" } }
    }
  ]
}
```

The impact of the first policy is the **blast radius**: if the service's credentials leak, every bucket can be read and deleted. The second limits it to reading report files.

A toy evaluator shows the order of decisions. Real IAM has many more rules.

```python runnable
from fnmatch import fnmatchcase

policy = [
    ("Allow", "s3:GetObject", "reports/*", None),
    ("Deny", "s3:*", "*", "insecure"),
]

def decide(action, resource, secure):
    allowed = False
    for effect, act, res, cond in policy:
        if not (fnmatchcase(action, act) and fnmatchcase(resource, res)):
            continue
        if cond == "insecure" and secure:
            continue
        if effect == "Deny":
            return "explicit deny"
        allowed = True
    return "allow" if allowed else "implicit deny"

print(decide("s3:GetObject", "reports/a.pdf", True))
print(decide("s3:GetObject", "reports/a.pdf", False))
print(decide("s3:DeleteObject", "reports/a.pdf", True))
print(decide("s3:GetObject", "salaries/b.csv", True))
```

Output:

```text
allow
explicit deny
implicit deny
implicit deny
```

An audit line that should raise an alert (invented, shortened):

```text
2026-11-12T03:11:09Z user=ci-deploy action=PutBucketPolicy bucket=meridian-reports-example
principal="*" source=198.51.100.77
```

A deployment identity made a bucket policy that grants access to everyone, at night, from an address outside the pipeline. Response: restore public access blocking, rotate the identity's credentials, review what it did, and check storage access logs for reads since the change.

## Common mistakes

- Granting `*` "temporarily" and never narrowing it.
- Sharing one administrator account among the team, which destroys accountability.
- Committing access keys to a repository. Deleting the file does not remove history: revoke the key.
- Assuming "private by default" means private now; someone may have changed it.
- Turning on logging but nobody reads or protects the logs.

## How this is done in industry

Organisations separate production, test and sandbox into different accounts or projects, apply organisation-wide guardrails (such as forbidding public buckets or disabling logging), issue people access through a single sign-on with MFA, and grant elevated rights just in time. Pipelines use workload identity federation rather than stored keys.

The trade-off is friction: very tight policies slow developers, so teams start from observed usage, tools suggest narrower policies, and denials are reviewed quickly. A common failure pattern: a key meant for a test script has production rights, is copied into a laptop and a repository, and is found by automated scanners long after the author has left.

## Check yourself

1. Two policies apply, one allows `s3:DeleteObject`, another denies it. What happens?
2. Why prefer roles to access keys?
3. A key was committed and then removed in a new commit. What is the right action?

### Answers

1. The request is denied; an explicit deny wins over any allow.
2. Roles issue short-lived credentials that expire and are not stored in code.
3. Revoke or rotate the key immediately and check its use. The value remains in history and may have been copied.

## Do this now

Add `("Allow", "s3:PutObject", "reports/*", None)` to the toy policy and predict `decide` for a write over plain transport. You are right if it prints `explicit deny`.

## Practise it

The Cyber Security Practitioner assignment asks you to rewrite an over-broad policy and explain the detection you would add. The "Security Lab" secure code review task includes hard-coded secrets to spot.

## Further study

- AWS IAM User Guide, policy evaluation logic: [docs.aws.amazon.com](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html)
- Google Cloud documentation: IAM overview.
- CIS Benchmarks for cloud providers.
