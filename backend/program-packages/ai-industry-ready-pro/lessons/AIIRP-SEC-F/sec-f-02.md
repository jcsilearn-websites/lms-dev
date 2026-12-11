---

id: sec-f-02
title: Networking for security
minutes: 60
prerequisites:

- Basic idea of IP addresses and web requests

outcomes:

- Explain how the OSI and TCP/IP layers map to protocols and controls
- Analyse DNS, HTTP and TLS excerpts to describe what happened
- Identify which parts of a connection TLS protects and which stay visible

---

## Core explanation

### OSI and TCP/IP

Networks are described in layers so that each part can change without rewriting the others. The **OSI model** has seven layers and is used as a vocabulary. The **TCP/IP model** has four and describes what the internet actually runs.

| OSI layer      | TCP/IP layer | Examples                | Typical control      |
| -------------- | ------------ | ----------------------- | -------------------- |
| 7 Application  | Application  | HTTP, DNS               | WAF, input checks    |
| 6 Presentation | Application  | Encoding, TLS (roughly) | Certificate checks   |
| 5 Session      | Application  | Dialogue management     | Timeouts             |
| 4 Transport    | Transport    | TCP, UDP                | Firewall port rules  |
| 3 Network      | Internet     | IP, ICMP                | Routing, subnets     |
| 2 Data link    | Link         | Ethernet, Wi-Fi, ARP    | Switch port security |
| 1 Physical     | Link         | Cables, radio           | Locked rooms         |

TLS does not fit neatly into one OSI layer. It sits between TCP and the application.

Data is **encapsulated** on the way down: an HTTP message is placed in TLS records, in TCP segments, in IP packets, in frames. An IP address identifies a host on a network, and a **port** identifies a service on that host (443 for HTTPS, 53 for DNS, 22 for SSH). **TCP** sets up a connection with a three-step handshake (SYN, SYN-ACK, ACK) and delivers bytes in order. **UDP** sends independent datagrams with no handshake, which is cheaper and easier to spoof.

Private address ranges (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) are not routed on the public internet. **NAT** lets many private hosts share a public address, so one public address in a log may stand for a whole campus.

### DNS, HTTP and TLS with traffic reading

**DNS** turns names into records. `A` holds an IPv4 address, `AAAA` IPv6, `CNAME` an alias, `MX` the mail servers, `TXT` free text, used among other things for email authentication. Your computer asks a **resolver**, which follows the chain from the root to the domain's **authoritative** server and caches answers for the record's **TTL**. Classic DNS over port 53 is neither encrypted nor authenticated. DNSSEC adds signatures so answers can be verified, and DNS over HTTPS or TLS encrypts the query between client and resolver.

**HTTP** is a request and response protocol (its semantics are defined in RFC 9110). A request has a method, a path, headers and sometimes a body. Status codes are grouped: 2xx success, 3xx redirect, 4xx client error, 5xx server error. `401` means not authenticated, `403` means authenticated or known but not allowed.

**TLS** gives the connection confidentiality, integrity and server authentication. In TLS 1.3 (RFC 8446) the client sends a ClientHello with the versions, cipher suites and a key share it offers; the server replies with its choice and key share, then proves its identity with a certificate and a signature. Both sides derive the same session keys. The ephemeral key exchange gives **forward secrecy**: stealing the server's private key later does not decrypt recorded sessions. Early data (0-RTT) is the exception and can be replayed.

TLS does not hide everything. An observer still sees source and destination addresses, ports, timing and sizes. The server name in the ClientHello (SNI) is normally visible too, unless the newer Encrypted Client Hello is in use. The URL path, headers, cookies and body are encrypted.

## Worked example

A student reports that the fictional portal `portal.example.com` "looked strange". You have three excerpts from a lab capture using documentation addresses.

Name lookup:

```text
10:02:11.004 10.0.4.23.51833 > 10.0.0.53.53: A? portal.example.com
10:02:11.019 10.0.0.53.53 > 10.0.4.23.51833: A 203.0.113.80 TTL 300
```

Plain HTTP request and response:

```text
GET /login HTTP/1.1
Host: portal.example.com
User-Agent: Mozilla/5.0

HTTP/1.1 301 Moved Permanently
Location: https://portal.example.com/login
```

TLS summary:

```text
10:02:11.080 ClientHello  SNI=portal.example.com  versions=TLS1.3,TLS1.2
10:02:11.102 ServerHello  version=TLS1.3  cipher=TLS_AES_128_GCM_SHA256
10:02:11.103 Certificate chain (encrypted in TLS 1.3, seen from client logs)
10:02:11.104 subject=portal.example.com issuer=Example Test CA  valid
10:02:11.130 Application Data  523 bytes
```

Read them in order.

1. The client asked its internal resolver 10.0.0.53 and got 203.0.113.80 in 15 ms. The answer may be cached for 300 seconds.
2. The first request used plain HTTP, so anyone on the path could read or change it. The server answered with a redirect to HTTPS. A `Strict-Transport-Security` header, sent over HTTPS, would tell the browser to skip the plain request next time.
3. The handshake chose TLS 1.3 with an AES-GCM cipher suite, and the certificate name matches the host.

Nothing here proves tampering. The next step is to compare the resolved address with the one the owner expects, and to check whether the user saw a certificate warning. State what the evidence shows and what it cannot show: the encrypted application data tells you the size, not the content.

## Common mistakes

- Saying "the site is safe because it has a padlock". The padlock means the connection to that name is protected. A phishing site can have a valid certificate for its own name.
- Believing HTTPS hides which site you visit.
- Reading a NAT address as one person.
- Confusing `401` and `403`.
- Capturing traffic on a network you do not own. Capture only in your own lab or with written authorisation.

## How this is done in industry

Network and security teams rely on firewall and proxy logs, DNS logs, flow records (who talked to whom, how much) and, where needed, packet capture with tools such as Wireshark or tcpdump. Flow records are cheap to keep for a long time; full capture is large and sensitive, so it is kept briefly and with restricted access. Networks are **segmented** so that a compromised laptop in a student lab cannot reach the finance database directly.

A typical failure pattern is a flat network plus an "any to any" firewall rule added to solve an urgent problem and never removed. Reviews with an expiry date on every temporary rule prevent it. Another is an expired certificate causing an outage; teams automate renewal and alert well before expiry.

## Check yourself

1. At which TCP/IP layer is TCP, and what does a port add to an IP address?
2. A capture of HTTPS shows SNI `shop.example.com`. Can the observer see which product page was opened?
3. Why does a server redirect HTTP to HTTPS and also send HSTS?
4. A DNS answer has TTL 300. What does that mean for a change of address?

### Answers

1. The transport layer. The port picks the service on the host, so one address can serve several.
2. Not from the content: the path is encrypted. Size and timing may hint at it, but they do not show it directly.
3. The redirect handles the first insecure request; HSTS makes the browser use HTTPS directly afterwards, closing the window for interception on later visits.
4. Resolvers may keep the old answer for up to 300 seconds, so the change is not seen everywhere at once.

## Do this now

On your own machine run `nslookup example.com` and then open `https://example.com` with the browser developer tools on the Network and Security tabs. Write down the address returned, the TLS version, and the certificate issuer. You are done when you can say which of these an outside observer could also see.

## Practise it

Use the SOC log analysis exercise in the Security Lab, where you read connection and web logs and decide what happened.

## Further study

- [RFC 8446, The Transport Layer Security (TLS) Protocol Version 1.3](https://www.rfc-editor.org/rfc/rfc8446.html)
- RFC 9110, HTTP Semantics
- RFC 1034 and RFC 1035, Domain names
