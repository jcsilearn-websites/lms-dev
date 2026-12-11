## Lotus Valley Clinic appointment system (fictional)

- Three clinics, 40 staff, about 18,000 patients on record.
- Web booking app and a staff console; PostgreSQL in a private network 10.50.0.0/16.
- Staff e-mail and files are in a hosted office suite. Sign-in is password plus push approval.
- Each night a job exports the next day's appointments (name, phone, doctor, reason for visit) to the object storage bucket `lvc-exports` for the SMS reminder vendor.
- The bucket allows access by anyone who has an object link. Links never expire.
- Logs: sign-ins 30 days, mailbox audit 90 days, storage access 14 days.
- One part-time IT person, Farhan. The administrator is Dr Meera Iyer. There is no written incident plan.
