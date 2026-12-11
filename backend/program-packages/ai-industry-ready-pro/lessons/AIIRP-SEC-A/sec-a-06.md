---

id: sec-a-06
title: DevSecOps and the software supply chain
minutes: 90
prerequisites:

- Git and a basic CI pipeline

outcomes:

- Compare SAST, DAST, SCA and secrets scanning by what each can and cannot find
- Design CI gates that block serious risk without stopping delivery
- Analyse a pipeline configuration for supply-chain weaknesses
- Explain how SLSA provenance and verification protect artefacts

---

## Core explanation

### SAST, DAST, SCA and secrets scanning

**DevSecOps** means security checks are part of building and running software, owned jointly by developers and security staff, rather than a review at the end.

| Method                                     | Looks at            | Finds well                          | Misses                                     |
| ------------------------------------------ | ------------------- | ----------------------------------- | ------------------------------------------ |
| SAST (static application security testing) | Source or bytecode  | Injection patterns, unsafe APIs     | Runtime configuration, much business logic |
| DAST (dynamic testing)                     | Running application | Missing headers, reachable flaws    | Code never exercised, source location      |
| SCA (software composition analysis)        | Dependencies        | Known vulnerabilities, licences     | Unknown flaws, your own code               |
| Secrets scanning                           | Files and history   | Keys, passwords, connection strings | Secrets in unknown formats                 |

None of them checks well whether user A may read user B's order. Broken access control needs tests written for your rules, and review.

A leaked secret found in Git history is **already compromised**: deleting the line or rewriting history does not undo copies. Revoke and rotate first, then clean up.

SCA findings need triage: is the vulnerable function reachable, is there a fixed version, is it a runtime or only a development dependency? Prioritisation schemes also consider whether a vulnerability is being exploited.

### CI gates, supply-chain security and SLSA

A **gate** is a check that stops the pipeline. Good gates are fast, have few false positives and say how to fix. A common policy: block new high or critical findings and any secret; report the rest; allow a reviewed exception with an expiry date. Blocking all existing findings on day one makes teams bypass the gate.

The **software supply chain** is everything that turns source into a running artefact: dependencies, build tools, CI actions, the build platform, registries and the deploy step. Attacks target the weakest link, for example a hijacked dependency, a look-alike package name, or a modified third-party action. Defences:

- Pin dependencies with a lockfile and checksums; review updates; wait a short time before adopting brand new releases.
- Pin third-party CI actions to a **full commit SHA**, because tags can be moved.
- Give the pipeline token **least privilege** (read by default) and grant more per job.
- Never interpolate untrusted text (a pull request title) into a shell script; pass it as an environment variable and quote it.
- Treat `pull_request_target` in GitHub Actions with great care: it runs with privileges and must never check out and run untrusted code.
- Use OpenID Connect to obtain short-lived cloud credentials instead of stored keys, and restrict which repository and branch may obtain them.
- Produce a **software bill of materials (SBOM)** listing components, so you can answer "are we affected" quickly.

**SLSA** (Supply-chain Levels for Software Artifacts) is a specification for improving supply-chain integrity. As of December 2026 the approved version is **1.2**, with a Build track and a Source track. The build levels:

| Level    | Requirement in brief                                                       |
| -------- | -------------------------------------------------------------------------- |
| Build L0 | No guarantees                                                              |
| Build L1 | Provenance exists (may be unsigned or incomplete)                          |
| Build L2 | Hosted build platform that signs provenance; consumers validate it         |
| Build L3 | Hardened builds: runs isolated, signing secrets kept from user build steps |

**Provenance** is signed metadata saying who built an artefact, from which inputs and how. It protects only if someone **verifies** it against an expectation, for example "built by our pipeline from the main branch of this repository", and refuses the artefact otherwise. SLSA says nothing about whether the source code is free of vulnerabilities.

### Responding to a poisoned dependency

