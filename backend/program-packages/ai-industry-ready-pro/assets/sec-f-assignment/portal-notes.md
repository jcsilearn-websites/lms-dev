## Neem Tree Books member portal (fictional)

A student co-operative bookshop with 640 members runs a small web portal at portal.neemtreebooks.example.com. Members reserve second-hand textbooks and see their dues.

### How it is built

- One Linux virtual machine (192.0.2.15) runs the web server, the application and PostgreSQL.
- The public name is served over HTTPS. An old address, http://192.0.2.15/admin-login, still answers over plain HTTP and the volunteers bookmark it.
- Passwords are stored as MD5 of the password, with no salt.
- Four volunteers share one account called `admin`. Individual accounts exist for the treasurer and the stock lead.
- The session cookie is named `sid`. It has no HttpOnly, Secure or SameSite attribute and it does not expire.
- A volunteer who left in August still has a working login and an SSH key on the server.
- A nightly backup of the database is written to /srv/portal/backups on the same machine. Nobody has tried a restore.
- Logs are kept for 14 days and nobody reads them.
- No multi-factor authentication anywhere.

### What is stored

Name, college roll number, phone number, e-mail, reservations and dues. Payments are made by UPI outside the portal; the portal stores only the UPI reference number.

### Money and impact figures (given by the treasurer, assume them)

A day of outage in the first week of a semester loses about 8,000 rupees of sales. The treasurer estimates one serious account takeover costs 60,000 rupees in refunds, volunteer time and lost trust, and expects it about once every two years without changes.
