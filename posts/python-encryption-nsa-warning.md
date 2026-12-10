---
title: "Your Python May Use the Encryption the NSA Just Warned About"
slug: python-encryption-nsa-warning
date: 2026-12-08
topic: python-tooling
authors:
  - khuyen-tran
meta_description: "The NSA says to move to post-quantum encryption now. Check whether your Python, SSH key, and login tokens use the weaker encryption, and fix them."
---

<!-- TODO: add the interview video once it is public on YouTube. Replace VIDEO_ID, then remove this comment's opening and closing markers.

Travis and Dharhas from OpenTeams discuss the advisory and what it means for your code:

<iframe src="https://www.youtube-nocookie.com/embed/VIDEO_ID" title="Travis and Dharhas on the NSA post-quantum advisory" style="width: 100%; aspect-ratio: 16 / 9; border: 0;" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>

-->

Do you know that the encryption you use every day may now be at risk?

Encryption runs under almost everything you do. Every query to Snowflake or call to the OpenAI API sends your credentials and gets your data back over an encrypted connection. You rarely see it, because Python, your browser, and your SSH client choose the encryption for you.

Recently, the US National Security Agency (NSA) published an [advisory](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF) saying AI labs privately found weaknesses in some encryption currently in use, and told everyone to move to post-quantum encryption immediately. Eight tech companies, including Google, Microsoft, OpenAI, and Anthropic, signed a [statement](https://www.anthropic.com/news/joint-statement-post-quantum-cryptography) supporting it. Should you be worried and take action?

This article helps you check whether you're affected and, if you are, gives you three fixes that take a few minutes each.

## What Encryption Is at Risk, and Why Act Now?

There are three generations of encryption you'll meet as a developer, and they aren't all at risk:

| | Where you meet it | Names you might see | Status |
| --- | --- | --- | --- |
| **RSA** | Older SSH keys, the padlock on many websites | RSA | Probably fine for now |
| **Elliptic curves** | Most API calls from Python, new SSH keys, web app logins | X25519, Ed25519, P-256, ES256 | Likely at risk, and the most widely used |
| **Post-quantum** | API calls from Python 3.14, the latest SSH | ML-KEM, ML-DSA | Safe, and what the NSA says to switch to |

The NSA didn't name the encryption, but cryptographer Filippo Valsorda [reads the advisory](https://words.filippo.io/nsa-advisory/) as pointing at the common 256-bit elliptic curves. Elliptic curves are what Python and SSH use by default, so unless you changed your settings, you're likely using them right now.

Nobody has publicly broken elliptic curves yet, but your data is already at risk. Anyone on the network path can save a copy of your encrypted traffic today and read it once the encryption is broken.

```text
Today       laptop ──▶ Snowflake    password + customer rows, encrypted    <- copy saved
Next year   encryption broken       copy decrypted                         <- data exposed
```

You may have also seen headlines that post-quantum encryption was broken. That came from a [separate paper](https://github.com/anthropics/formal-math/blob/main/lattices/papers/01-quasi-polynomial-quantum-algorithms.pdf) showing that breaking it needs a quantum computer too large to build. So this encryption is [still safe to use](https://blog.cloudflare.com/pq-is-still-safe/).

The next three sections show how to check whether you're affected and how to fix it.

## Fix 1: Upgrade Your Connections to Post-Quantum Encryption

### The Problem

Python encrypts every HTTPS call. On Python 3.13 and older, it usually uses X25519, a type of elliptic curve encryption. On Python 3.14 and newer, it usually uses X25519MLKEM768, which adds post-quantum encryption on top of elliptic curve.

But the Python version isn't the only thing that decides which encryption you get. How you installed Python matters too. For example, the same Python 3.12 uses different encryption depending on whether you installed it with uv or Homebrew.

| Python 3.12 installed with | Encryption used |
| --- | --- |
| uv | X25519 (weaker) |
| Homebrew | X25519MLKEM768 (stronger) |

The service you connect to has to support the stronger encryption too. If it doesn't, the connection falls back to the weaker one.

![Python 3.14 offers both X25519MLKEM768, which is post-quantum plus elliptic curve, and X25519, which is elliptic curve only. openrouter.ai supports both and picks the stronger X25519MLKEM768, while github.com over HTTPS supports only X25519 and picks the weaker one.](images/python-encryption-nsa-warning/service-picks-encryption.svg)

I also tested a few services to see which encryption they use. OpenRouter, Anthropic, and GitHub over SSH support the stronger encryption, while GitHub over HTTPS supports only the weaker one.

| Service | Encryption used | Type |
| --- | --- | --- |
| OpenRouter | X25519MLKEM768 | Post-quantum + elliptic curve |
| Anthropic API | X25519MLKEM768 | Post-quantum + elliptic curve |
| GitHub (HTTPS) | X25519 | Elliptic curve |
| GitHub (SSH) | mlkem768x25519 | Post-quantum + elliptic curve |

### How to Fix It

To ensure you are using the stronger encryption, you should upgrade to Python 3.14, or keep your Python version and install it from Homebrew instead.

Use the stronger option where a service offers one. For example, use SSH instead of HTTPS for git, since GitHub's SSH connection is already post-quantum. For services that only use the weaker encryption, like the GitHub API, use API keys and tokens that expire within weeks. A copied key is then useless by the time anyone can read it.

### How to Check Yours

To check your own Python, run this script, which asks Cloudflare's [test page](https://pq.cloudflareresearch.com/cdn-cgi/trace) which encryption your connection uses. The answer appears after `kex=`.

```python
import urllib.request

url = "https://pq.cloudflareresearch.com/cdn-cgi/trace"
body = urllib.request.urlopen(url).read().decode()
kex = [line for line in body.splitlines() if line.startswith("kex=")]
print(kex)
```

On Python 3.12 from `uv`.

```text
['kex=X25519']
```

On Python 3.14 from `uv`.

```text
['kex=X25519MLKEM768']
```

Also run it where your app actually runs, such as its Docker image or server. If it prints `['kex=X25519']` there, that Python still uses the weaker encryption.

## Fix 2: Move Your SSH Login Key Off Elliptic Curves

### The Problem

You use SSH every time you `git push` to GitHub or log in to a remote server. SSH uses encryption in two places:

- **The connection** keeps what you send private. If it breaks, someone could read your code. GitHub's SSH connection is already post-quantum (see Fix 1), so it's safe.
- **The login key** proves you are you. If it breaks, someone could push code as you. On GitHub, it's usually Ed25519, an elliptic curve, so it's at risk.

![An attacker who breaks the SSH connection, which uses post-quantum mlkem768x25519, could read your code, but that is blocked. An attacker who breaks the login key, which uses Ed25519, an elliptic curve, could push code as you, and that may become possible later.](images/python-encryption-nsa-warning/ssh-connection-vs-login-key.svg)

What does this mean for you? Anyone can see your public key at `github.com/<username>.keys`. Once elliptic curves are broken, attackers could work out your private key from it and push code as you.

### How to Fix It

GitHub doesn't accept post-quantum login keys yet, so here are three things you can do now:

- **Switch to an RSA key**, which the NSA still allows. Follow [GitHub's SSH key guide](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/generating-a-new-ssh-key-and-adding-it-to-the-ssh-agent), but create the key with `ssh-keygen -t rsa -b 4096`. Then delete your old Ed25519 key on the [SSH keys page](https://github.com/settings/keys).
- **Turn on [branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)**, so a stolen key can't push to `main` without review.
- **Watch the [GitHub Changelog](https://github.blog/changelog/)** for when GitHub starts supporting post-quantum login keys.

### How to Check Yours

To see the connection and login key GitHub uses, run `ssh -v`:

```bash
ssh -v -T git@github.com 2>&1 | grep -E "kex: algorithm|Server accepts key"
```

You should see something like this:

```text
kex: algorithm: mlkem768x25519-sha256      <- connection
Server accepts key: ... ED25519            <- login key
```

- **Connection:** `mlkem768x25519` means it's post-quantum. Anything else means your SSH is older, so update it, e.g. with `brew upgrade openssh`.
- **Login key:** `ED25519` means elliptic curve, so switch it as described above. `RSA` means you've already switched, and it's fine for now.

## Fix 3: Replace the Weaker Encryption in Your Code

### The Problem

If you are building web apps or APIs in Python, you may be using a library like PyJWT to create login tokens. Many apps sign them with `ES256` or `EdDSA`, both elliptic curve algorithms:

```python
token = jwt.encode({"sub": user_id}, private_key, algorithm="ES256")
```

### How to Fix It

Change `ES256` or `EdDSA` to `ES384`, and create a new key with `ec.SECP384R1()`:

```python
from cryptography.hazmat.primitives.asymmetric import ec

private_key = ec.generate_private_key(ec.SECP384R1())
token = jwt.encode({"sub": user_id}, private_key, algorithm="ES384")
```

### How to Check Yours

Search your project for these elliptic curve algorithms:

```bash
grep -rnE 'ES256|EdDSA|SECP256R1' --include="*.py" .
```

If there are any matches, fix them as shown above.

## Final Thoughts

Even though nothing is broken today, data captured today can be read once the encryption is broken. Since most of these fixes take minutes, it's worth making them now to prevent big problems later.

Here's a quick reminder of the fixes:

- Check that every Python your app runs on uses post-quantum encryption.
- Switch your GitHub SSH login key to RSA.
- Change `ES256` or `EdDSA` to `ES384` in your token code.
- Use API keys that expire within weeks for services on the weaker encryption.

## References

- **[NSA advises immediate transition to post-quantum cryptography](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/)** (NSA, 2026): the Dec 2 advisory and the AI-lab disclosures.
- **[Immediate actions push toward PQC](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF)** (NSA, 2026): the algorithms to inventory and the RSA-3072 and P-384 stopgaps.
- **[What to Make of the NSA Advisory](https://words.filippo.io/nsa-advisory/)** (Filippo Valsorda, 2026): the reading that 256-bit elliptic curves are the target.
- **[Joint statement on post-quantum cryptography](https://www.anthropic.com/news/joint-statement-post-quantum-cryptography)** (Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle, 2026): industry support for the advisory.
- **[Galactic quasi-polynomial quantum algorithms for integral and module lattices](https://github.com/anthropics/formal-math/blob/main/lattices/papers/01-quasi-polynomial-quantum-algorithms.pdf)** (Anthropic, 2026): the separate paper behind the "post-quantum is broken" headlines.
- **[Post-quantum cryptography is still safe](https://blog.cloudflare.com/pq-is-still-safe/)** (Cloudflare, 2026): why that paper doesn't put post-quantum encryption at risk.
