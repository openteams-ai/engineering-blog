---
title: "RSA Isn't Broken, but Your Python Code Might Use What Is: Four Post-Quantum Checks"
slug: post-quantum-checks-python
date: 2026-12-08
topic: python-tooling
authors:
  - khuyen-tran
meta_description: "The NSA says to move to post-quantum encryption now. Run four quick checks to find the weaker encryption in your Python setup, SSH keys, and code, and fix it."
---

Have you heard that RSA was broken and wondered whether to panic?

RSA isn't broken. But in the same week, the NSA told everyone to move to post-quantum encryption immediately, because the encryption most code uses today could be weaker than we thought.

The two stories landed days apart, so most coverage mixed them up.

```text
Nov 30   Anthropic: quantum attack on new encryption   -> needs an impossible computer, ignore
Dec 2    NSA: move to post-quantum now, no details     -> this one matters
```

The NSA's [advisory](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF) says AI labs privately disclosed discoveries that weaken "some cryptographic systems currently in use." Eight tech companies, including Google, Microsoft, OpenAI, and Anthropic, backed it. None of them said what to change in your code.

This article skips the first story and gives four checks for the second, each one you can run on your laptop in a few minutes.

## What's at Risk, and What Isn't

There are three generations of encryption you'll meet in Python code. The middle one is at risk, and it's today's default.

```text
RSA              oldest   probably fine for now   <- NSA stopgap
Elliptic curves  newer    likely at risk          <- X25519, P-256, Ed25519, ES256 tokens
Post-quantum     newest   safe                    <- ML-KEM, ML-DSA, where to move
```

