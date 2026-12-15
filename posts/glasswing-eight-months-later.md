---
title: "Glasswing, Eight Months On: What Worked, What Didn't, and Where Open Source Security Stands"
slug: glasswing-eight-months-later
date: 2026-12-09T09:00:00-05:00
topic: python-tooling
authors:
  - daina-bouquin
meta_description: "Eight months after Glasswing: what AI vulnerability scanning did for open source, what it cost maintainers, and where supply chain security stands."
focus_keyword: glasswing
---

Anthropic launched Project Glasswing on 7 April 2026 to give a small group of organizations early access to Claude Mythos Preview, a model Anthropic said was unusually good at finding and exploiting software vulnerabilities. The goal of the project is to enable people to find and fix flaws in critical software before attackers do.

Eight months later, it's worth asking what Glasswing did for open source, what it cost the people who maintain it, and where open source supply chain security stands now.

The short answer is that the early rollout was closed, and it pushed a lot of work onto maintainers who hadn't asked for it. Since October, access has opened up, and many of the findings have held. But the work of checking and fixing them falls on maintainers, many of whom are volunteers.

This post draws on public data, curl's write-up, and JupyterLab, where my colleague Michał (Mike) Krassowski is a core maintainer.

## How it started

The first group included about 50 organizations: a dozen launch partners, mostly large technology companies, plus more than 40 organizations that build or maintain critical software. Anthropic committed up to $100 million in model credits and $4 million in donations to open source security groups. In June, it [added about 150 more organizations](https://www.anthropic.com/news/expanding-project-glasswing).

Individual maintainers could also apply for access. For most of them, though, Glasswing showed up as vulnerability reports in their inbox, often in large batches, from scans someone else had run. In April, Daniel Stenberg, who leads curl, [warned](https://www.theregister.com/2026/04/10/project_glasswing/) that this "adds more load on countless open source maintainers already struggling."

## What worked

Many of the bugs are real. Before launching its scanning service in October, Anthropic had penetration testers check 97 critical and high findings from an early version, and [85 held up](https://infoq.com/news/2026/10/anthropic-oss-security-scanner).

JupyterLab's [4.6.7 release](https://github.com/jupyterlab/jupyterlab/releases/tag/v4.6.7) on 3 December fixed sixteen vulnerabilities, twelve of them rated high, and fifteen came from Anthropic's reports. Half of the twelve highs are cross-site scripting bugs, where a crafted notebook or file runs its own JavaScript in your JupyterLab tab. Most of the rest let a single click do something you didn't intend, such as running code or installing a package. Because the JupyterLab page is connected to the server that runs your code, these bugs are serious. In the worst case, [opening a notebook someone sent you](https://github.com/jupyterlab/jupyterlab/security/advisories/GHSA-x6gv-jwhv-j8w6) let an attacker read and write your files and run code as you. Two more bugs were caught in the 4.7 beta and [fixed](https://github.com/jupyterlab/jupyterlab/pull/20588) [in public](https://github.com/jupyterlab/jupyterlab/pull/20589) before any stable release contained them.

Access is also much wider than it was. In October, Anthropic folded Glasswing into its [Cyber Verification Program](https://www.anthropic.com/research/cyber-verification-program), where security teams, open source maintainers and individual researchers with a track record of reported vulnerabilities can now apply for access to Claude Mythos 5.1. It also launched [OSS Scanner](https://red.anthropic.com/oss-scanner/), a free, opt-in service modeled loosely on Google's OSS-Fuzz. Core maintainers of established projects apply with a pull request, and Anthropic scans the project regularly and emails the findings, often with a way to reproduce the bug and a suggested patch. These reports skip Anthropic's human review, so they arrive sooner. In return, maintainers aren't held to the usual 90-day deadline for making a vulnerability public when nobody has validated the finding.

## What didn't work

Findings far outnumber fixes. Patrick Garrity at VulnCheck, a company that sells vulnerability data, tracks the public ledger Anthropic keeps of what it has reported. His [November review](https://www.vulncheck.com/blog/anthropic-glasswing-november-update) counted 37,966 findings and 217 marked as fixed. The ledger may undercount fixes, since Garrity separately found 442 CVEs (public IDs for confirmed vulnerabilities) credited to Anthropic this year. Either way, the gap is large.

The severity labels also appear inflated. Severity is usually a CVSS score from 0 to 10, where 7.0 to 8.9 is high and 9.0 and above is critical. In September, Garrity found that Claude rated 91.5% of its findings critical or high. Maintainers rated 51.3% of the same findings that way. An inflated label costs a maintainer time even when the bug is real.

And the work has moved to maintainers. As Chainguard's Dan Lorenc [pointed out](https://www.chainguard.dev/unchained/the-hardest-fork) in May, the process for privately reporting vulnerabilities was designed for a time when "finding a serious vulnerability took weeks of expert work." A model, he wrote, can now find hundreds overnight, and many projects have one or two volunteers.

At JupyterLab, that meant more than 100 reports. Most held up, though not always at the severity stated. Mike estimates over 100 hours of work so far, by him and others, about 70 of them by OpenTeams and Quansight. Some of that went to infrastructure. GitHub's private workspace for security fixes [doesn't run CI](https://docs.github.com/en/code-security/tutorials/fix-reported-vulnerabilities/collaborate-in-a-fork), the automated tests that check each change, so the team set up a separate private repository and kept running out of paid CI minutes.

curl's [first batch](https://daniel.haxx.se/blog/2026/11/18/curl-on-oss-scanner/) went differently. Of 45 reports, five were confirmed as low-severity vulnerabilities and 36 were ordinary bugs with no security impact, and Stenberg says curl may reconsider taking part. Some of the difference likely comes down to threat model, meaning what an attacker could actually do with a bug in a particular program. A slip that's minor in a command-line tool can be serious in a browser application connected to a server that runs code.

Most of Anthropic's money for this comes as credits rather than funding for people. Its [$35 million Defender Advantage Fund](https://claude.com/blog/bringing-claude-mythos-5-to-more-defenders), launched in August, is paid in Claude credits, which can run scans and draft patches but don't pay anyone's time.

## Where things stand today

AI-found bugs now come from many researchers, not only Anthropic. Ten of the sixteen JupyterLab bugs were also reported independently by others. If several people with AI tools find the same bug, attackers can find it too, so the risky period is the time between a fix's release and your installing it. Don't rely on alerts to cover that period. Dependabot reads from GitHub's Advisory Database, and when I checked on 9 December, JupyterLab's new advisories weren't in it yet and had no CVEs. JupyterLab publishes its advisories as soon as fixes ship, instead of waiting for GitHub, which assigns CVEs for advisories on its platform, to review them. That review has a backlog: in September, GitHub [said](https://github.com/orgs/community/discussions/207039) CVE requests were taking about five weeks.

The other half of supply chain security is what you install, and 2026 has been a hard year for it. In May, a self-spreading attack called Mini Shai-Hulud [compromised packages](https://thehackernews.com/2026/05/mini-shai-hulud-worm-compromises.html) on npm and PyPI, including releases of TanStack and of Mistral AI's Python client. It stole developer and build-system credentials and used them to publish poisoned versions. Some of those versions carried valid provenance attestations, the signed records of where and how a package was built. In June, an attack called Hades [hit 19 PyPI packages](https://thehackernews.com/2026/06/hades-pypi-attack-19-packages-poisoned.html), including a cluster of bioinformatics tools.

The main defense has been to wait. In many recent incidents, malicious versions were pulled within hours, so tools now hold off on brand-new releases, a practice called a cooldown. Since July, Dependabot [waits three days by default](https://github.blog/security/supply-chain-security/the-case-for-a-cooldown-why-dependabot-now-waits-before-issuing-version-updates/) before proposing routine updates, while security updates still go through right away. pip, uv and npm can all skip releases newer than a chosen age. PyPI also [stopped accepting new files](https://bleepingcomputer.com/news/security/github-pypi-add-time-absed-defenses-against-supply-chain-attacks) for releases more than 14 days old. GitHub can warn you when a dependency is [known malware](https://github.blog/security/vulnerability-research/how-we-took-malware-advisories-beyond-npm/), but that alert is off by default.

The two problems overlap. One of JupyterLab's high-severity bugs was in its Extension Manager, which looked for updates under a PyPI name [nobody had registered](https://github.com/jupyterlab/jupyterlab/security/advisories/GHSA-7mxp-rxgc-hxp8). Anyone who claimed that name could have had their package installed by any user with the Extension Manager turned on who clicked "Update to". Anthropic's scanner found that supply chain hole.

## So where does that leave us?

Glasswing began as a closed program that sent work to maintainers who weren't part of it, and the gap between findings and fixes is real. But many of the findings have held up, access has widened a lot, and projects like JupyterLab are fixing serious bugs, some before they ever ship. What hasn't changed is who does the checking and fixing. So far, that's mostly volunteers, or companies that choose to pay for their time.

## If you use open source

1. Update JupyterLab to 4.6.7 now, without waiting for an automated alert. JupyterLab says no fixed 4.5 release is planned.
2. Turn on Dependabot malware alerts under Settings → Advanced security → Dependabot.
3. Set a cooldown of a few days for routine dependency updates, and install security releases promptly.
4. Drop dependencies you don't need.
5. If you sell software in the EU, check that you can meet the [Cyber Resilience Act's](https://www.traverssmith.com/knowledge/knowledge-container/the-eu-cyber-resilience-acts-vulnerability-and-incident-reporting-requirements-are-now-live/) vulnerability reporting requirements, which took effect on 11 September.
6. Fund maintainer time on the projects you depend on.

## If you maintain open source

If your project is widely used, consider [enrolling in OSS Scanner](https://github.com/anthropics/oss-scanner). Budget time for triage, and paid CI minutes for a private repository to develop fixes in.

## Acknowledgments

Thank you to Michał Krassowski for sharing JupyterLab's numbers while still in the middle of the work, and to everyone who worked on the 4.6.7 security patches. Thanks also to Daniel Stenberg for writing about curl's experience in public, and to Patrick Garrity for keeping count.

## References

- **[Project Glasswing](https://www.anthropic.com/glasswing)** (Anthropic, 2026): The original announcement.
- **[Expanding Project Glasswing](https://www.anthropic.com/news/expanding-project-glasswing)** (Anthropic, 2026): The June expansion.
- **[Cyber Verification Program](https://www.anthropic.com/research/cyber-verification-program)** (Anthropic, 2026): The October access tiers that absorbed Glasswing.
- **[OSS Scanner](https://red.anthropic.com/oss-scanner/)** (Anthropic, 2026): How the service works, eligibility, and the disclosure policy for unreviewed reports.
- **[Bringing the cybersecurity capabilities of Claude Mythos 5 to more defenders](https://claude.com/blog/bringing-claude-mythos-5-to-more-defenders)** (Anthropic, 2026): The Defender Advantage Fund.
- **[After 7 months, Glasswing overwhelms maintainers with underwhelming findings](https://www.vulncheck.com/blog/anthropic-glasswing-november-update)** (Patrick Garrity, VulnCheck, 2026): Ledger, CVE and severity analysis.
- **[The hardest fork](https://www.chainguard.dev/unchained/the-hardest-fork)** (Dan Lorenc, Chainguard, 2026): Why coordinated disclosure struggles at AI scale.
- **[Project Glasswing and open source software: the good, the bad, and the ugly](https://www.theregister.com/2026/04/10/project_glasswing/)** (Steven J. Vaughan-Nichols, The Register, 2026): Early reactions from maintainers, including Daniel Stenberg.
- **[Anthropic adds opt-in security scanning for critical open-source projects](https://infoq.com/news/2026/10/anthropic-oss-security-scanner)** (InfoQ, 2026): The pre-launch validation of OSS Scanner findings.
- **[curl on OSS-Scanner](https://daniel.haxx.se/blog/2026/11/18/curl-on-oss-scanner/)** (Daniel Stenberg, 2026): curl's first batch of 45 reports.
- **[JupyterLab 4.6.7 release notes](https://github.com/jupyterlab/jupyterlab/releases/tag/v4.6.7)** and **[security advisories](https://github.com/jupyterlab/jupyterlab/security/advisories)** (Project Jupyter, 2026): The sixteen fixes and a full write-up of each.
- **[Collaborating in a temporary private fork](https://docs.github.com/en/code-security/tutorials/fix-reported-vulnerabilities/collaborate-in-a-fork)** (GitHub Docs): Why CI doesn't run in GitHub's private security workspaces.
- **[Coverage of the Mini Shai-Hulud worm](https://thehackernews.com/2026/05/mini-shai-hulud-worm-compromises.html)** (The Hacker News, 2026): The May attack and its valid provenance attestations.
- **[Hades PyPI Attack: 19 Packages Poisoned to Auto-Run Bun Credential Stealer](https://thehackernews.com/2026/06/hades-pypi-attack-19-packages-poisoned.html)** (The Hacker News, 2026): The June attack on PyPI.
- **[The case for a cooldown: Why Dependabot now waits before issuing version updates](https://github.blog/security/supply-chain-security/the-case-for-a-cooldown-why-dependabot-now-waits-before-issuing-version-updates/)** (GitHub, 2026): Dependabot's default cooldown.
- **[GitHub, PyPI add time-based defenses against supply chain attacks](https://bleepingcomputer.com/news/security/github-pypi-add-time-absed-defenses-against-supply-chain-attacks)** (BleepingComputer, 2026): PyPI's 14-day upload limit.
- **[How we took malware advisories beyond npm](https://github.blog/security/vulnerability-research/how-we-took-malware-advisories-beyond-npm/)** (GitHub, 2026): Dependabot malware alerts for PyPI and other ecosystems.
- **[The EU Cyber Resilience Act's vulnerability and incident reporting requirements are now live](https://www.traverssmith.com/knowledge/knowledge-container/the-eu-cyber-resilience-acts-vulnerability-and-incident-reporting-requirements-are-now-live/)** (Travers Smith, 2026): Reporting dates for manufacturers and open source stewards.
