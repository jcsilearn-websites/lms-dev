---

id: sec-p-11
title: Linux hardening
minutes: 75
prerequisites:

- Linux permissions, processes and logs

outcomes:

- Configure accounts, sudo and SSH to reduce the attack surface
- Calculate effective file permissions from umask and mode bits
- Analyse a server's services, listening ports and settings against a baseline
- Design monitoring and patching that keep a hardened host hardened

---

## Core explanation

### Linux hardening

**Hardening** means removing what you do not need and tightening what remains. The goal is a smaller **attack surface** and a smaller blast radius when something fails. Work from a written **baseline** such as the CIS Benchmarks for your distribution, apply it with automation, and record every deviation with a reason.

**1. Updates.** Install security updates promptly, enable automatic security updates where safe, and remove unused packages. Reboot when a kernel fix requires it.

**2. Accounts and privilege.** One account per person, no shared logins. Administration through `sudo` with narrowly listed commands, not a permanent root shell. Lock or delete unused accounts. Services run as their own unprivileged users.

**3. SSH.** Use key-based authentication, and in `sshd_config` set `PermitRootLogin no` and `PasswordAuthentication no` after confirming key login works (keep a second session open while testing). Restrict who may log in with `AllowGroups`. Defaults in current OpenSSH are `PermitRootLogin prohibit-password`, `PasswordAuthentication yes` and `MaxAuthTries 6`; check your distribution, which may differ. Validate with `sshd -t` before reloading.

**4. Services and network.** List listening ports with `ss -tulpn`; stop and disable anything unnecessary. Use a host firewall (`nftables`, `ufw` or `firewalld`) with default deny for inbound.

**5. Files.** Check for world-writable files and unexpected set-user-ID (SUID) programs. The **umask** removes permissions from new files: new files start from 666 and directories from 777, and umask bits are cleared. With umask `027`, files get `640` and directories `750`.

**6. Mandatory access control.** Keep **SELinux** or **AppArmor** enforcing. They limit what a compromised service can touch, beyond normal permissions.

**7. Logging and audit.** Use the journal and `auditd` for security events, and send logs off the host so an intruder cannot quietly erase them. Synchronise time with NTP.

**8. Services in systemd.** Sandboxing options such as `NoNewPrivileges=yes`, `ProtectSystem=strict` and `PrivateTmp=yes` restrict a service even if its code is flawed.

> **Warning:** Practise on a virtual machine you own, with a snapshot. A wrong SSH or firewall change can lock you out of a real server.

Commands for inspection on your lab machine (they need privileges and a real system):

```sh docs
sudo ss -tulpn
sudo sshd -t
find / -xdev -type f -perm -4000 2>/dev/null
systemd-analyze security
```

**9. Kernel and boot settings.** A few `sysctl` values reduce exposure, for example turning off IP forwarding on hosts that are not routers (`net.ipv4.ip_forward=0`). Mount temporary file systems with `noexec` and `nosuid` where applications allow it, and protect the boot loader and console on physical machines.

Hardening is also about recovery. Keep tested backups stored where the host cannot overwrite them, and record how to rebuild the server from code, because a rebuilt clean machine is usually more trustworthy than a cleaned compromised one.

Finally, measure against the baseline rather than against memory: keep the checks in a script or a scanner profile, run them on a schedule, and treat a new listening port, a new SUID file or a new account in the `sudo` group as an event to explain.

Apply hardening as code so that it can be repeated and reviewed. Change one group of settings at a time on a test machine, confirm that the service still works, and keep the previous configuration for rollback. Verify the result with a command that reads the effective setting, not only the configuration file, because an included file or a later line can override what you wrote.

## Worked example

A fictional training server has this SSH configuration. The script, runnable in any POSIX shell, checks four settings.

```sh runnable
cat > sshd_sample.conf <<'EOF'
Port 22
PermitRootLogin yes
PasswordAuthentication yes
MaxAuthTries 10
X11Forwarding no
EOF

check() {
  key=$1
  want=$2
  got=$(awk -v k="$key" '$1 == k {print $2; exit}' sshd_sample.conf)
  if [ "$got" = "$want" ]; then
    echo "PASS $key $got"
  else
    echo "FAIL $key is ${got:-unset}, want $want"
  fi
}

check PermitRootLogin no
check PasswordAuthentication no
check MaxAuthTries 4
check X11Forwarding no
```

Output:

```text
FAIL PermitRootLogin is yes, want no
FAIL PasswordAuthentication is yes, want no
FAIL MaxAuthTries is 10, want 4
PASS X11Forwarding no
```

`MaxAuthTries 4` is this lab's baseline value, not a universal rule. In `sshd_config` the first value found for a keyword is the one used, which is why the script stops at the first match; also check included files and `Match` blocks, or ask the daemon itself with `sshd -T`.

Now the umask arithmetic.

```python runnable
for umask in (0o022, 0o027, 0o077):
    files = 0o666 & ~umask
    dirs = 0o777 & ~umask
    print(f"umask {umask:03o}: file {files:o} dir {dirs:o}")
```

Output:

```text
umask 022: file 644 dir 755
umask 027: file 640 dir 750
umask 077: file 600 dir 700
```

Note that umask clears bits; it is not simple subtraction. For files with umask `027` the group keeps read (6 with the 2 bit cleared gives 4) and others get nothing.

A listening port review:

```text
Port   Process     Needed?  Action
22     sshd        yes      restrict to admin network
80     nginx       yes      redirect to 443
443    nginx       yes      keep
3306   mysqld      local    bind 127.0.0.1 only
631    cupsd       no       disable and remove
```

## Common mistakes

- Disabling SELinux or AppArmor because one application complained, instead of fixing its profile.
- Running `chmod 777` to make an error go away.
- Disabling password login before testing the key.
- Hardening once by hand, then drifting after the next update.
- Keeping logs only on the host being protected.

## How this is done in industry

Teams build **golden images** or use configuration management (Ansible and similar) so every server starts hardened, and scan with tools such as Lynis or OpenSCAP to detect drift. Containers use minimal base images and non-root users. Access goes through a bastion host or a managed session service with logging rather than exposed SSH.

The trade-off is that strict settings can break applications, so changes are tested in staging, rolled out gradually and exceptions are tracked with owners. A common failure pattern: a debugging service enabled for one afternoon stays listening on all interfaces and is found months later by an external scan. Compare listening ports with the baseline on a schedule.

## Check yourself

1. What file mode results from umask `077`?
2. Why send logs to another host?
3. Why keep an existing SSH session open while changing the configuration?

### Answers

1. `600` for files and `700` for directories: only the owner has access.
2. An attacker with control of the host can alter local logs; a remote copy survives and supports investigation.
3. If the new settings are wrong, the open session lets you correct them before you are locked out.

## Do this now

Edit `sshd_sample.conf` in the script to pass all four checks and rerun. You succeed when all four lines start with `PASS`.

## Practise it

In your own virtual machine, list listening ports and disable one unneeded service, noting before and after. The offline CTF in the "Security Lab" rewards careful reading of system details, and the Cyber Security Practitioner assignment asks for a hardening plan.

## Further study

- CIS Benchmarks for Linux distributions.
- OpenSSH manual page for sshd_config: [man.openbsd.org](https://man.openbsd.org/sshd_config)
- systemd documentation: systemd.exec sandboxing options.