The advisory names no algorithm. Cryptographer Filippo Valsorda [reads its list of what to drop](https://words.filippo.io/nsa-advisory/) as pointing at 256-bit elliptic curves, while RSA-3072 and the larger P-384 curve stay acceptable as stopgaps.

The urgent part is your connections, not your keys. An attacker can record encrypted traffic today and read it once the attack gets cheaper.

```text
your request today ──▶ encrypted with X25519 ──▶ recorded by an attacker
                                                        │
                                    attack gets cheaper ┘──▶ read later
```

Waiting for a public break doesn't protect data you've already sent. That's why the first check is about connections.

## Check 1: Make Sure Python Uses Post-Quantum Encryption

Every HTTPS call your code makes starts by agreeing on a secret key with the server. Python doesn't do this itself. It hands the job to the OpenSSL library it comes with, so that library decides how strong the encryption is, not your code.

To see what your Python uses, save this as `check_kex.py`. It asks Cloudflare's [test page](https://pq.cloudflareresearch.com/cdn-cgi/trace), which reports the key exchange back in a `kex=` line.

```python
import ssl
import urllib.request

url = "https://pq.cloudflareresearch.com/cdn-cgi/trace"
body = urllib.request.urlopen(url).read().decode()
kex = [line for line in body.splitlines() if line.startswith("kex=")]
print(ssl.OPENSSL_VERSION, kex)
```

On Python 3.12 from `uv`.

```text
OpenSSL 3.0.16 11 Feb 2025 ['kex=X25519']
```

On Python 3.14 from `uv`.

```text
OpenSSL 3.5.9 29 Sep 2026 ['kex=X25519MLKEM768']
```

`X25519MLKEM768` combines the old elliptic curve method with a post-quantum one, so an attacker would have to break both. Running the same script on every Python install on one laptop shows that the OpenSSL version decides the result, not the Python version.

```text
Python install          comes with OpenSSL   encryption used
uv 3.11 / 3.12 / 3.13   3.0                  X25519           <- weaker
uv 3.14                 3.5                  X25519MLKEM768   <- stronger
Homebrew 3.12           3.6                  X25519MLKEM768   <- stronger, same old Python version
macOS built-in 3.9      LibreSSL 2.8         X25519           <- weaker
```

To fix it, upgrade to Python 3.14, or keep your version and install one built with OpenSSL 3.5 or newer, such as Homebrew's.

The server has to support it too. A connection uses the strongest encryption both sides know, so even Python 3.14 falls back to the weaker one when the server doesn't offer post-quantum.

```bash
for host in openrouter.ai api.anthropic.com github.com; do
  printf "%-18s " $host
  echo | openssl s_client -connect $host:443 -servername $host 2>/dev/null \
    | grep -E "Negotiated TLS1.3 group|Peer Temp Key" | head -1
done
```

```text
openrouter.ai      Negotiated TLS1.3 group: X25519MLKEM768   <- stronger
api.anthropic.com  Negotiated TLS1.3 group: X25519MLKEM768   <- stronger
github.com         Peer Temp Key: X25519, 253 bits           <- weaker, only GitHub can turn it on
```

You can't fix the server side yourself, so note which services you call are still weaker and check them again later.

## Check 2: Check Your SSH Keys

SSH has two parts: the connection, and the key you log in with. Use `ssh -v` to see both when you connect to GitHub.

```bash
ssh -v -T git@github.com 2>&1 | grep -E "kex: algorithm|Server accepts key"
```

```text
debug1: kex: algorithm: mlkem768x25519-sha256                 <- connection: post-quantum
debug1: Server accepts key: ~/.ssh/id_ed25519 ED25519 ...     <- login: elliptic curve
```

With OpenSSH 10, the connection is already post-quantum, so recorded traffic stays unreadable. The login key is still Ed25519, an elliptic curve. To list the types of all your keys.

```bash
for f in ~/.ssh/*.pub; do ssh-keygen -lf "$f"; done
```

```text
256 SHA256:... (ED25519)    <- elliptic curve
4096 SHA256:... (RSA)       <- NSA stopgap
```

There's no need to stop using GitHub. The remaining risk is smaller: your public key is visible to anyone at `github.com/<username>.keys`, so once the attack gets cheap, someone could work backwards from it to your private key.

GitHub doesn't accept post-quantum login keys yet, so here are three things you can do now.

```text
Stopgap        log in with an RSA key: ssh-keygen -t rsa -b 4096
Limit damage   branch protection, so a stolen key can't push to main without review
Watch          GitHub Changelog RSS (github.blog/changelog/feed/) for post-quantum login keys
```

## Check 3: Find and Replace the Weaker Encryption in Your Code

Upgrading Python fixes connections, but not the encryption your own code chooses, such as the algorithm that signs your login tokens.

This script searches your `.py` files for the names of the elliptic curves the advisory points at.

```python
import re
import sys
from pathlib import Path

AT_RISK = re.compile(
    r"SECP256R1|SECP256K1|Ed25519|X25519|"
    r"[\"'](ES256|ES256K|EdDSA)[\"']"
)

for path in Path(sys.argv[1]).rglob("*.py"):
    for number, line in enumerate(path.read_text().splitlines(), 1):
        if AT_RISK.search(line):
            print(f"{path}:{number}: {line.strip()}")
```

Running it on a small demo app finds a signing key, a webhook key, and a login token.

```bash
python find_ecc.py demo_app
```

```text
demo_app/auth.py:4: signing_key = ec.generate_private_key(ec.SECP256R1())
demo_app/auth.py:5: webhook_key = ed25519.Ed25519PrivateKey.generate()
demo_app/auth.py:10: return jwt.encode({"sub": user_id}, signing_key, algorithm="ES256")
```

What to switch each match to depends on what it does.

```text
You found                          Switch to now                        Later
ES256 / EdDSA (login tokens)       ES384, since PyJWT has no            ML-DSA, once PyJWT supports it
                                   post-quantum option yet
SECP256R1 / Ed25519 (your own      ML-DSA via cryptography              already post-quantum
signatures, e.g. webhooks)         (P-384 if the other side can't
                                   accept ML-DSA yet)
X25519 (your own key exchange)     ML-KEM-768 via cryptography          already post-quantum
```

For login tokens, the change is one word. ES384 uses P-384, a bigger version of the same curve that the NSA still approves.

```python
import jwt
from cryptography.hazmat.primitives.asymmetric import ec

payload = {"sub": "user-42"}

# Before
token = jwt.encode(payload, ec.generate_private_key(ec.SECP256R1()), algorithm="ES256")

# After
token = jwt.encode(payload, ec.generate_private_key(ec.SECP384R1()), algorithm="ES384")
```

P-384 is still elliptic curve math, so plan to move to ML-DSA once PyJWT supports it.

For signatures your code handles directly, such as webhooks between your own services, you can go post-quantum today. `cryptography` 51 already includes ML-DSA.

```python
from cryptography.hazmat.primitives.asymmetric import mldsa

signing_key = mldsa.MLDSA65PrivateKey.generate()
signature = signing_key.sign(b"webhook body")
signing_key.public_key().verify(signature, b"webhook body")  # raises InvalidSignature if tampered
```

*This article uses cryptography v51.0.1 and PyJWT v2.15.1.*

Post-quantum signatures are much bigger, so check anything sized for the old ones before you switch.

```text
Where the signature goes   Limit       P-256 (71 bytes)   ML-DSA-44 (2,420 bytes)
VARCHAR(255) column        255 chars   fits               doesn't fit   <- login breaks
Browser cookie             ~4 KB       fits easily        ~3.2 KB encoded, tight
Normal API call            no limit    fits               fits
```

## Check 4: Make Sure the Change Actually Took Effect

A change can fail quietly, with no error. There are two places it usually happens.

The first is running on a different Python than the one you upgraded. A virtual environment, Docker image, or cron job can still use an older Python.

```bash
.venv/bin/python check_kex.py
```

```text
OpenSSL 3.0.16 11 Feb 2025 ['kex=X25519']    <- this venv still uses 3.12
```

The second is the code that checks tokens. Switching how you create tokens isn't enough if the check still accepts the old algorithm. This is often left in on purpose so users with old tokens stay logged in during the switch.

```python
import jwt
from cryptography.hazmat.primitives.asymmetric import ec

old_key = ec.generate_private_key(ec.SECP256R1())
old_token = jwt.encode({"sub": "user-42"}, old_key, algorithm="ES256")

for allowed in (["ES256", "ES384"], ["ES384"]):
    try:
        jwt.decode(old_token, old_key.public_key(), algorithms=allowed)
        print(f"algorithms={allowed}: ES256 token accepted")
    except jwt.InvalidTokenError as error:
        print(f"algorithms={allowed}: rejected ({type(error).__name__})")
```

```text
algorithms=['ES256', 'ES384']: ES256 token accepted
algorithms=['ES384']: rejected (InvalidAlgorithmError)
```

To fix it, run the Check 1 script with the Python your app actually uses, and remove `"ES256"` from `algorithms` once old tokens have expired.

## Final Thoughts

The lattice paper made headlines, but the NSA advisory is the one that needs action. The fixes for your own setup are small: a Python upgrade, a key choice, and a one-word change in your token code.

Anything sent over the weaker encryption before you upgraded may be read later. Rotate the secrets that crossed those connections first, starting with what would hurt most if read in a year.

Here's the checklist.

```text
[ ] The Python your app runs on prints kex=X25519MLKEM768
[ ] You know which services you call still use X25519
[ ] You know your SSH login key type, and have a plan for it
[ ] The scanner finds no SECP256R1, Ed25519, ES256, or EdDSA in your code
[ ] jwt.decode lists only ES384 once old tokens have expired
[ ] Secrets sent over old connections are rotated
```

These checks cover your laptop and your Python code. Server configuration, internal certificates, and vendors' systems need their own review.

## References

- **[NSA advises immediate transition to post-quantum cryptography](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/)** (NSA, 2026): the Dec 2 advisory and the AI-lab disclosures.
- **[Immediate actions push toward PQC](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF)** (NSA, 2026): the algorithms to inventory and the RSA-3072 and P-384 stopgaps.
- **[Joint statement from ONCD, NSA, and CISA](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662453/joint-statement-from-oncd-nsa-and-cisa-on-recent-advances-in-cryptographic-and/)** (2026): the assessment that the findings are "not an immediate and widespread threat."
- **[What to Make of the NSA Advisory](https://words.filippo.io/nsa-advisory/)** (Filippo Valsorda, 2026): the reading that 256-bit elliptic curves are the target.
- **[Joint statement on post-quantum cryptography](https://www.anthropic.com/news/joint-statement-post-quantum-cryptography)** (Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle, 2026): industry support for the advisory.
- **[Inside the 'horrible game of telephone'](https://www.cnn.com/2026/12/05/business/ai-companies-doomsday-forecasts-blind-spot)** (CNN, 2026): how the lattice paper and the advisory got mixed up.
