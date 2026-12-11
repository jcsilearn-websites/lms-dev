---

id: sec-a-09
title: Zero trust
minutes: 90
prerequisites:

- Authentication, authorisation, VPNs and network segmentation

outcomes:

- Explain the tenets of zero trust in NIST SP 800-207
- Analyse an access flow to identify the policy engine, administrator and enforcement point
- Design access policy that uses identity, device and context signals
- Evaluate an organisation's migration steps and the limits of zero trust

---

## Core explanation

### Zero trust architecture

The older model trusted whatever was inside the network boundary: connect by VPN, then reach many things. One stolen credential or infected laptop could then move sideways. **Zero trust** removes the idea that network location grants trust. Every request to a resource is decided on its own evidence, with the least access needed.

**NIST SP 800-207**, _Zero Trust Architecture_, states seven tenets, paraphrased here:

1. All data sources and computing services are resources.
2. All communication is secured regardless of network location.
3. Access to individual resources is granted per session, with least privilege.
4. Access is decided by dynamic policy, including identity, application, asset state, and behavioural and environmental attributes.
5. The enterprise monitors the integrity and security posture of all its assets.
6. Authentication and authorisation are dynamic and strictly enforced before access, with continual re-evaluation.
7. The enterprise collects information about assets, network and communications and uses it to improve.

The logical components are these.

| Component                      | Job                                                     |
| ------------------------------ | ------------------------------------------------------- |
| Policy engine (PE)             | Decides to grant, deny or revoke                        |
| Policy administrator (PA)      | Carries out the decision by opening or closing the path |
| Policy enforcement point (PEP) | Sits in front of the resource and enforces              |

The engine and administrator together form the **policy decision point**. Decisions travel on a **control plane**, application data on a **data plane**. The engine draws on identity management, device inventory, threat intelligence and logs. In real products one service may play several roles, for example an identity-aware proxy that verifies the user and device and forwards the request.

Common implementation approaches focus on **enhanced identity governance** (decisions led by who is asking), **micro-segmentation** (small protected zones with gateways around workloads) and **software defined perimeters** (resources invisible until access is granted).

For planning, the CISA **Zero Trust Maturity Model 2.0** (April 2023) uses five pillars: Identity, Devices, Networks, Applications and Workloads, and Data, with the cross-cutting capabilities Visibility and Analytics, Automation and Orchestration, and Governance. Each pillar progresses through Traditional, Initial, Advanced and Optimal stages. It was written for United States federal agencies but is a useful checklist.

### Designing policy

A policy states **who** (user and role), **what device** (managed, patched, encrypted), **which resource and action**, **context** (time, location, risk signals) and the **result**: allow, deny, or require stronger authentication. Use phishing-resistant authentication (for example FIDO2 passkeys or security keys) for privileged access. Sessions are short and re-checked, and a signal such as a disabled account or a failing device must revoke access, not wait for expiry.

Service-to-service traffic needs the same discipline: each workload has its own identity, often proven with mutual TLS, and is authorised per call.

### Limits and migration

Zero trust is not a product, and SP 800-207 is guidance, not a certification. It does not repair vulnerable applications or stop an authorised user from misusing what they may access. It also concentrates risk: if the identity provider or policy engine fails or is compromised, everything depends on it, so protect it most, plan for failure and keep tightly guarded emergency accounts.

Migrate in steps. Inventory users, devices and resources; map who needs what; strengthen identity and MFA; move one valuable application behind an enforcement point in observe mode; review denials; enforce; repeat. Legacy systems that cannot authenticate modern ways sit behind a gateway meanwhile.

### Rolling out without locking people out

Observe mode means the enforcement point records what it would have denied but still lets the request through. Read those records before enforcing. Some denials are correct, such as an unmanaged personal laptop reaching marks entry. Others show a missing group, an old script that signs in with a shared password, or a device that is managed but not reported by the inventory. Fix each cause rather than adding a broad exception.

Plan support as part of the security design. Staff need to know why a request was refused and what to do next, or they will share accounts and copy files to places with fewer checks. Give exceptions an owner and an end date. Measure the share of resources behind enforcement points, the share of privileged users on phishing-resistant authentication, and how long it takes for a disabled account to lose its live sessions.

Review the exceptions list at a fixed interval and remove entries that are no longer needed. Tell users before enforcement starts, with the date and a way to ask for help.

Publish the results of each step, so that the next application team knows what to expect.

## Worked example

Sutlej University (fictional) replaces VPN access to its marks system. Policy, written as data and evaluated by code:

```python runnable
def decide(r):
    if r["role"] not in ("faculty", "exam_cell"):
        return "deny: role"
    if not (r["managed"] and r["patched"]):
        return "deny: device"
    if r["action"] == "edit" and r["auth"] != "phishing_resistant":
        return "step-up"
    if r["action"] == "edit" and r["hour"] not in range(8, 20):
        return "deny: outside editing hours"
    return "allow"

requests = [
    dict(role="faculty", managed=True, patched=True, action="view", auth="otp", hour=23),
    dict(role="faculty", managed=True, patched=True, action="edit", auth="otp", hour=11),
    dict(role="faculty", managed=False, patched=True, action="view", auth="phishing_resistant", hour=10),
    dict(role="student", managed=True, patched=True, action="view", auth="otp", hour=10),
    dict(role="exam_cell", managed=True, patched=True, action="edit", auth="phishing_resistant", hour=22),
]
for i, r in enumerate(requests, 1):
    print(i, decide(r))
```

Output:

```text
1 allow
2 step-up
3 deny: device
4 deny: role
5 deny: outside editing hours
```

Mapping to components: the web proxy in front of the marks application is the **PEP**; this function plays the **PE**; the code that creates or drops the proxy session is the **PA**; the device inventory and identity provider are inputs. Note that being on campus appears nowhere: it may be one risk signal, never a reason to allow.

## Common mistakes

- Buying a "zero trust" product and keeping a flat network and shared admin accounts.
- Checking identity at sign-in only, with sessions that last for weeks.
- Treating the campus network as trusted in the policy.
- Ignoring service accounts and machine-to-machine traffic.
- Enforcing everything at once, causing outages and permanent bypasses.

## How this is done in industry

Identity teams own sign-in and role data, endpoint teams own device health, network teams segment, and application owners write access rules. Decisions and denials are logged and reviewed. Many programmes start with administrators and remote access, where the gain is highest.

The trade-off is friction and dependence: more checks mean more help desk calls and a more critical identity system. A typical failure pattern is the **exception tunnel**: a legacy tool keeps a broad VPN route "for now", and that route becomes the easiest way around every other control.

## Check yourself

1. Which component decides, and which enforces?
2. Why is campus location not enough for access?
3. Name one thing zero trust does not prevent.

### Answers

1. The policy engine decides; the enforcement point enforces, configured through the policy administrator.
2. An infected or stolen device can be on campus; trust follows evidence about identity and device.
3. Misuse by an authorised user within their permission, or an application vulnerability.

## Do this now

Write policy rows for three roles and one application: device condition, authentication strength, and what revokes a session. It worked if no row uses network location alone.

## Practise it

Design the access flow in the Cyber Security Advanced assignment. The Security Lab (SOC log analysis) helps you see which signals logs can supply.

## Further study

- NIST SP 800-207, Zero Trust Architecture: [nvlpubs.nist.gov](https://nvlpubs.nist.gov/nistpubs/specialpublications/NIST.SP.800-207.pdf)
- CISA Zero Trust Maturity Model 2.0: [cisa.gov](https://www.cisa.gov/sites/default/files/2023-04/zero_trust_maturity_model_v2_508.pdf)
