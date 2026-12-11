---

id: sec-f-03
title: Operating system fundamentals
minutes: 60
prerequisites:

- Basic command line use

outcomes:

- Apply Linux permission modes to decide who can read, write or execute a file
- Compare the Linux permission model with Windows access control lists
- Diagnose suspicious activity from process listings and authentication logs

---

## Core explanation

### Linux and Windows permissions

An operating system decides which **subject** (a user or a process acting for a user) may do what to which **object** (a file, a socket, a registry key). The guiding rule is **least privilege**: give only the access needed, only for as long as needed.

On Linux each file has an owner, a group and a mode. The mode has three sets of three bits: read (4), write (2) and execute (1), for **owner**, **group** and **others**. `640` means the owner reads and writes, the group reads, others get nothing. The kernel picks one set: if you are the owner, only the owner bits apply, even if the group bits are wider.

Execute means something different on a directory: it allows you to enter it and reach items inside. Read lists the names. Write on a directory lets you create and delete names in it, so a read-only file inside a writable directory can still be removed. The **sticky bit** (as on `/tmp`) limits deletion to the file's owner, the directory's owner or root.

Special bits deserve attention. A **setuid** program runs with the identity of the file's owner, so a setuid root program with a flaw gives root. **root** bypasses normal permission checks, so daily work should use an ordinary account and `sudo` for specific commands, which also records them.

Windows uses **access control lists** (ACLs). Each object has a list of entries, each naming a user or group and rights to allow or deny. In the usual ordering, explicit deny entries are evaluated before explicit allow entries, and entries can be **inherited** from a parent folder. Members of the Administrators group usually run with a limited token and are asked to elevate through User Account Control. `icacls` shows the entries:

```text
D:\Payroll\salary.xlsx  BUILTIN\Administrators:(F)
                        NADI\payroll-team:(M)
                        NADI\interns:(DENY)(W)
```

`F` is full control, `M` modify, `W` write. An intern who is also in the payroll team still cannot write here, because of the deny entry.

### Processes and logs

A **process** is a running program with an identifier (PID), a parent (PPID), a user identity and open files and sockets. Parentage tells a story: a web server process starting a shell is unusual and worth investigating. Look with `ps`, `top` and `ss -tulpn` on Linux, and Task Manager, `Get-Process` and `netstat` on Windows.

A **log** records events with a time, a source and details. Linux collects them in the systemd journal (`journalctl`) and often in files such as `/var/log/auth.log` or `/var/log/secure`. Windows has the Event Log; in the Security log, event **4624** is a successful logon, **4625** a failed one, and **4688** a new process (when that auditing is enabled). The logon type says how: 2 is at the keyboard, 3 over the network, 10 through Remote Desktop.

Logs are useful only if clocks agree, the logs are complete, and an attacker cannot quietly edit them. Send copies to a central server and limit who can delete.

## Worked example

First, check a permission rule without touching real files. Python's `stat` module formats mode numbers the way `ls -l` does.

```python runnable
import stat

def can(mode, who, want):
    shift = {"owner": 6, "group": 3, "other": 0}[who]
    bit = {"r": 4, "w": 2, "x": 1}[want]
    return bool((mode >> shift) & bit)

for mode in (0o640, 0o755, 0o604):
    print(stat.filemode(stat.S_IFREG | mode), oct(mode)[2:])
print("group can read 640 :", can(0o640, "group", "r"))
print("other can read 640 :", can(0o640, "other", "r"))
print("group can read 604 :", can(0o604, "group", "r"))
```

Output:

```text
-rw-r----- 640
-rwxr-xr-x 755
-rw----r-- 604
group can read 640 : True
other can read 640 : False
group can read 604 : False
```

The last line is the surprising one: a member of the file's group cannot read a `604` file although strangers can, because only the group set applies to that member.

Now read an authentication log from a lab server (addresses are documentation ranges):

```text
Dec 10 02:14:07 lab01 sshd[2201]: Failed password for invalid user admin from 198.51.100.23 port 50122 ssh2
Dec 10 02:14:09 lab01 sshd[2203]: Failed password for invalid user test from 198.51.100.23 port 50130 ssh2
Dec 10 02:14:12 lab01 sshd[2205]: Failed password for ravi from 198.51.100.23 port 50138 ssh2
Dec 10 02:14:15 lab01 sshd[2207]: Failed password for ravi from 198.51.100.23 port 50144 ssh2
Dec 10 02:14:19 lab01 sshd[2209]: Accepted password for ravi from 198.51.100.23 port 50150 ssh2
Dec 10 02:15:01 lab01 sudo:   ravi : TTY=pts/0 ; PWD=/home/ravi ; USER=root ; COMMAND=/usr/bin/cat /etc/shadow
```

The same source tried several names within seconds, including names that do not exist, then succeeded as `ravi` and within a minute read the password hash file with `sudo`. This pattern is consistent with password guessing followed by misuse. It is not proof: you would confirm with the account owner. Reasonable actions are to disable or reset the account, end its sessions, preserve the logs, check what else ran, and fix the cause (key-based login, a second factor, rate limiting, narrower `sudo` rules).

## Common mistakes

- Setting `777` to make an error go away. It lets every account change the file.
- Working as root or as a Windows administrator all day.
- Reading only failed logins. The success after the failures matters most.
- Forgetting that directory write permission allows deletion.
- Editing or rebooting a suspect machine before preserving evidence.

## How this is done in industry

Teams apply a hardened baseline (for example the CIS Benchmarks), manage it with configuration tools, and forward logs to a **SIEM**, a system that collects and correlates events and raises alerts. Analysts triage alerts, escalate real incidents and tune noisy rules. The trade-off is volume: collecting everything is costly and buries signals, while collecting too little leaves gaps in an investigation.

A familiar failure pattern is the shared administrator account. Logs then show that "admin" did something, but not which person. Individual accounts with `sudo` or just-in-time elevation fix this. Another is a log disk that fills up and silently stops recording; teams alert when a source goes quiet.

## Check yourself

1. A script has mode `750`, owner `deploy`, group `ops`. Can a user who is neither run it?
2. Why can a user delete a file they cannot write to?
3. In Windows, which event ID shows a failed logon, and what does logon type 10 mean?
4. Why forward logs to another machine?

### Answers

1. No. The others set is 0, so no read, write or execute.
2. Deletion changes the directory, so it needs write (and execute) permission on the directory, unless the sticky bit restricts it.
3. 4625. Type 10 is a remote interactive logon, such as Remote Desktop.
   4626. An attacker who controls the first machine can alter local logs, and a central copy also allows correlation across systems.

## Do this now

In a Linux virtual machine or WSL, create a file, set it to `640` with `chmod`, and check with `ls -l`. Then create a second ordinary user and try to read it. You are done when the result matches what you predicted from the bits.

## Practise it

Do the SOC log analysis exercise in the Security Lab and write down, for each finding, the log line that supports it.

## Further study

- Linux manual pages: `chmod(1)`, `credentials(7)`, `sudoers(5)`
- [Microsoft Learn, event 4625](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-10/security/threat-protection/auditing/event-4625)
- CIS Benchmarks for your operating system
