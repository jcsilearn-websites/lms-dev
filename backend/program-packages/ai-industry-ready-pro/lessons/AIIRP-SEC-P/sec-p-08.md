---

id: sec-p-08
title: Network security and detection
minutes: 75
prerequisites:

- OSI and TCP/IP, DNS, HTTP and TLS

outcomes:

- Compare firewalls, intrusion detection and intrusion prevention
- Analyse a firewall rule set to predict which packets pass
- Write a simple detection rule and explain its false positives
- Diagnose network behaviour from packet summaries and handshakes

---

## Core explanation

### Firewalls, IDS and IPS

A **firewall** allows or blocks traffic according to rules, mostly by source, destination, protocol and port. A **stateful** firewall tracks connections, so replies to an allowed outbound connection are permitted automatically. A **next-generation** or application firewall also inspects application content. Good policy is **default deny**: block everything, then allow what is needed, including **egress** (outbound) rules. Rules are usually evaluated in order and the first match wins, so a broad rule placed early hides later ones.

An **intrusion detection system (IDS)** watches a copy of traffic and raises alerts. An **intrusion prevention system (IPS)** sits inline and can drop packets. An IPS can stop an attack in progress, and it can also break legitimate traffic when a rule is wrong, which is why teams usually run new rules in alert mode first.

Detection approaches:

- **Signature based**: known patterns. Precise for known threats, blind to new ones.
- **Anomaly based**: differences from a baseline. Can find novel activity, with more false alarms.

**TLS** encryption hides payloads, so network sensors see metadata: addresses, ports, timing, sizes, certificate details and often the server name in the handshake. Endpoint logs fill the gap.

Open-source tools such as **Suricata**, **Snort** and **Zeek** are common. A Suricata rule has an action (`alert`, `drop`, `pass`, `reject`), a header (protocol, addresses, ports, direction) and options in parentheses.

### Reading packet captures

A **packet capture** (PCAP file) records packets. **Wireshark** and `tcpdump` read it. Capture only on networks you own or are authorised to monitor; captures can hold passwords and personal data.

Know the basics:

| Pattern                                          | Likely meaning                   |
| ------------------------------------------------ | -------------------------------- |
| SYN, SYN-ACK, ACK                                | A TCP connection opened normally |
| SYN, then RST                                    | Port closed                      |
| SYN, no reply                                    | Packet filtered or host down     |
| Many SYNs to many ports from one host            | Port scan                        |
| DNS queries with long random labels, high volume | Possible DNS tunnelling          |
| Regular small connections at fixed intervals     | Possible beaconing               |

Useful Wireshark display filters (check the documentation for your version): `ip.addr == 192.0.2.10`, `tcp.flags.syn == 1 && tcp.flags.ack == 0` (connection attempts), `dns`, `http.request`, `tls.handshake.type == 1` (client hello).

A method: start with statistics (who talks to whom, how much), then filter to the interesting conversation, then follow the stream, and write down times.

Where a sensor sits decides what it can see. A sensor at the internet boundary sees incoming attacks and outbound connections but not traffic between two servers in the same segment, which is where **lateral movement** (an intruder moving from one internal host to another) happens. DNS and proxy logs are cheap, high-value sources because most outbound activity begins with a name lookup. A network alert says that traffic matched, not that an attack succeeded: confirm with the response from the target and with host logs.

Detection work is only useful when someone can act on the alert. For every rule, write what it is meant to catch, the data it needs, the expected false positives and the first three steps the analyst takes. Test the rule against a recording of normal traffic as well as a sample that should trigger it, and tune or retire rules that nobody investigates.

## Worked example

A firewall on a fictional web server network has these rules, first match wins.

| #   | Source         | Destination port | Action |
| --- | -------------- | ---------------- | ------ |
| 1   | 10.20.0.0/16   | 22               | allow  |
| 2   | any            | 443              | allow  |
| 3   | 203.0.113.0/24 | any              | deny   |
| 4   | any            | any              | deny   |

Predict four packets, then check.