Plan for the day a dependency or action you use turns out to be malicious. The software bill of materials tells you which builds contain it, and provenance tells you which artefacts each build produced. Stop the affected deployments, rotate every secret that was reachable from the affected jobs, because you cannot know what was copied, and rebuild from a known good version. Afterwards, ask which control would have limited the damage: a pinned version, a narrower token, a job without secrets or a network that blocked unexpected outbound traffic.

Keep exceptions honest. Each accepted finding should name the person who accepted it, the reason and the date on which it is looked at again.

Write these steps down before they are needed, with a name against each, and rehearse them once with the team that runs the pipeline.

Afterwards, update the playbook with what was slow or unclear.

## Worked example

A workflow at a fictional fintech, Kosi Pay:

```yaml
on:
  pull_request_target:
permissions: write-all
jobs:
  test:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.pull_request.head.sha }}
      - uses: example-org/report-action@v1
      - run: echo "Title: ${{ github.event.pull_request.title }}"
      - run: npm install && npm test
        env:
          DEPLOY_KEY: ${{ secrets.DEPLOY_KEY }}
```

Problems, in order of harm:

1. `pull_request_target` plus checking out the contributor's commit, then running `npm install`, executes untrusted code in a privileged context with a secret available.
2. `permissions: write-all` lets that code change the repository.
3. The title is placed directly into a shell line, which allows command injection.
4. The third-party action is referenced by a movable tag.
5. `npm install` can change the lockfile; `npm ci` installs exactly what is locked.

Repaired shape:

```yaml
on:
  pull_request:
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@<full-commit-sha>
      - run: echo "Title: $TITLE"
        env:
          TITLE: ${{ github.event.pull_request.title }}
      - run: npm ci && npm test
```

The deploy key moves to a separate job that runs only on the protected main branch.

Gate logic can be explicit and testable:

```python runnable
findings = [
    {"id": "F1", "sev": "critical", "new": True, "excepted": False},
    {"id": "F2", "sev": "high", "new": False, "excepted": False},
    {"id": "F3", "sev": "high", "new": True, "excepted": True},
    {"id": "F4", "sev": "medium", "new": True, "excepted": False},
]
blocking = [f["id"] for f in findings
            if f["sev"] in ("critical", "high") and f["new"] and not f["excepted"]]
print("blocking:", blocking)
print("result:", "FAIL" if blocking else "PASS")
```

Output:

```text
blocking: ['F1']
result: FAIL
```

## Common mistakes

- Believing a clean scan means secure software.
- Removing a leaked key from the file without revoking it.
- Signing artefacts but never verifying signatures at deploy.
- Claiming a SLSA level without meeting the platform requirements.
- Gates so noisy that engineers learn to override them.

## How this is done in industry

Security champions inside development teams tune rules and own exceptions. Scans run on pull requests (fast ones) and nightly (slow ones). Dependency update bots open small, frequent changes. Registries and admission controllers verify signatures and provenance before deployment. The NIST Secure Software Development Framework (SP 800-218) is a common reference for practices.

The trade-off is coverage against delivery time. A common failure pattern is **expired exceptions that never expire**: a suppression added in a hurry hides a real flaw for years. Expiry dates enforced by the pipeline prevent it.

## Check yourself

1. Which method best finds a known vulnerable library?
2. What is the difference between Build L1 and L2?
3. Why does verification matter for provenance?

### Answers

1. SCA, because it matches component versions against advisories.
2. L2 requires a hosted platform that generates and signs provenance which consumers validate; L1 provenance may be unsigned.
3. Unchecked metadata stops nothing; the deploy step must reject artefacts that do not match expectations.

## Do this now

Review one public workflow file for unpinned actions, broad permissions and untrusted interpolation. It worked if you can propose a one-line fix for each.

## Practise it

Use the Security Lab (secure code review) and bring a gate policy to the Cyber Security Advanced assignment.

## Further study

- SLSA specification 1.2: [slsa.dev](https://slsa.dev/spec/v1.2/build-track-basics)
- GitHub Docs, secure use reference for Actions: [docs.github.com](https://docs.github.com/en/actions/reference/security/secure-use)
- NIST SP 800-218, Secure Software Development Framework.
