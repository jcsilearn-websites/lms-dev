---

id: pbi-p-05
title: Row-level security
minutes: 75
prerequisites:

- Relationships in depth
- Publishing a report to a workspace

outcomes:

- Compare static and dynamic row-level security
- Write a dynamic role filter that uses the signed-in user identity
- Calculate what a user sees when they belong to several roles
- Evaluate a security test plan, including who bypasses row-level security

---

## Core explanation

### Static and dynamic row-level security

**Row-level security (RLS)** restricts which rows a user can see in a semantic model. You define **roles**, each with a DAX filter expression that returns true or false per row, in Power BI Desktop under **Modeling**, **Manage roles**. After publishing, you add users or groups to the roles in the Power BI service. Roles cannot be assigned inside Desktop. Rows that fail the filter are not returned, and filters flow through relationships to related tables.

**Static RLS** writes the value into the role: `[Region] = "South"`. It is simple, but every new region needs a new role.

**Dynamic RLS** uses one role and looks up the signed-in user. `USERPRINCIPALNAME()` returns the user principal name (UPN), which in the service looks like an email address. `USERNAME()` returns `DOMAIN\user` in Desktop and the UPN in the service, so `USERPRINCIPALNAME()` is the more predictable choice. A mapping table holds who may see what:

| Email             | Region |
| ----------------- | ------ |
| priya@kaveri.test | South  |
| ravi@kaveri.test  | North  |
| ravi@kaveri.test  | East   |

Roles are **additive**. A user in several roles sees the union of their rows. A user who is assigned to no role of a model with RLS sees no data. RLS restricts rows, not columns; for hiding columns or tables there is object-level security. Bi-directional security filtering is off by default and is enabled per relationship only when needed.

Bear in mind who is affected. RLS applies to users with the **Viewer** role on the workspace and to people who receive content through apps or sharing. It does **not** apply to workspace Admins, Members or Contributors, because they can edit the model. Service principals cannot be added to a role.

### Testing row-level security

Testing has three levels.

1. In Desktop, **View as** lets you pick one or more roles and optionally type another user name, so you can check the filter before publishing.
2. In the service, the role page offers **Test as role**, and you can view as a specific person. The documentation warns that for some cases, such as external guest users or embedding, this does not reproduce the other person's identity exactly.
3. Sign in as a real Viewer test account. This is the only full check, and the one to use for guests. Test as role also does not work for DirectQuery with single sign-on.

Test negative cases too: a user with no mapping row must see nothing, and a user in two regions must see exactly those two.

A role filter is evaluated for every query that a restricted user sends, so keep it simple. Filtering a small dimension and letting the relationship carry the filter to the fact table is usually cheaper and easier to review than repeating the condition on the fact table itself. Avoid long chains of text functions inside the filter.

Think about how the rule fails. If the mapping table fails to load, or an address is typed wrongly, a correctly written dynamic role shows too little rather than too much, because no region matches. That is the safe direction. Be wary of any formula that falls back to showing everything when a lookup returns nothing, since a data problem then becomes a disclosure. Where a few people really must see all regions, record that explicitly as rows in the mapping table or as a separate, named role whose membership is reviewed.

## Worked example

Sales (rupees in thousands) by region: North 1,200, South 900, East 500, West 400. Total 3,000.

The `UserRegion` mapping table has one row per user and region. Define one role, `By Region`, with this filter on the `Region` dimension table, whose relationship to `Sales` is one-to-many:

```dax docs
'Region'[RegionName]
    IN SELECTCOLUMNS (
        FILTER ( UserRegion, UserRegion[Email] = USERPRINCIPALNAME () ),
        "Name", UserRegion[Region]
    )
```

The filter on `Region` flows to `Sales`. Expected results:

| Signed-in user         | Mapped regions | Total sales seen |
| ---------------------- | -------------- | ---------------- |
| priya@kaveri.test      | South          | 900              |
| ravi@kaveri.test       | North, East    | 1,700            |
| meena@kaveri.test      | all four       | 3,000            |
| new.joiner@kaveri.test | none           | blank            |

Check ravi: 1,200 + 500 = 1,700. This table is your **test matrix**. Run each row with View as and a card showing the total, and add a temporary card with `USERPRINCIPALNAME ()` to confirm the identity the model receives.

Suppose a user is also in a static role `Only West` with `[RegionName] = "West"`. Roles are a union, so ravi would see 1,200 + 500 + 400 = 2,100. Adding a role can only widen access.

The mapping table itself should be secured: hide it, and consider a role filter on it so that users cannot list other people's regions through queries.

## Common mistakes

- Testing while signed in as a workspace Admin or Member and concluding that RLS is broken. It is bypassed for those roles.
- Using `ALL` in a measure and expecting it to escape RLS. Security filters cannot be removed by `CALCULATE` modifiers.
- Giving someone Contributor access to "let them view", which exposes all rows.
- Expecting a role to hide a salary column.
- Storing mapping identities in a different format from the UPN (aliases, guest forms), so nobody matches.
- Relying on report filters or hidden pages as security. They are not: a user with access to the model can query it.

## How this is done in industry

The mapping table usually comes from an HR or CRM system and is refreshed with the data, so a transfer takes effect without editing the model. Role membership is given to **security groups**, not individuals. Security tests with named test accounts are part of release checklists, and the result is recorded for audit, which matters when data includes personal information covered by the Digital Personal Data Protection Act, 2023.

A general failure pattern: access is granted by adding people to a workspace role that can edit, because it is quick. RLS silently stops applying and a regional manager sees every region. The control is to publish through an app with Viewer-level access and to review workspace membership regularly. The trade-off is slower onboarding against preventing a disclosure.

## Check yourself

1. Why does a Contributor see all rows?
2. A user is in roles that give South and North. What do they see?
3. What does a user with no role see on a model that has RLS?
4. Why is `USERPRINCIPALNAME()` preferred over `USERNAME()`?

### Answers

1. RLS applies to Viewer access; people who can edit the model are not filtered.
2. Both regions, because roles are additive.
3. No data.
4. It returns the same email-like form in Desktop and the service, while `USERNAME()` gives `DOMAIN\user` in Desktop.

## Do this now

Add a `UserRegion` table and the role above in Desktop. Use View as with the role and the user ravi@kaveri.test. You are done when the card shows 1,700.

## Practise it

Describe your test matrix in the Power BI Practitioner assignment. The Retail Sales challenge in the AI Skills Lab gives you data you can partition by region for practice.

## Further study

- Microsoft Learn: [Row-level security with Power BI](https://learn.microsoft.com/en-us/fabric/security/service-admin-row-level-security)
- Microsoft Learn: [Roles in workspaces](https://learn.microsoft.com/en-us/power-bi/collaborate-share/service-roles-new-workspaces)
