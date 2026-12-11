---
title: "Taming a Fast-Growing Rust Codebase: From Lean to TLA+ and Kani"
slug: taming-artifact-keeper-with-proofs
date: 2026-12-10
topic: ai-engineering
authors:
  - brandon-geraci
meta_description: "You can't review every line an agent writes, but you can review the evidence. How Lean, TLA+ and Kani help me check agent-written Rust in Artifact Keeper."
focus_keyword: formal verification Rust
---

[Artifact Keeper](https://github.com/artifact-keeper/artifact-keeper) is an open source artifact registry I maintain, written in Rust, supporting dozens of package formats. I'll be upfront: almost all of its code was written by AI agents. I designed and architected it, and more than a hundred people have filed issues, reviewed and shaped it, but agents wrote most of the lines. That's just how a lot of software gets built now.

The result is a big codebase. The backend is well over 300,000 lines of Rust, and the tests are over 700,000 lines on top of that. It's past the point where I can hold it all in my head. The tests have become their own problem: building and running them takes a lot of RAM and compile time, so every test I add slows me down a little more.

Unit tests and end-to-end tests still matter, but they only check the cases someone thought of, and building and running every compiled test is expensive. I wanted something in between: more formal than an end-to-end test, cheaper than another compiled test, and able to write down what the code must always do, so a tool can check every case automatically, including ones nobody wrote a test for.

This post covers what I've tried so far to check every case, including Lean 4, TLA+ and Kani.

## Starting with Lean 4

I started with [Lean 4](https://lean-lang.org/) because of where I'd seen it work. People use it with AI to check mathematical proofs, and a project that [modeled parts of CPython in Lean](https://broyojo.com/python-formalization/) turned up hundreds of bug reports.

It wasn't wasted effort. Lean found a real security bug, one where a rule was correct for every single step and wrong for two steps in a row.

The bigger win was what it forced the agents to do. A language model predicts the next token. Left alone, it writes code that looks right. Asking it to state each rule formally turns a vague intention into something written down and reproducible. Another agent can write code against that, and a tool can check it. Once those rules existed as plain sentences, ordinary tests found another 14 bugs. The real value was in writing the rules down.

```mermaid
graph LR
    I["A vague intention<br/>'tokens can't grow'"] --> R["Agent states the rule<br/>formally in Lean"]
    R --> S["The rule is written down<br/>and reproducible"]
    S --> P{"Lean proof"}
    P -- "won't go through" --> B["Look closer:<br/>once, a real security bug"]
    S --> T["Ordinary tests<br/>against the rule"]
    T --> F["14 more bugs"]
    style B fill:#dc2626,color:#fff
    style F fill:#059669,color:#fff
```

But most Lean material is heavy on math and algorithms, and an artifact registry doesn't look like that. Its hard problems are things like "two requests hit the same record at the same time" and "a background job deletes a file while an upload is reusing it." Lean can express those, but it's slow going, and the agents kept spending time on proof mechanics instead of on the system.

Here's the kind of rule that did fit. A token can mint another token, and a token restricted to some repositories must never produce one that reaches more. In plain English, the theorem below says: start from any credential and follow any sequence of mints; if the final token can reach a repository, the original credential could too.

```lean
/-- Through any chain of mints, the last token reaches only what the original
credential reached. -/
theorem mint_chain_never_widens (cred : Scope)
    (chain : List (Option (List Repo) × Scope))
    (hchain : MintChain cred chain) (r : Repo)
    (hgrant : (lastToken cred chain).grants r) : cred.grants r := by
  induction chain generalizing cred with
  | nil => exact hgrant
  | cons step rest ih =>
    obtain ⟨requested, minted⟩ := step
    obtain ⟨hmint, hrest⟩ := hchain
    exact mint_never_widens cred minted requested hmint r (ih minted hrest hgrant)
```

Stating the rule is the easy part. Everything after `:= by` is proof mechanics: induction over the chain, resting on a separate lemma (`mint_never_widens`) that proves a single mint is safe. It's short once it works, but getting there is where the agents' time went, and it says nothing new about the registry. Now imagine the same thing for "a purge and an upload overlap": you'd first have to build a model of time, interleaving and crashes in Lean before you could even state the rule. That's the slow going.

## Switching to TLA+

[TLA+](https://lamport.azurewebsites.net/tla/tla.html) fit much better. You describe the system as steps that can happen in any order, write down what must always be true, and let the model checker (a program that explores every possible ordering) try them all. If something can go wrong, it hands you the exact sequence of steps that gets there.

The difference from Lean is who does the work. In Lean, you (or the agent) write the proof. In TLA+, you write the rules and the checker searches every ordering for you:

```mermaid
graph LR
    subgraph lean ["Lean"]
      L1[State the rule] --> L2[Write the proof<br/>step by step] --> L3[Proof checked]
    end
    subgraph tla ["TLA+"]
      T1[Describe the steps] --> T2[State the rule] --> T3[Checker tries<br/>every ordering] --> T4[Pass, or the exact<br/>steps that break it]
    end
```

AWS has used TLA+ on core services like S3 and DynamoDB for over a decade, and [their paper on it](https://lamport.azurewebsites.net/tla/formal-methods-amazon.pdf) is still one of the best arguments for it. The bugs they describe were in how the pieces interacted: a server crashing at the wrong moment, a retry overlapping with a cleanup, a message arriving late. One DynamoDB bug needed a sequence of 35 steps to show up. No one writes a test for that.

Artifact Keeper is a smaller version of the same kind of system. Several servers share one database and one object store. Background jobs clean up storage while uploads come in, a proxy cache fills from upstream registries, and scans finish whenever they finish. Each step looks fine on its own; the problem shows up when two overlap. You need a tool that thinks about all the orderings, not just the one you had in mind.

Here's one ordering TLA+ found, from the first example below. Each step is fine on its own:

```mermaid
sequenceDiagram
    participant P as Trash purge
    participant DB as Database
    participant U as Upload (same bytes)
    participant S as Object store
    P->>DB: Is anything else using this file? No
    U->>DB: Same bytes already stored, point at that file
    P->>S: Delete the file
    Note over U,S: Later, a download of the uploaded package finds no file
```

I ran it as an audit with Claude Code, one area of the backend at a time: storage cleanup, the proxy cache, job scheduling, quarantine and scanning, replication, and more. So far:

| What | Count |
| --- | --- |
| Models, each a small description of one part of the system | 39 |
| Findings | 98 |
| ↳ low / medium / high severity (the rest informational or notes) | about 60 / 26 / 2 |
| Tracked problems, after grouping findings that are the same bug seen from different angles | 25 |
| ↳ public issues / private security advisories | 13 / 12 |
| Reproduced with scripts before any fix (one of them in SQL alone) | 9 |

The last row matters most to me. A model only tells you something *can* happen. I wanted proof that it *does*.

Two public examples:

- **The trash purge could delete a file someone was still using** ([#6968](https://github.com/artifact-keeper/artifact-keeper/issues/6968)). Artifact Keeper stores identical files once. The purge checked whether anything else still used a file, then deleted it. If an upload of the same bytes landed in between, it pointed at a file that no longer existed. The fix routes the purge through the same lock and deletion journal the storage cleanup already used ([#6986](https://github.com/artifact-keeper/artifact-keeper/pull/6986)).
- **A background job could keep working after it lost its lock** ([#6973](https://github.com/artifact-keeper/artifact-keeper/issues/6973)). Jobs hold a lease, a lock that expires unless it's renewed, while they run. If renewing kept failing, the job kept going anyway, past the point where another server could take over. The fix stops the job when its lease may have run out ([#6984](https://github.com/artifact-keeper/artifact-keeper/pull/6984)).

Some findings are security issues. Those are being fixed privately and will be disclosed with the release that fixes them, so I'm not describing them here yet.

Looking back, I think TLA+ would have found the Lean bugs faster too. So I'm moving the Lean work over. Rules about timing and ordering go to TLA+. Rules that live inside a single function go to Kani.

## Reviewing the evidence, not every line

Reproducibility is the part I care about most. A script that shows a bug on a real server, and a model that CI re-checks on every change, are things anyone can run again. That's worth more than a finding that lives in one person's head or one agent's context window.

The public models live in [`formal/tla/`](https://github.com/artifact-keeper/artifact-keeper/tree/main/formal/tla) and CI checks them on every change. Each has a configuration for the code as it was built, which must fail, and the code as it's fixed, which must pass. The model records both the bug and the fix.

That's what a person can actually review: here is the sequence of steps that breaks the old design, and here is the same check passing on the fixed one. It's how I've kept building quickly while letting other people contribute with confidence.

## Adding Kani for the Rust itself

TLA+ is a double-edged sword. It doesn't care what language you implement in. That's a strength: you can model a design before writing any code, and the model stays valid if you rewrite a component. It's also its biggest gap: it checks a description of the system, not the Rust. If the code drifts from the model, the model keeps passing.

I'll be honest about how I picked it. Before I'd heard of the project below, I asked Claude what could replace Lean on real Rust. It recommended [Kani](https://github.com/model-checking/kani), and I opened an [issue](https://github.com/artifact-keeper/artifact-keeper/issues/6830) to adopt it.

Then someone shared [Verify Rust std](https://github.com/model-checking/verify-rust-std) with me. It's an effort backed by AWS and the Rust Foundation to prove the Rust standard library is memory safe. It's a set of public challenges, and it's tool agnostic: proofs there use Kani, [Flux](https://github.com/flux-rs/flux), [ESBMC](https://github.com/esbmc/esbmc), [KMIR](https://github.com/runtimeverification/mir-semantics) and [VeriFast](https://github.com/verifast/verifast). There was Kani, doing exactly what I wanted on hard code. Seeing a tool used for real did more for my trust than any recommendation. The solved challenges showed me how small real proofs on real Rust can be. Most of the other tools target Rust's `unsafe` code, where memory bugs live, and Artifact Keeper's bugs are wrong rules, not memory errors.

Kani works on the real Rust, not a copy of it. You write a small harness (a test-like function) that says "for every possible input, this must hold," and Kani checks all of them. The trick that makes it practical in a big backend is to pull each security decision into a small pure function that the handler calls, then prove that function. The handler can't drift from the proof, because the proof is about the code the handler runs.

There are seven Kani pull requests open right now, plus one to run them in CI. They cover the quarantine download gate, so an artifact still waiting on its scan is never served ([#6997](https://github.com/artifact-keeper/artifact-keeper/pull/6997)); admin and listing rules for tokens restricted to some repositories ([#7010](https://github.com/artifact-keeper/artifact-keeper/pull/7010)); token scopes, guest access and expiry ([#7014](https://github.com/artifact-keeper/artifact-keeper/pull/7014), [#7016](https://github.com/artifact-keeper/artifact-keeper/pull/7016)); scan results, age gates and address checks ([#6998](https://github.com/artifact-keeper/artifact-keeper/pull/6998)); and arithmetic that's easy to get wrong, like byte ranges, upload part sizes and paging offsets ([#7019](https://github.com/artifact-keeper/artifact-keeper/pull/7019), [#7005](https://github.com/artifact-keeper/artifact-keeper/pull/7005)).

To make sure each harness actually tests something, I deliberately break the code in small ways (mutants) and confirm the harness catches every one. This is the step I'd never skip. A proof that still passes when you break the code isn't proving anything, and an agent will happily write you one of those. Across the open pull requests that's 76 harnesses, and in local runs all 96 mutants are caught; CI will confirm once they merge.

Kani found real bugs on the way, all in arithmetic on extreme inputs:

- **A security score that wrapped around.** The score was computed in 32-bit arithmetic, so an artifact with a huge number of findings could wrap to a *good* score. It's 64-bit now ([#6998](https://github.com/artifact-keeper/artifact-keeper/pull/6998)).
- **Paging that went wrong at the edges.** A very large page number wrapped to the wrong offset, a page of zero or less reached the database as a negative offset, and a page size of zero on the migration listings divided by zero ([#7005](https://github.com/artifact-keeper/artifact-keeper/pull/7005)).
- **Overflows near the top of the range.** An oversized network prefix underflowed in the address checks, and the multipart upload math could overflow near the largest 64-bit value. Neither is reachable through today's callers, but both were one caller away from a bug.

Kani also caught the agent once. Its first fix for the paging offset still overflowed for two large inputs, and Kani refuted it.

## No silver bullet

All of this is part of one plan ([#6821](https://github.com/artifact-keeper/artifact-keeper/issues/6821)): checks that make sure Artifact Keeper's security decisions are correct, and stay correct as the code changes. There's no silver bullet. I started with the tool I'd heard the most about. It went better once I listed the kinds of bugs I actually had and picked a tool for each:

| Kind of bug | How we look for it |
| --- | --- |
| A route that forgets to check access or the download gate | Classify every route and fail CI on one nobody has classified; test every route against every hold state and credential |
| A rule that's wrong inside one function | Kani proofs on the real Rust |
| A rule that's wrong only over time, in a certain order, or while two versions run side by side | TLA+ today, and [Quint](https://quint-lang.org/) specs whose traces replay against the real code; plus a test that runs the previous release against the current database |
| Untrusted input that crashes the server or eats its resources | Fuzzing, and comparing our parsers against the upstream tools |
| Tests that wouldn't notice if a check changed | Mutation testing on the security code |
| Mistakes that keep coming back | Typed values instead of strings, and a CI ratchet that blocks the pattern |

I also wrote down what I decided not to use. turmoil and madsim can't run Postgres, and most of our hard rules depend on how Postgres locks rows. [Verus](https://github.com/verus-lang/verus) would mean a second copy of every rule, which is the drift problem again.

Two rules apply to every check, and they matter more than any single tool:

1. **A check counts only once it has been seen to fail.** Before anyone relies on a new check, it's shown to go red on a deliberately broken version of the code.
2. **Security results stay private until the fix ships.** A failing proof, a fuzz crash or a reproduction script can point straight at a vulnerability. So security findings go to private advisories, never to a public issue or a failing test in public CI, and they're disclosed with the release that fixes them.

## Where I've landed

- **Kani** for rules inside a single function, proved on the real Rust. This is now the main tool.
- **TLA+** for timing and ordering: races, leases, background jobs and cleanup. The audit models stay, and the public ones are checked in CI.
- **Quint** for new timing and ordering specs, because its traces can be replayed against the real code.
- **Lean 4** only where nothing else can express the rule, like a guarantee that must hold for a chain of steps of any length.

TLA+ found where the bugs are, and Kani keeps the fixes honest. With 98 findings in hand, I've paused writing new models. Each fix now pulls the rule it repairs into a small function with a Kani proof, which guards that rule on every change. TLA+ comes back out for new concurrent features, like syncing between registries.

Proofs are the start, not the end. The models told me where to look. What made the work trustworthy was the chain after: reproduce the bug on a running server, write a test that fails on the old code and passes on the fix, and have several independent reviewers try to break the fix. That review caught problems in my own fixes twice, including one fix that opened a new hole. And once a finding is confirmed, search for the same pattern everywhere. Agent-written code repeats itself, and a bug in one place is often a bug in ten.

## Model before you code

If I could go back, I'd do this early, ideally before the code exists. TLA+ and Lean don't care what language you build in. On a new project, modeling the design first is one of the best ways I know to plan what you're actually trying to build: Lean for the math- and algorithm-heavy parts, TLA+ for the parts where many things happen at once, and Kani once the Rust exists.

This is what I'd stress most to anyone building with agents. Agents make it cheap to write a lot of code quickly. They don't make it cheap to find out later that a core assumption was wrong. Many bugs in this audit had been in the code for a while. Writing down the guarantees early, and checking them on every change, is much cheaper than finding them in the wild.

Next up: finishing the move off Lean, merging the open Kani pull requests, writing the first Quint spec for the scan and quarantine lifecycle, and working through the rest of the findings. Once the security fixes ship, I'll write up what those were and how the models found them.

If you're doing agentic development on a Rust codebase that's outgrowing your head, I'd like to hear what you're using to keep it honest. The models are in [`formal/`](https://github.com/artifact-keeper/artifact-keeper/tree/main/formal), and I'd welcome anyone who wants to poke holes in them.
