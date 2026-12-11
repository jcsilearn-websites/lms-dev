---

id: pbi-a-04
title: Git, PBIP, TMDL, PBIR and CI/CD for BI
minutes: 90
prerequisites:

- Git branches, commits and pull requests
- Semantic model basics

outcomes:

- Explain what each folder and file of a Power BI project holds and what must not be committed
- Write and review a TMDL change to a measure, a table or a role
- Design a promotion pipeline from development to production with checks and approvals
- Evaluate the limits of Git-based BI delivery, including bindings, data and security objects

---

## Core explanation

### Git integration and the PBIP project format

A `.pbix` file is binary, so Git cannot show what changed. A **Power BI Project** (PBIP, generally available since September 2026 per Microsoft's release notes) saves the report and the semantic model as folders of text files:

```text
Sales/
  Sales.pbip
  Sales.SemanticModel/
    definition.pbism
    definition/          (TMDL files)
    .pbi/                (local settings, cache.abf)
  Sales.Report/
    definition.pbir
    definition/          (PBIR files)
    StaticResources/
  .gitignore
```

The default `.gitignore` excludes `**/.pbi/localSettings.json` and `**/.pbi/cache.abf`; `cache.abf` holds a local copy of the **data** and must never be committed. `definition.pbir` points to the model: `byPath` for a relative folder in the same repository, `byConnection` for a published model. Deployment through the Fabric REST API requires `byConnection`.

Practical limits listed by Microsoft: no sensitivity labels with projects, Windows paths over 260 characters can fail, files edited outside Desktop should be UTF-8 without a byte order mark, and Desktop writes CRLF line endings, so configure `autocrlf`.

**Fabric Git integration** connects a **workspace** to a branch in Azure DevOps or GitHub (cloud). Commit from the workspace, or update the workspace from the branch. Some item types are in preview: as of December 2026 the documentation lists semantic models as preview for Git integration. Check the supported-items list before you promise a design.

### TMDL and PBIR

**TMDL** (Tabular Model Definition Language) is an indentation-based text format for the whole tabular object model: one file per table, role, perspective and culture, plus `model.tmdl`, `relationships.tmdl` and `expressions.tmdl`. Indentation uses tabs; `///` above an object is its description.

```text
/// Net sales after returns.
measure 'Net Sales' =
		SUM ( Sales[SalesAmount] ) - SUM ( Sales[ReturnAmount] )
	formatString: #,0
	displayFolder: Sales

role StoreManagers
	modelPermission: read

	tablePermission Store = Store[ManagerEmail] = USERPRINCIPALNAME ()
```

**PBIR** is the enhanced report format: one JSON file per page and per visual (`pages/<page>/visuals/<visual>/visual.json`) with published JSON schemas, so a diff shows exactly which visual changed. Microsoft documents PBIR as generally available and the default report format. Note that filter values may be written into `visual.json`, so a report diff can contain data values.

### CI/CD for BI

**Continuous integration** checks every change; **continuous delivery** moves a tested version to the next stage. Fabric documents several options: stage branches synced by Git integration, a tagged release commit deployed with the `fabric-cicd` Python library or the APIs, or built-in **deployment pipelines** that copy workspace content between Dev, Test and Prod. The important rule: **production must receive the same commit that was tested**, with only stage-specific configuration different.

### Reviewing a change

A text diff is useful only if someone reads it with a purpose. In a review, ask four questions. Does the change touch a measure that other reports use? Does it alter a role, a relationship or a data source, which have effects far beyond their size? Does it contain data values, such as names written into a filter? Did the author open the report after merging, since a file can be valid and still render wrongly? Keep each pull request small and about one thing, because a diff that renames tables and changes security at once hides the second change inside the first. A reviewer should be able to reject a change without losing unrelated work.

## Worked example

A pull request changes a measure. The pipeline first runs checks, then deploys on a version tag. A GitHub Actions outline (configuration is illustrative):

```yaml
name: bi-release
on:
  pull_request:
  push:
    tags: ["v*"]
jobs:
  check:
    runs-on: windows-2022
    steps:
      - uses: actions/checkout@v4
      - name: Lint TMDL descriptions and format strings
        run: python tools/lint_tmdl.py Sales.SemanticModel/definition
  deploy-test:
    if: startsWith(github.ref, 'refs/tags/')
    needs: check
    runs-on: windows-2022
    environment: test
    steps:
      - uses: actions/checkout@v4
      - run: pip install fabric-cicd azure-identity
      - run: python tools/deploy.py --environment TEST
  deploy-prod:
    needs: deploy-test
    runs-on: windows-2022
    environment: production
    steps:
      - uses: actions/checkout@v4
      - run: pip install fabric-cicd azure-identity
      - run: python tools/deploy.py --environment PROD
```

The `production` environment is configured with a required reviewer, which is the approval gate. `deploy.py` uses `fabric-cicd`:

```python docs
from azure.identity import DefaultAzureCredential
from fabric_cicd import FabricWorkspace, publish_all_items

workspace = FabricWorkspace(
    workspace_id="00000000-0000-0000-0000-000000000000",
    environment="TEST",
    repository_directory="./",
    item_type_in_scope=["SemanticModel", "Report"],
    token_credential=DefaultAzureCredential(),
)
publish_all_items(workspace)
```

Environment differences go in `parameter.yml`, which replaces text per stage:

```yaml
find_replace:
  - find_value: "dev-warehouse.example.test"
    replace_value:
      TEST: "test-warehouse.example.test"
      PROD: "prod-warehouse.example.test"
    item_type: "SemanticModel"
```

The lint script is small and testable. It flags measures without a format string:

```python runnable
tmdl = """table Sales
\tmeasure 'Net Sales' = SUM ( Sales[Amount] )
\t\tformatString: #,0
\tmeasure 'Return Rate' = DIVIDE ( [Returns], [Net Sales] )
\tmeasure Units = SUM ( Sales[Qty] )
\t\tformatString: 0
"""

problems, current, has_format = [], None, False
for line in tmdl.splitlines() + ["\tmeasure END = 0"]:
    stripped = line.strip()
    if stripped.startswith("measure "):
        if current and not has_format:
            problems.append(current)
        current = stripped[len("measure "):].split("=")[0].strip().strip("'")
        has_format = False
    elif stripped.startswith("formatString:"):
        has_format = True

for name in problems:
    print("missing formatString:", name)
print("exit code", 1 if problems else 0)
```

Output:

```text
missing formatString: Return Rate
exit code 1
```

This simplified parser handles only single-line measures; a real one uses the TMDL serializer or a rule tool.

## Common mistakes

- Committing `cache.abf`, which puts customer data in the repository history.
- Editing production in the browser, so the repository no longer matches reality.
- Rebuilding a model in each stage by hand instead of parameterising connections.
- Merging two TMDL or visual changes without opening the report afterwards.
- Assuming Git covers credentials, data and role membership. Role members cannot be got or set through the Fabric REST API for projects, and data is loaded by refresh, not by commit.

## How this is done in industry

Developers work on a branch in their own workspace or in Desktop with PBIP; a pull request shows TMDL and PBIR diffs; automated checks run best-practice rules and schema validation; a reviewer opens the report; a tag releases to Test; tests compare key measures against expected values; an approver releases the same commit to Prod; refresh and post-deployment checks run. Service principals, not personal accounts, run pipelines, and their secrets live in the pipeline's secret store.

Failure patterns: configuration drift between stages, a binding that still points to the development database in production, and a deployment that succeeds but leaves an empty model because no refresh or credential step followed. Add a post-deployment query that checks row counts and one total.

## Check yourself

1. Which file in a project holds a copy of the data, and why does it matter?
2. When must a report reference its model with `byConnection`?
3. What is the risk of promoting by merging into a separate branch and editing during the merge?
4. Why is a post-deployment query useful even when the pipeline reports success?

### Answers

1. `.pbi/cache.abf`; committing it would leak data into history, so it is ignored by default.
2. When the report is deployed through the Fabric REST API, or when it must use a published model rather than a folder in the same repository.
3. Production would receive content that was never tested, so changes must be validated in Test before promotion.
4. Success of metadata deployment does not prove the data source binding, credentials or refresh work.

## Do this now

Save any small `.pbix` as a project, make a one-line change to a measure, and read the diff with `git diff`. You know it worked if the diff shows only the measure you changed and `cache.abf` is not listed by `git status`.

## Practise it

Use the Power BI and Data Analytics lab, "Project check", which inspects a zipped project, and use the pipeline design in the Data Analytics with Power BI Advanced assignment.

## Further study

- Microsoft Learn: Power BI Desktop projects (PBIP) and the project report and semantic model folder articles
- Microsoft Learn: Tabular Model Definition Language (TMDL)
- Microsoft Learn: CI/CD workflow options in Fabric
- fabric-cicd documentation: parameterization
