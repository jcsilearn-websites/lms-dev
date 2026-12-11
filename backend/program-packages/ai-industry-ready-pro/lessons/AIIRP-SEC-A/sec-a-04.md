---

id: sec-a-04
title: Container and Kubernetes security
minutes: 90
prerequisites:

- Linux users and permissions
- Basic Docker and Kubernetes vocabulary

outcomes:

- Explain what isolates a container and why that isolation is weaker than a virtual machine
- Analyse a pod manifest for privilege and exposure risks
- Configure restrictive security contexts, network policies and access control
- Evaluate how images, secrets and runtime monitoring limit the damage of a compromise

---

## Core explanation

### Container security

A container is an ordinary process group that the Linux kernel isolates with **namespaces** (separate views of processes, network, mounts), **cgroups** (resource limits), **capabilities** (pieces of root power that can be dropped) and filters such as **seccomp** (which system calls are allowed). All containers on a host **share one kernel**. A virtual machine has its own kernel behind a hypervisor, so a kernel flaw or a badly configured container is a larger risk to neighbours than the same flaw inside one virtual machine.

Think in four places where risk enters (NIST SP 800-190 gives a fuller treatment of container risks):

| Stage    | Risk                          | Control                                     |
| -------- | ----------------------------- | ------------------------------------------- |
| Image    | Vulnerable or unknown content | Minimal base, scan, pin by digest, sign     |
| Registry | Tampering, stale images       | Access control, admission checks            |
| Runtime  | Excess privilege              | Non-root, drop capabilities, read-only root |
| Host     | Kernel and daemon exposure    | Patch, restrict the runtime socket          |

Three habits matter most. First, do not run as root inside the container. Second, never mount the container runtime socket (for example `docker.sock`) into an application container, because whoever controls the socket controls the host. Third, never bake secrets into images: layers keep earlier content even if a later step deletes the file.

Reference images by **digest** (`image@sha256:...`), which names exact content, not by a tag such as `latest` that can be moved.

### Kubernetes security

Kubernetes adds an API server that everything talks to, so access to the API is the main prize.

**Role-based access control (RBAC).** Roles list verbs on resources; bindings attach them to users or service accounts. Give each workload its own service account with the minimum it needs, avoid cluster-wide bindings and wildcards, and set `automountServiceAccountToken: false` where the pod never calls the API. Note that **permission to create pods in a namespace implies the ability to read its Secrets**, because a new pod can mount them.

**Secrets.** Kubernetes Secrets are, by default, stored unencrypted in etcd, and the values in a manifest are only base64 encoded. Enable encryption at rest, restrict RBAC, or use an external secret manager.

**Pod Security Standards** define three levels: `privileged` (no restrictions), `baseline` (blocks known privilege escalations) and `restricted` (current hardening practice). The built-in Pod Security Admission controller applies them per namespace through labels in `enforce`, `audit` or `warn` mode. The `restricted` level requires, among other things, running as non-root, `allowPrivilegeEscalation: false`, dropping all capabilities (only `NET_BIND_SERVICE` may be added back) and a seccomp profile of `RuntimeDefault` or `Localhost`.

**Network policies.** By default every pod accepts all ingress and egress. A NetworkPolicy isolates the pods it selects, policies are additive (the union of allowed traffic), and **they do nothing unless the cluster's network plugin enforces them**. Start with deny-all, then allow what is needed, including DNS.

**Admission and runtime.** Admission controllers reject bad manifests before they run (unsigned images, privileged pods). Audit logs of the API server and runtime detection tools show what slipped through, such as a shell starting in a container that should only run a web server.

### Working through a review

Review a manifest in a fixed order so that nothing is skipped: who the pod runs as, what it can reach on the host, which capabilities it keeps, where its secrets come from, what traffic it accepts and sends, which image it names, and what limits stop it from taking the whole node. For each answer, ask what an attacker who controlled the application could do next. Rank findings by that answer and not by how easy they are to fix. Then check that an admission policy would have rejected the worst ones automatically, because a review that depends on one person noticing will eventually miss one.

Keep the findings with the manifest in version control, so that the next review can see what was fixed and what was accepted.

## Worked example

