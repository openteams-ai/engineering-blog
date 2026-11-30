---
title: "ZDR Isn't Enough: Two Extra Guards to Put in Front of OpenRouter"
slug: zdr-isnt-enough-openrouter
date: 2026-11-30
topic: ai-engineering
authors:
  - khuyen-tran
meta_description: "Zero Data Retention didn't stop prompts being stolen from breached AI providers. Opt out of Safety Retention and mask secrets locally to close the gaps."
focus_keyword: openrouter zero data retention
---

Have you ever turned on "Zero Data Retention" in OpenRouter and assumed your prompts were now safe?

Zero Data Retention (ZDR) is a setting that sends your requests only to providers that promise not to store your prompts or the model's answers.

Security firm Dragos [tested this](https://www.dragos.com/blog/ai-supply-chain-security-canary-tokens). From July to November 2026, they sent about two million prompts to AI providers. Each prompt held a fake password or key that alerted Dragos if anyone used it.

Some of those fake keys got used. Unknown attackers had broken into three providers and copied the prompts. The providers had no idea until Dragos told them. Some of the stolen prompts were sent with ZDR turned on.

This article explains what ZDR does and doesn't protect, how OpenRouter responded, and two guards you can add to cover what's left.

## What ZDR Covers, and What It Doesn't

ZDR is a policy, not a security feature. It only sends your prompts to providers that promise not to store them. It can't protect you from an attacker who is already inside one of those providers.

```text
your prompt ──▶ OpenRouter ──▶ provider ──▶ model ──▶ deleted
  (AWS key)                       │                    ▲
                                  │                    └─ ZDR covers this
                                  └──▶ attacker copies it on arrival
```

Dragos found that the copying happened as requests arrived. Some stolen keys came from requests the provider rejected before any model ran them.

The stolen keys were used fast. One fake AWS key was sent on October 21, used the next day, and still in use three weeks later.

## How OpenRouter Responded, and What It Doesn't Solve

OpenRouter says its own systems were not breached. On November 22, 2026, it [posted these changes](https://openrouter.ai/blog/announcements/data-processing-incidents-on-inference-providers/).

Done:

- Removed 3 unnamed providers after researchers found their data was compromised or their privacy policies weren't followed
- Took 125 endpoints off the ZDR list because it could no longer trust them to keep the no-storage promise
- Notified customers whose prompts may have gone to the flagged providers

Underway:

- Regular tests that send fake keys through providers and watch for anyone using them
- Checks on whether providers secretly pass requests on to other companies
- Adding endpoints back to ZDR only after they have been checked

These changes help, but they leave three gaps.

| Gap | Why the response can't fix it | Guard that closes it |
| --- | --- | --- |
| Safety Retention is still allowed by default | It's an account setting, and the default didn't change | Guard 1: set "ZDR only" |
| A future breach inside a ZDR provider | Testing providers finds leaks after they happen | Guard 2: mask secrets locally |
| ZDR is still a promise | OpenRouter can't check a provider's internals | Guard 2: nothing worth stealing |

## Guard 1: Opt Out of Safety Retention

[Safety Retention](https://openrouter.ai/blog/announcements/introducing-safety-retention/) is a middle privacy level. A provider at this level may keep any prompt to scan for misuse like hacking or weapons questions, but doesn't train on it.

The table below shows the three ways your prompt can still be kept or copied, and which setting or guard stops each one.

| Level | Keeps your prompt? | Trains on it? | What removes it |
| --- | --- | --- | --- |
| Retention and Training | Yes | May | ZDR toggle |
| **Safety Retention** | **May keep any prompt** | No | Guard 1: set "ZDR only" |
| Breach inside a ZDR provider | An attacker copies it | Unknown | Guard 2: mask secrets locally |

The catch is that ZDR alone doesn't remove Safety Retention providers. On self-serve accounts, they still count as eligible when ZDR is on. Google, for example, requires Safety Retention for its models on Vertex and may keep flagged prompts for up to 90 days.

To opt out:

1. Open OpenRouter Settings, then Privacy.
2. Set "ZDR only" for Google models and for all other models.

The [ZDR docs](https://openrouter.ai/docs/guides/features/zdr) describe both settings. Setting them at the account level covers every request from your key, so one forgotten flag in code can't undo it.

You can still add `zdr` to each request as a backup. It can only make a request stricter, never looser than the account setting.

```python
import os

from openai import OpenAI

client = OpenAI(
    base_url="https://openrouter.ai/api/v1",
    api_key=os.environ["OPENROUTER_API_KEY"],
)

response = client.chat.completions.create(
    model="deepseek/deepseek-v4-flash",
    messages=[{"role": "user", "content": "Why does my database connection fail?"}],
    extra_body={"provider": {"zdr": True}},
)
```

The trade-off is that models served only by Safety Retention providers, such as Gemini on Vertex, stop working.

## Guard 2: Mask Secrets Before the Prompt Leaves

Guard 1 controls where your prompt goes. Guard 2 controls what's in it.

OpenRouter has its own "Secrets: Redact" guardrail, but it masks keys after OpenRouter receives them. The key has already left your machine. Masking on your side means the key never leaves.

Here's the kind of prompt a coding agent sends when it asks for help debugging.

```text
Why does this fail?
client = OpenAI(api_key="sk-or-v1-abc123def456ghi789")
engine = create_engine("postgresql://admin:Sup3rS3cret!@db.internal:5432/sales")
boto3.client("s3", aws_access_key_id="AKIAIOSFODNN7EXAMPLE")
```

It holds three secrets. Each one needs a different way to find it.

```text
1. Values you already hold    env vars named *_KEY, *_TOKEN, *_SECRET, *_PASSWORD
2. Known key formats          AKIA..., ghp_..., sk-..., private key blocks
3. Secret-shaped text         user:password@ inside URLs
```

### Find Secrets You Already Hold

The safest match is an exact one. If a secret is in your environment, look for its value in the prompt.

```python
import re

SECRET_NAME = re.compile(r"(KEY|TOKEN|SECRET|PASSWORD)$")


def known_values():
    return {
        name: value
        for name, value in os.environ.items()
        if SECRET_NAME.search(name) and len(value) >= 8
    }
```

This catches keys with no public format, like the OpenRouter key above.

### Find Known Key Formats

[detect-secrets](https://github.com/Yelp/detect-secrets) ships rules for common key formats, such as AWS, GitHub, OpenAI, and Slack keys.

```bash
pip install detect-secrets
```

*This article uses detect-secrets v1.5.0.*

Turn on only the format rules.

```python
from detect_secrets.core.scan import scan_line
from detect_secrets.settings import transient_settings

FORMAT_PLUGINS = [
    {"name": name}
    for name in [
        "AWSKeyDetector",
        "GitHubTokenDetector",
        "OpenAIDetector",
        "PrivateKeyDetector",
        "SlackDetector",
    ]
]
```

detect-secrets also has rules that flag any random-looking string. With those on, `scan_line` flagged ordinary words in the prompt. Here is part of what it returned.

```text
Base64 High Entropy String | postgresql
Base64 High Entropy String | internal
Base64 High Entropy String | conn
AWS Access Key             | AKIAIOSFODNN7EXAMPLE
```

Masking `postgresql` would break the prompt, so this guard leaves those rules off.

### Find Passwords in URLs

None of the format rules caught the Postgres password. A short regex does.

```python
URL_PASSWORD = re.compile(r"(\w+://[^:/\s]+:)([^@\s]+)(@)")
```

### Put It Together

`mask` runs all three checks and swaps each secret for a named placeholder.

```python
def mask(prompt: str) -> str:
    for name, value in known_values().items():
        prompt = prompt.replace(value, f"[secret: {name}]")
    with transient_settings({"plugins_used": FORMAT_PLUGINS}):
        for line in prompt.splitlines():
            for found in scan_line(line):
                prompt = prompt.replace(found.secret_value, f"[secret: {found.type}]")
    return URL_PASSWORD.sub(r"\1[secret: password in a URL]\3", prompt)
```

Run it on the prompt from earlier.

```python
os.environ["OPENROUTER_API_KEY"] = "sk-or-v1-abc123def456ghi789"

prompt = """Why does this fail?
client = OpenAI(api_key="sk-or-v1-abc123def456ghi789")
engine = create_engine("postgresql://admin:Sup3rS3cret!@db.internal:5432/sales")
boto3.client("s3", aws_access_key_id="AKIAIOSFODNN7EXAMPLE")"""

print(mask(prompt))
```

```text
Why does this fail?
client = OpenAI(api_key="[secret: OPENROUTER_API_KEY]")
engine = create_engine("postgresql://admin:[secret: password in a URL]@db.internal:5432/sales")
boto3.client("s3", aws_access_key_id="[secret: AWS Access Key]")
```

All three secrets are gone, and the code around them is intact.

The named placeholder keeps the model useful. When it sees `[secret: OPENROUTER_API_KEY]`, it writes `os.environ["OPENROUTER_API_KEY"]` instead of pasting a key into the code.

Call `mask` on every prompt before it's sent.

```python
response = client.chat.completions.create(
    model="deepseek/deepseek-v4-flash",
    messages=[{"role": "user", "content": mask(prompt)}],
    extra_body={"provider": {"zdr": True}},
)
```

### What Masking Can't Catch

Masking has limits. It can't catch:

- Secrets with no known name or format, such as a password read with `getpass()` and printed
- Very short secrets
- Text inside images
- Anything that isn't a secret, such as personal data, customer records, or proprietary code

For that last group, the only safe option is a model that runs on your own machine or network.

## Final Thoughts

ZDR decides who gets your prompt. It can't stop someone who has already broken into that provider. OpenRouter's response makes breaches less likely, but it can't rule them out.

So assume any prompt can leak, and control what goes into it.

```text
[ ] OpenRouter Settings → Privacy → "ZDR only" for Google and for all other models
[ ] zdr: true in code, as a backup
[ ] mask() runs on every prompt before it's sent
[ ] Rotate any key that has ever appeared in a prompt
```

The last item matters most. Masking protects the prompts you send from now on. Any key that has already been in a prompt should be treated as exposed.

## References

- **[Three breaches, endless leaks: Your AI supply chain needs canaries](https://www.dragos.com/blog/ai-supply-chain-security-canary-tokens)** (HD Moore, Dragos, 2026): two million seeded prompts, three breached providers, stolen ZDR requests, and how fast the stolen keys were used.
- **[Data processing incidents on inference providers](https://openrouter.ai/blog/announcements/data-processing-incidents-on-inference-providers/)** (OpenRouter, 2026): the 3 removed providers, 125 endpoints taken off ZDR, and the checks underway.
- **[Introducing Safety Retention](https://openrouter.ai/blog/announcements/introducing-safety-retention/)** (OpenRouter, 2026): the three privacy levels and what Safety Retention may store.
- **[Zero Data Retention docs](https://openrouter.ai/docs/guides/features/zdr)** (OpenRouter, 2026): the "ZDR only" settings, the per-request `zdr` flag, and Google's Safety Retention on Vertex.
