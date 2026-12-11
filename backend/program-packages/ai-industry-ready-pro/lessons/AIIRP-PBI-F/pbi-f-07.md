---

id: pbi-f-07
title: Publishing basics
minutes: 60
prerequisites:

- The lesson Visual design and data storytelling

outcomes:

- Explain what publishing creates in the Power BI service
- Compare the four workspace roles and choose the least privilege needed
- Evaluate sharing methods for a stated audience and licence situation
- Configure a refresh plan that fits the freshness need and its limits

---

## Core explanation

### Publishing, workspaces and sharing basics

You build in **Power BI Desktop** and share through the **Power BI service**, the cloud part. Choosing **Publish** and a destination uploads the file and creates two items in a workspace: a **semantic model** (data, relationships and measures) and a **report** (the pages). Publishing again to the same place replaces the model and report, so a renamed or deleted measure can break visuals that others built in the service. Changes made in the service are not written back to your Desktop file.

A **workspace** is a shared container for content. **My workspace** is personal. Other workspaces are for teams, and access is given through four roles.

| Role        | Can do                                                | Typical person  |
| ----------- | ----------------------------------------------------- | --------------- |
| Admin       | Everything, incl. membership and deletion             | Workspace owner |
| Member      | Edit, publish apps, share, add people at lower levels | Lead author     |
| Contributor | Create, edit and delete content                       | Report author   |
| Viewer      | View and interact only                                | Consumer        |

Give the lowest role that lets a person do their job. A manager who only reads needs Viewer, not Member. This matters for security too: **row-level security** (RLS), which limits the rows a user can see, is applied to people in the Viewer role. Workspace members with edit rights see all the data.

**Ways to distribute** (as of December 2026):

- **Share link** to named people or the organisation. By default recipients may reshare; Build permission is off by default.
- **App**: a packaged, read-only set of reports for a wide audience.
- **Workspace roles** for co-authors.
- **Publish to web**: makes the report and its data public to anyone with no sign-in. Never use it for private data.

Remember that sharing a report also gives access to its semantic model. **Hiding** a page or column is not security.

**Licences.** A free (Fabric free) user can build content for personal use. Publishing to a shared workspace and sharing normally need **Power BI Pro** or **Premium Per User (PPU)**, and recipients also need a paid licence unless the content sits in a Premium capacity or Fabric F64 or larger capacity. Check your organisation's licences before promising access to anyone.

**Refresh.** An Import model shows data as of its last refresh. You can schedule refresh in the service, up to 8 times a day on shared capacity and 48 on Premium capacity. If the source is on your own network, you need an **on-premises data gateway**. Credentials for each source must be entered in the model settings. A local file on your laptop cannot be refreshed by the cloud without a gateway, so teams put files in SharePoint or OneDrive instead.

## Worked example

Nandi Retail (fictional) has a store sales report. Three people need access, and the manager wants data updated "every hour during business hours".

**Step 1, roles.**

| Person              | Need                            | Role             |
| ------------------- | ------------------------------- | ---------------- |
| Asha, author        | Edits report and measures       | Contributor      |
| Ravi, team lead     | Adds testers, publishes the app | Member           |
| Store managers (12) | Read only, own store            | Viewer, with RLS |

**Step 2, RLS.** Each manager must see only their store. In Desktop, define a role with a filter such as:

```dax docs
DimStore[manager_email] = USERPRINCIPALNAME ()
```

`USERPRINCIPALNAME` returns the signed-in user's sign-in name. Then assign the managers to that role in the service. Test it with "View as" before publishing.

**Step 3, refresh.** Hourly from 09:00 to 18:00 inclusive means 10 refreshes. Shared capacity allows 8.

```python runnable
hours = list(range(9, 19))
print(len(hours), "requested", "limit 8", "ok" if len(hours) <= 8 else "too many")
```

Output:

```text
10 requested limit 8 too many
```

Options: refresh 8 times at chosen times, use Premium capacity, or use DirectQuery for the live table. Ask what decision needs hourly data. Often 08:00, 11:00, 14:00 and 17:00 are enough.

**Step 4, communicate.** Put "Data as of" on the page so a failed refresh is visible.

## Common mistakes

- **Making everyone a Member or Admin** to avoid access questions.
- **Treating hidden pages as private.** Use RLS and permissions.
- **Using Publish to web for internal numbers.** The data becomes public.
- **Assuming recipients can open a link** without a licence.
- **Forgetting credentials or the gateway**, so refresh fails quietly after launch.
- **Editing the published report in the browser only**, then overwriting it with the next publish from Desktop.

## How this is done in industry

Teams often keep separate workspaces for development, testing and production and promote content between them. Access is granted to security groups rather than individuals, so a new employee gets the right role by joining the group. Many keep Desktop files in version control as Power BI Project folders.

The trade-off: wide sharing spreads insight but also exposure. A good practice is to review access periodically and apply sensitivity labels where the organisation uses them. A typical failure pattern is a report shared by link, later reshared far beyond the intended audience. Turn off reshare for sensitive content and check the permissions page.

## Check yourself

1. A colleague must add a visual to the team report but must not manage members. Which role?
2. Why is hiding a salary column not enough?
3. A refresh of data on a server inside the office fails from the cloud. What is likely missing?

### Answers

1. Contributor: it allows creating and editing content without adding or removing people.
2. Anyone with access to the semantic model can still query it. Use object-level or row-level security, or do not load the column.
3. An on-premises data gateway, or valid source credentials in the model settings.

## Do this now

Write an access table for a report of your own: person, need, role, licence needed. You are done when no one has more than they need and you can say how each person's data is limited.

## Practise it

If you have a work or school account, publish the report from the Retail Sales challenge to **My workspace** and look at the two items created. Otherwise, write the publish plan in the Power BI Foundation assignment.

## Further study

- Microsoft Learn, Publish from Power BI Desktop: https://learn.microsoft.com/en-us/power-bi/create-reports/desktop-upload-desktop-files
- Microsoft Learn, Roles in workspaces in Power BI: https://learn.microsoft.com/en-us/power-bi/collaborate-share/service-roles-new-workspaces
- Microsoft Learn, Share and collaborate on Power BI reports and dashboards: https://learn.microsoft.com/en-us/power-bi/collaborate-share/service-share-dashboards