```python runnable
import ipaddress

rules = [("10.20.0.0/16", 22, "allow"), (None, 443, "allow"),
         ("203.0.113.0/24", None, "deny"), (None, None, "deny")]

def verdict(src, port):
    ip = ipaddress.ip_address(src)
    for i, (net, p, action) in enumerate(rules, 1):
        if net and ip not in ipaddress.ip_network(net):
            continue
        if p and p != port:
            continue
        return f"{action} (rule {i})"

for src, port in [("10.20.5.4", 22), ("203.0.113.8", 443),
                  ("203.0.113.8", 22), ("198.51.100.3", 22)]:
    print(src, port, verdict(src, port))
```

Output:

```text
10.20.5.4 22 allow (rule 1)
203.0.113.8 443 allow (rule 2)
203.0.113.8 22 deny (rule 3)
198.51.100.3 22 deny (rule 4)
```

The second line is the lesson. Someone intended rule 3 to block the range `203.0.113.0/24`, but rule 2 matches first, so the range still reaches port 443. Move the deny above rule 2.

Now a packet summary, as Wireshark might show it (invented):

```text
No.  Time    Source        Destination  Info
1    0.000   198.51.100.7  192.0.2.10   40001 > 22 [SYN]
2    0.001   192.0.2.10    198.51.100.7 22 > 40001 [RST, ACK]
3    0.002   198.51.100.7  192.0.2.10   40002 > 23 [SYN]
4    1.003   198.51.100.7  192.0.2.10   40003 > 443 [SYN]
5    1.004   192.0.2.10    198.51.100.7 443 > 40003 [SYN, ACK]
```

One source probes ports 22, 23 and 443. Port 22 refuses (closed), 23 gets no reply (filtered), 443 answers (open). This is scanning behaviour; check whether it is an authorised scanner before escalating.

A detection rule for repeated connection attempts to SSH (illustrative syntax; validate with `suricata -T` on your version):

```text
alert tcp $EXTERNAL_NET any -> $HOME_NET 22 (msg:"Many SSH connection attempts";
 flags:S; threshold:type both, track by_src, count 10, seconds 60;
 sid:1000001; rev:1;)
```

False positives: an authorised vulnerability scanner, a monitoring system, or many users behind one shared address. Handle them with narrow exceptions, not by deleting the rule.

## Common mistakes

- Ordering a specific deny after a broad allow.
- Allowing all outbound traffic, so exfiltration and command channels go unnoticed.
- Switching an IPS to block mode with untested rules.
- Assuming encrypted traffic cannot be analysed; metadata still helps.
- Capturing traffic without authority or sharing a capture that contains secrets.

## How this is done in industry

Networks are **segmented** so that a compromised laptop cannot reach databases directly. Sensors sit at boundaries and important segments, and their alerts flow to the SIEM next to endpoint and identity logs. Cloud environments use security groups and flow logs instead of physical taps. Teams review rule sets periodically and remove rules with no hits or no owner.

A common failure pattern: an "any to any" rule added during troubleshooting stays for years. Change control with an expiry date on temporary rules prevents it.

## Check yourself

1. What is the main operational risk of an IPS compared with an IDS?
2. A SYN receives no reply. Give two explanations.
3. Why does rule order matter in a first-match firewall?

### Answers

1. Being inline, a wrong rule can block legitimate business traffic.
2. A firewall silently dropped it, or the host is down or unreachable.
3. An earlier matching rule decides, so later rules for the same packet never apply.

## Do this now

Reorder the rules in the program so the `203.0.113.0/24` deny is first and rerun. It works when `203.0.113.8` on port 443 prints deny while `10.20.5.4` on 22 is still allowed.

## Practise it

In your isolated lab, capture your own traffic to a local web server and identify the handshake. The "Security Lab" SOC log analysis task and the Cyber Security Practitioner assignment both include network evidence.

## Further study

- Suricata documentation, rules introduction: [docs.suricata.io](https://docs.suricata.io/en/latest/rules/intro.html)
- Wireshark User's Guide.
- NIST SP 800-94, Guide to Intrusion Detection and Prevention Systems.