Kaveri Logistics (fictional) submits this manifest for review.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: billing
spec:
  hostNetwork: true
  containers:
    - name: api
      image: registry.example.com/billing:latest
      env:
        - name: DB_PASSWORD
          value: FAKE-PASSWORD-000
      securityContext:
        privileged: true
      volumeMounts:
        - name: root
          mountPath: /host
  volumes:
    - name: root
      hostPath:
        path: /
```

Findings, by severity: `privileged: true` with the host's `/` mounted means a flaw in the application can become control of the node. `hostNetwork` exposes the node's network. The password is readable by anyone who can view the pod. `latest` is not reproducible. No user, capabilities or limits are set.

A corrected core:

```yaml
spec:
  automountServiceAccountToken: false
  securityContext:
    runAsNonRoot: true
    runAsUser: 10001
    seccompProfile: { type: RuntimeDefault }
  containers:
    - name: api
      image: registry.example.com/billing@sha256:<digest>
      env:
        - name: DB_PASSWORD
          valueFrom:
            secretKeyRef: { name: billing-db, key: password }
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities: { drop: ["ALL"] }
      resources:
        limits: { cpu: "500m", memory: 256Mi }
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-all
spec:
  podSelector: {}
  policyTypes: ["Ingress", "Egress"]
```

A tiny checker shows how admission rules are just predicates over the manifest.

```python runnable
pod = {"hostNetwork": True, "containers": [
    {"name": "api", "image": "registry.example.com/billing:latest",
     "securityContext": {"privileged": True}}]}
findings = []
if pod.get("hostNetwork"):
    findings.append("hostNetwork is true")
for c in pod["containers"]:
    sc = c.get("securityContext", {})
    if sc.get("privileged"):
        findings.append(f"{c['name']}: privileged")
    if sc.get("allowPrivilegeEscalation") is not False:
        findings.append(f"{c['name']}: privilege escalation not disabled")
    if "@sha256:" not in c["image"]:
        findings.append(f"{c['name']}: image not pinned by digest")
print(len(findings))
for f in findings:
    print("-", f)
```

Output:

```text
4
- hostNetwork is true
- api: privileged
- api: privilege escalation not disabled
- api: image not pinned by digest
```

## Common mistakes

- Treating a container as a security boundary as strong as a virtual machine.
- Applying a NetworkPolicy on a plugin that ignores it and assuming traffic is blocked.
- Believing base64 protects a Secret.
- Scanning images once at build time. A new vulnerability can be published for an unchanged image the next day.
- Granting `cluster-admin` to a deployment pipeline for convenience.

## How this is done in industry

Platform teams provide hardened base images and default namespace policies, so that developers get safety without writing it. Pipelines scan and sign images, admission policy verifies signatures, and clusters send audit logs to the SIEM. Managed Kubernetes moves control plane patching to the provider, while workloads, RBAC, network policy and data remain the customer's job.

The trade-off is friction: `restricted` breaks images that expect root, so teams run it in `warn` and `audit` first, fix workloads, then enforce. A typical failure pattern is a **permanent exception**: one namespace is exempted to unblock a release and quietly becomes the place where privileged workloads accumulate.

## Check yourself

1. Why is mounting the runtime socket dangerous?
2. A deny-all egress policy is applied and names stop resolving. Why?
3. A developer has no `get secrets` permission but can create pods. Can the Secrets still be read?

### Answers

1. The socket controls the runtime on the host, so the container can start privileged containers.
2. DNS is egress traffic; it must be allowed explicitly.
3. Yes, by creating a pod that mounts them, so pod creation must be treated as access to Secrets.

## Do this now

Take any public sample manifest and list what the `restricted` level would reject. It worked if each item names the field and the fix.

## Practise it

Use the Security Lab (secure code review) to practise reviewing configuration like code, and apply the manifest review in the Cyber Security Advanced assignment. Test clusters should be local and isolated.

## Further study

- Kubernetes documentation, Pod Security Standards: [kubernetes.io](https://kubernetes.io/docs/concepts/security/pod-security-standards/)
- Kubernetes documentation, Network Policies: [kubernetes.io](https://kubernetes.io/docs/concepts/services-networking/network-policies/)
- Kubernetes documentation, Secrets: [kubernetes.io](https://kubernetes.io/docs/concepts/configuration/secret/)
- NIST SP 800-190, Application Container Security Guide.
