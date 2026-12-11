---

id: sec-f-04
title: Cryptography basics
minutes: 60
prerequisites:

- Bytes, hexadecimal and basic Python

outcomes:

- Apply a salted, deliberately slow hash to password storage
- Compare symmetric and asymmetric encryption and choose one for a task
- Explain how digital signatures and certificates establish trust

---

## Core explanation

### Hashing and password storage

A **cryptographic hash** maps any input to a fixed-size digest, for example SHA-256 gives 256 bits. It is one-way (you cannot compute the input from the digest), and it should be infeasible to find two inputs with the same digest. A hash is not encryption: there is no key and nothing to decrypt. MD5 and SHA-1 have practical collision attacks and should not protect anything new.

Hashes check **integrity**, but a plain hash does not stop an attacker who can change both the file and the published digest. A **MAC** such as HMAC-SHA-256 mixes in a secret key, so only key holders can produce a valid tag.

Passwords need special treatment. People choose guessable ones, and general hashes are very fast, so an attacker with a stolen table can try huge numbers of guesses. Use a **password hashing function** that is slow and memory-hungry, with a unique random **salt** per user. The salt makes precomputed tables useless and hides that two users share a password. The OWASP Password Storage Cheat Sheet (as of December 2026) prefers **Argon2id** with at least 19 MiB of memory, 2 iterations and parallelism 1; then scrypt; bcrypt only for older systems; PBKDF2-HMAC-SHA256 with 600,000 iterations where FIPS compliance is required. An optional **pepper** is one extra secret kept outside the database.

### Symmetric and asymmetric encryption

**Encryption** protects confidentiality: plaintext plus a key gives ciphertext.

In **symmetric** encryption the same key encrypts and decrypts. **AES** is the common standard. It is fast, and it should be used in an **authenticated** mode such as AES-GCM, which detects tampering. GCM needs a nonce that is never repeated with the same key. The old ECB mode must be avoided because equal plaintext blocks give equal ciphertext blocks, so patterns show through. The difficulty is distributing the key.

In **asymmetric** (public key) encryption there is a pair: a **public key** anyone may have and a **private key** kept secret. RSA and elliptic curve schemes are common. It is far slower and handles small inputs, so real protocols are **hybrid**: public key methods agree or protect a random session key, and symmetric encryption protects the data. TLS does exactly this.

| Property     | Symmetric         | Asymmetric               |
| ------------ | ----------------- | ------------------------ |
| Keys         | One shared secret | Public and private pair  |
| Speed        | Fast              | Slow                     |
| Typical use  | Bulk data         | Key exchange, signatures |
| Main problem | Sharing the key   | Trusting the public key  |

Large quantum computers would break RSA and elliptic curve methods, so standards bodies have published post-quantum algorithms and migration is under way; check current NIST guidance.

### Signatures and PKI

A **digital signature** is made with the private key and checked with the public key. It gives integrity, authenticity and non-repudiation (as far as the key was really kept private). The message is hashed and the hash is signed. A signature does not hide the message.

How do you know a public key belongs to `bank.example.com`? A **public key infrastructure** (PKI) answers this with **certificates**: a statement binding a name to a public key, signed by a **certificate authority** (CA). Your operating system or browser holds trusted **root** certificates. A server usually sends its leaf certificate and one or more **intermediates**, forming a chain up to a trusted root. The client checks the signatures, the validity dates, that the name matches, that the certificate may be used for this purpose, and revocation information where available. A certificate proves control of a name. It does not prove that the owner is honest.

## Worked example

Fictional Nadi Institute stores passwords for its portal. The code below uses scrypt from the standard library with a random salt, and verifies with a constant-time comparison.

```python runnable
import hashlib, hmac, secrets

def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=5,
                            maxmem=2**26)
    return salt, digest

def verify(password, salt, digest):
    return hmac.compare_digest(hash_password(password, salt)[1], digest)

s1, d1 = hash_password("monsoon-tiffin-42")
s2, d2 = hash_password("monsoon-tiffin-42")
print("same password, same digest:", d1 == d2)
print("correct password:", verify("monsoon-tiffin-42", s1, d1))
print("wrong password:  ", verify("monsoon-tiffin-43", s1, d1))
print("digest length:", len(d1), "bytes")
print("sha256 of same text:", hashlib.sha256(b"monsoon-tiffin-42").hexdigest()[:16], "...")
```

Output (the SHA-256 prefix is fixed, the scrypt digests change each run):

```text
same password, same digest: False
correct password: True
wrong password:   False
digest length: 64 bytes
sha256 of same text: 895ce6eb723c5f45 ...
```

The parameters `n=2**14, r=8, p=5` are one of the scrypt settings listed by OWASP. The two equal passwords produce different digests because of the salt. SHA-256 alone would give every user of that password the same value, and it is far too fast for this job.

## Common mistakes

- Saying a password is "encrypted" when it should be hashed. Encryption can be reversed with the key.
- Using one fixed salt for everyone, or a bare fast hash.
- Writing your own cipher or protocol. Use a reviewed library.
- Reusing a GCM nonce, or using ECB mode.
- Hard-coding keys in source code or a repository.
- Turning off certificate verification to "fix" a connection error.

## How this is done in industry

Applications use framework password hashers and managed **key management services** or hardware security modules, so that private keys are used without being copied around. Secrets sit in a secrets manager, keys are **rotated**, and certificates are issued and renewed automatically. Password parameters are raised over time and old hashes are upgraded when a user next signs in.

A common failure pattern is good algorithms with poor key handling: a strong cipher whose key sits in the same database dump, or a private key committed to a repository. Secret scanning in the pipeline and an immediate rotation plan help. Another is an expired or misissued certificate that nobody was monitoring.

## Check yourself

1. Why is a plain SHA-256 a poor way to store passwords?
2. You must send a 2 GB file to a partner who has a public key. What approach works?
3. What does a valid signature on a software package tell you, and what not?
4. What does a certificate bind together?

### Answers

1. It is fast, so guessing is cheap, and without a salt equal passwords look equal and precomputed tables work.
2. Encrypt the file with a random symmetric key, then protect that key with the partner's public key.
3. That the holder of the private key signed these exact bytes. It does not show that the software is free of flaws or that the key was not stolen.
4. A name (identity) and a public key, signed by a certificate authority, with a validity period.

## Do this now

Run the code above, then change `p` from 5 to 1 and time both with `time.perf_counter`. You are done when you can state roughly how the cost changed and why an attacker cares.

## Practise it

The secure code review exercise in the Security Lab includes code where you judge how secrets and passwords are handled.

## Further study

- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- FIPS 197, Advanced Encryption Standard
- FIPS 180-4, Secure Hash Standard
- RFC 5280, Internet X.509 PKI certificate profile
