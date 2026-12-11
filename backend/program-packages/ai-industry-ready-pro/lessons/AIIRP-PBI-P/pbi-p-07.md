---

id: pbi-p-07
title: The Power BI Service
minutes: 75
prerequisites:

- Publishing a report from Power BI Desktop

outcomes:

- Compare workspace roles, apps and direct sharing as ways to give access
- Evaluate when a data gateway is needed and which kind to use
- Design a scheduled refresh plan within the licence limits
- Configure a development, test and production release with deployment pipelines

---

## Core explanation

### Workspaces, apps and gateways

The **Power BI service** is the cloud side of Power BI. A **workspace** is a container for reports, semantic models, dashboards and other items that a team builds together. Access is given through roles:

| Role        | Typical use                          |
| ----------- | ------------------------------------ |
| Admin       | manages the workspace and all access |
| Member      | adds people, publishes the app       |
| Contributor | creates and edits content            |
| Viewer      | views and interacts                  |

Row-level security restricts Viewers only. A **dashboard** is a single page of tiles pinned from reports; a **report** has pages, filters and interaction.

To distribute to a wide audience, publish a **workspace app**: a packaged, read-only view of selected content with navigation. A workspace has one app, which can have several **audiences** that see different items. Changes in the workspace reach app users only when you **update the app**, so the workspace works as a staging area. Direct sharing suits one-off cases but is harder to govern. Items can be marked **promoted** or **certified** to signal trust, and **sensitivity labels** classify them. Creating and sharing normally needs a Pro or Premium Per User licence; viewers without one need the content to sit on a suitable capacity.

A **gateway** lets the cloud reach data inside your network without opening inbound ports. The **on-premises data gateway** (standard) serves many users, many sources and several Microsoft services. The **personal mode** gateway is for one person's own refreshes and cannot be shared. A **virtual network data gateway** is a managed service for sources secured in a virtual network. If every source is a cloud service the service can reach, no gateway is needed.

### Scheduled refresh and deployment pipelines

An Import model holds a copy of data, so it must be **refreshed**. As of December 2026, Microsoft documents up to **8** scheduled refreshes a day with Pro and up to **48** with Premium Per User or Premium or Fabric capacity. Shared capacity refreshes must finish in under two hours. The service aims to start within 15 minutes of the slot but may be up to an hour late. After **four consecutive failures** the schedule is deactivated, and after two months with no visits to any report on the model it is paused. Owners are emailed. **Incremental refresh** reloads only recent partitions of large tables. DirectQuery models have no data refresh, as they query the source.

**Deployment pipelines** move content through stages, usually Development, Test and Production (between two and ten are allowed), each mapped to a workspace on a Fabric capacity. A deployment copies **metadata**, not data, so refresh after the first deployment. Role assignments, refresh schedules, data source credentials, permissions and app settings are **not** copied. **Deployment rules** and parameters point each stage to its own data source. Deployment does not update the app; publish or update it in each stage.

Access and release are worth writing down together on one page: which workspace holds each stage, who holds each role, which audiences the app has, which gateway and credentials the model uses, and the refresh slots with their time zone. A new team member can then support the report without guessing, and a reviewer can see at a glance whether anyone has more access than their task needs.

Check the production stage after every release as a user would. Open the app with a Viewer test account, confirm the last refreshed time, compare one headline total with the source system, and check that role-restricted pages show only the expected rows. These four checks take a few minutes and catch the common release faults.

## Worked example

A retail head office needs figures every two hours from 08:00 to 22:00 India time, with a Pro licence. Count the slots:

```python runnable
slots = [f"{h:02d}:00" for h in range(8, 23, 2)]
print(len(slots), slots)
print("hourly 08:00-20:00:", len(range(8, 21)))
```

Output:

```text
8 ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00']
hourly 08:00-20:00: 13
```

Eight slots fit within the Pro limit; hourly refresh from 08:00 to 20:00 needs 13, so it needs Premium Per User or capacity, or a different design such as DirectQuery. Set the schedule's time zone to IST.

The release plan for the same report:

| Stage       | Data source        | Who has access |
| ----------- | ------------------ | -------------- |
| Development | sample database    | developers     |
| Test        | copy of production | testers        |
| Production  | live database      | app audience   |

Steps: publish to Development; deploy to Test; add a deployment rule or parameter value for the test database; refresh; test totals and security roles; deploy to Production; confirm the rule and credentials there; refresh; add role members; update the app. The database is inside the company network, so a standard gateway is installed on a server that stays on, not on a developer laptop.

## Common mistakes

- Assuming a deployment carried data, credentials or role members.
- Using the personal gateway for a shared team model, which stops when its owner leaves.
- Editing a report in the workspace and expecting app users to see it without updating the app.
- Ignoring refresh failure emails until the schedule is already disabled.
- Scheduling refresh when the source system is busiest.
- Giving broad Contributor access when Viewer or the app would do.

## How this is done in industry

A platform team owns gateways as shared infrastructure, with more than one gateway member for availability and a named owner for credentials. Analysts keep report sources in version control using Power BI Project files, and a pipeline or an automated process promotes them. Failure notifications go to a team address, not one person.

A general failure pattern: a refresh worked for months, then stops because a database password was rotated. After four failures the schedule is off and the dashboard silently shows old numbers. A visible "last refreshed" time and monitored alerts limit the damage. The trade-off of a pipeline is more setup and capacity cost against fewer accidental changes to production.

## Check yourself

1. What does a deployment copy: data or metadata?
2. Which gateway suits a team's shared on-premises SQL Server?
3. How many scheduled refreshes does a Pro licence allow per day?
4. Why does an app user not see yesterday's change?

### Answers

1. Metadata. Data is not copied, so refresh the target.
2. The standard on-premises data gateway.
3. Eight, as documented in December 2026.
4. The app was not updated after the change.

## Do this now

Write the refresh slots for a report that must be current at 07:00, 11:00, 15:00 and 19:00, state whether Pro is enough, and name who receives failure emails. You are done when the count is 4 and the owner is named.

## Practise it

Describe your release stages and refresh plan in the Power BI Practitioner assignment. The "Project check" tool under "Power BI and Data Analytics" in the AI Skills Lab works on the Power BI Project format used in version control.

## Further study

- Microsoft Learn: [Roles in workspaces](https://learn.microsoft.com/en-us/power-bi/collaborate-share/service-roles-new-workspaces)
- Microsoft Learn: [Publish a workspace app](https://learn.microsoft.com/en-us/power-bi/collaborate-share/service-create-distribute-apps)
- Microsoft Learn: [Configure scheduled refresh](https://learn.microsoft.com/en-us/power-bi/connect-data/refresh-scheduled-refresh)
- Microsoft Learn: [Deployment process](https://learn.microsoft.com/en-us/fabric/cicd/deployment-pipelines/understand-the-deployment-process)
