---
title: "Taming a Fast-Growing Rust Codebase: From Lean to TLA+ and Kani"
slug: taming-artifact-keeper-with-proofs
date: 2026-12-10
topic: ai-engineering
authors:
  - brandon-geraci
meta_description: "How I went from Lean 4 to TLA+ and Kani to check that agent-written Rust in Artifact Keeper does what it should, and what each tool actually caught."
focus_keyword: formal verification Rust
---

[Artifact Keeper](https://github.com/artifact-keeper/artifact-keeper) is an open source artifact registry I maintain. It's written in Rust and supports dozens of package formats. I'll be upfront: almost all of its code was written by AI agents. I designed and architected it, and more than a hundred contributors have reviewed and shaped it across those formats, but agents wrote most of the lines. That's just how a lot of software gets built now.

The result is a big codebase. The backend is well over 300,000 lines of Rust, and the tests I wrote to check it are over 700,000 lines on top of that. It's past the point where I can hold it all in my head, and the tests have become their own problem: building and running them takes a lot of RAM and a lot of compile time, so every test I add slows me down a little more.

Unit tests and end-to-end tests still matter, but they only check the cases someone thought of, and in Rust every one of them has to be compiled. I wanted something in between: more formal than an end-to-end test, cheaper than compiling yet another test, and able to state what the code is supposed to guarantee so a tool can check it, including in cases nobody wrote a test for. In other words, a more layered approach to testing. This post is about the path I've taken toward that so far, what worked, what didn't, and what I'd tell anyone doing agentic development on a Rust project that's getting big.

## Starting with Lean 4

I started with [Lean 4](https://lean-lang.org/) because of where I'd seen it work. People use it with AI to check mathematical proofs, and there was a project that [modeled parts of CPython in Lean](https://broyojo.com/python-formalization/) and turned up hundreds of bug reports. That seemed worth trying on my own code.

It wasn't wasted effort. Lean found a real security bug, one where a rule was correct for every single step and wrong for two steps in a row.

The bigger win was what it forced the agents to do. A language model predicts the next token; left alone, it writes code that looks right. Asking it to state each rule formally, in a form a tool can check, turns a vague intention into something written down and reproducible. Another agent can then write code against that, and a tool can check it. Once those rules existed as plain sentences, ordinary tests found another 14 bugs. In practice, the Lean models worked like a very structured kind of unit test, and the real value was in writing the rules down.

But most of the Lean material out there is heavy on math and algorithms. An artifact registry doesn't look like that. Its hard problems are things like "two requests hit the same record at the same time" and "a background job deletes a file while an upload is reusing it." Lean can express those, but it's slow going, and the agents kept spending time on proof mechanics instead of on the system.

## Switching to TLA+

[TLA+](https://lamport.azurewebsites.net/tla/tla.html) turned out to fit much better. Instead of proving a theorem, you describe the system as a set of steps that can happen in any order, write down what must always be true, and let the model checker (TLC) try every interleaving. If something can go wrong, it hands you the exact sequence of steps that gets there.

That's exactly the kind of bug that hides from unit tests in a backend like this. Each step looks fine on its own; the problem only shows up when two of them overlap.

That's not surprising. AWS has used TLA+ on core services like S3 and DynamoDB for over a decade, and [their paper on it](https://lamport.azurewebsites.net/tla/formal-methods-amazon.pdf) is still one of the best arguments for it. The bugs they describe weren't in any one piece of code. They were in how the pieces interacted: a server crashing at the wrong moment, a retry overlapping with a cleanup, a message arriving late. One DynamoDB bug needed a sequence of 35 steps to show up. No one writes a test for that, and it can slip past code review and ordinary testing.

Artifact Keeper is a smaller version of the same kind of system. Several servers share one database and one object store. Background jobs clean up storage while uploads are coming in, a proxy cache fills from upstream registries, and scans finish whenever they finish. Once a system has several things happening at once and sharing state, you need a tool that thinks about all the orderings, not just the one you had in mind when you wrote the code. That's what TLA+ is for.

Looking back, I think TLA+ would have found the Lean bugs faster too. So I'm moving the Lean work over, keeping what it taught me. The rules about timing and ordering go to TLA+. The rules that live inside a single function go to Kani, which I'll get to below.

I ran it as an audit with Claude Code, one area of the backend at a time: storage cleanup, the proxy cache, background job scheduling, quarantine and scanning, replication, and more. The numbers so far:

- **35 models**, each a small description of one part of the system.
- **97 findings.** That number needs context. Most are low severity: about 60 low, 25 medium and a handful high. Many are the same underlying problem seen from different angles, so they group into **25 tracked problems**: 13 public issues and 12 private security advisories.
- **12 of them reproduced against a running server** with scripts, before anyone touched a fix. A model only tells you something *can* happen; I wanted proof that it *does*.

Reproducibility is the part I care about most. A script that shows a bug on a real server, and a model that CI re-checks on every change, are things anyone can run again. That's worth more than a finding that lives in one person's head or one agent's context window.

Two public examples:

- **The trash purge could delete a file someone was still using** ([#6968](https://github.com/artifact-keeper/artifact-keeper/issues/6968)). Artifact Keeper stores identical files once. When an admin emptied the trash, the purge checked whether anything else still used a file, then deleted it. If an upload of the same bytes landed between the check and the delete, the new upload pointed at a file that no longer existed. The model found the interleaving in seconds. The fix makes the purge take the same lock the storage cleanup already took ([#6986](https://github.com/artifact-keeper/artifact-keeper/pull/6986)).
- **A background job could keep working after it lost its lock** ([#6973](https://github.com/artifact-keeper/artifact-keeper/issues/6973)). Jobs hold a lease that they renew while they run. If renewing kept failing, the job kept going anyway, past the point where another server could take over the same work. The fix stops the job when its lease may have run out ([#6984](https://github.com/artifact-keeper/artifact-keeper/pull/6984)).

Some of the findings are security issues. Those are being fixed privately and will be disclosed with the release that fixes them, so I'm not describing them here yet.

The models now live in [`formal/tla/`](https://github.com/artifact-keeper/artifact-keeper/tree/main/formal/tla) and CI checks them on every change. Each model has configurations for the code as it was built, which must fail, and the code as it's fixed, which must pass. That way the model records both the bug and the fix.

This matters more than it sounds. On a codebase this size, nobody can review every line, mine or an agent's. What a person can review is the output: here is the sequence of steps that breaks the old design, and here is the same check passing on the fixed one. That's how I've been able to keep building Artifact Keeper quickly and still let other people contribute with confidence: we review the evidence, not just the diff.

## Adding Kani for the Rust itself

TLA+ is a double-edged sword. It doesn't care what language you implement in; it checks the system. That's a strength: you can model a design before writing any code, and the model stays valid if you rewrite a component. But it's also its biggest gap: it checks a description of the system, not the Rust. If the code drifts from the model, the model keeps passing. CI catches some of that, but not all of it.

So I went looking at what Rust projects use to verify the actual code, and found [Verify Rust std](https://github.com/model-checking/verify-rust-std). It's an effort, backed by AWS and the Rust Foundation, to prove the Rust standard library is memory safe. It's organized as a set of public challenges, many with cash rewards, like "prove every method on `NonZero` is safe" or "prove `Vec` never touches memory it doesn't own." It's also tool agnostic: proofs there are written with [Kani](https://github.com/model-checking/kani), [Flux](https://github.com/flux-rs/flux), [ESBMC](https://github.com/esbmc/esbmc), [KMIR](https://github.com/runtimeverification/mir-semantics) and [VeriFast](https://github.com/verifast/verifast). Reading through the solved challenges was the most useful thing I did here. It showed me what real proofs on real Rust look like, and how small each one is.

I'll be honest about how I picked a tool. Before I'd heard of this project, I asked Claude what could replace Lean on real Rust, it recommended Kani, and I opened an [issue](https://github.com/artifact-keeper/artifact-keeper/issues/6830) to adopt it. Then someone shared Verify Rust std with me, and there was Kani, doing exactly that on the standard library. Seeing a tool used for real on hard code did more for my trust in it than any recommendation.

Looking closer at the others confirmed the choice. Most of them are built for proving memory safety in `unsafe` code, which is what the standard library is full of. Artifact Keeper is almost entirely safe Rust, and its bugs are wrong rules, not bad pointers. [VeriFast](https://github.com/verifast/verifast) needs hand-written proofs about memory. KMIR runs Rust symbolically and is great at catching undefined behavior, but it supports a subset of Rust and its public proofs so far are small integer functions, nowhere near an async web backend. ESBMC works much like Kani with less mature Rust support. Flux, which adds facts to types like "this list is never empty," is the one I'd still like to try on a small module someday.

Kani works on the real Rust, not a copy of it. You write a small harness that says "for every possible input, this must hold," and Kani checks all of them, not just a sample. The trick that makes it practical in a big backend is to pull each security decision out into a small pure function that the handler calls, then prove that function. The handler can't drift from the proof, because the proof is about the code the handler runs.

There are seven Kani pull requests open right now, plus one to run them in CI, covering:

- **The quarantine download gate:** an artifact still waiting on its security scan is never served ([#6997](https://github.com/artifact-keeper/artifact-keeper/pull/6997)).
- **Admin and listing rules:** a token restricted to some repositories never acts as an administrator, and only lists what it's allowed to see ([#7010](https://github.com/artifact-keeper/artifact-keeper/pull/7010)).
- **Token scopes, guest access and token expiry** ([#7014](https://github.com/artifact-keeper/artifact-keeper/pull/7014), [#7016](https://github.com/artifact-keeper/artifact-keeper/pull/7016)).
- **Scan results, age gates and address checks** ([#6998](https://github.com/artifact-keeper/artifact-keeper/pull/6998)).
- **Arithmetic that's easy to get wrong:** byte ranges, upload part sizes and paging offsets ([#7019](https://github.com/artifact-keeper/artifact-keeper/pull/7019), [#7005](https://github.com/artifact-keeper/artifact-keeper/pull/7005)).

To make sure each harness actually tests something, I deliberately break the code in small ways (mutants) and confirm the harness catches every one. This is the step I'd never skip. A proof that still passes when you break the code isn't proving anything, and an agent will happily write you one of those.

## The bigger plan

All of this is part of one plan ([#6821](https://github.com/artifact-keeper/artifact-keeper/issues/6821)): a program of checks that make sure Artifact Keeper's security decisions are correct, and stay correct as the code changes. The main idea is that there's no silver bullet. Each kind of bug gets matched to the tool that's best at finding it, instead of picking one tool and forcing everything through it. I think of it as a lookup table:

| Kind of bug | How we look for it |
| --- | --- |
| A route that forgets to check access or the download gate | Classify every route and fail CI on one nobody has classified; test every route against every hold state and credential |
| A rule that's wrong inside one function | Kani proofs on the real Rust |
| A rule that's wrong only over time, in a certain order, or while two versions run side by side | TLA+ today, and [Quint](https://quint-lang.org/) specs whose traces replay against the real code; plus a test that runs the previous release against the current database |
| Untrusted input that crashes the server or eats its resources | Fuzzing, and comparing our parsers against the upstream tools |
| Tests that wouldn't notice if a check changed | Mutation testing on the security code |
| Mistakes that keep coming back | Typed values instead of strings, and a CI ratchet that blocks the pattern |

Further out, I want to fuzz the whole HTTP API from its OpenAPI spec with [Schemathesis](https://schemathesis.readthedocs.io/), and I'm curious whether [Antithesis](https://antithesis.com/) is worth it for testing the whole system under faults.

I also wrote down what I decided not to use, and why:

- **turmoil and madsim** simulate the network, but they can't run Postgres, and most of our hard rules depend on how Postgres locks rows.
- **[Verus](https://github.com/verus-lang/verus)** would mean keeping a second copy of every rule, which is the drift problem again.
- **KMIR, ESBMC and VeriFast** are aimed at `unsafe` code, which we barely have.

Writing the "no" list down saved me from re-evaluating the same tools every few weeks.

Two rules apply to every check, and they matter more than any single tool:

1. **A check counts only once it has been seen to fail.** Before anyone relies on a new check, it's shown to go red on a deliberately broken version of the code.
2. **Security results stay private until the fix ships.** A failing proof, a fuzz crash or a reproduction script can point straight at a vulnerability. So security findings go to private advisories, never to a public issue or a failing test in public CI, and they're disclosed with the release that fixes them.

## Where I've landed

For proofs and model checking, the lineup is:

- **Kani** for rules inside a single function, proved on the real Rust. This is now the main tool.
- **TLA+** for timing and ordering: races, leases, background jobs and cleanup. The 35 audit models stay, checked in CI.
- **Quint** for new timing and ordering specs, because its traces can be replayed against the real code.
- **Lean 4** only where nothing else can express the rule, like a guarantee that must hold for a chain of steps of any length. Everything else is moving off it.

The way I think about TLA+ and Kani now: TLA+ found where the bugs are, and Kani keeps the fixes honest. TLA+ found the most serious problems in this audit, but it checks a description of the system, not the code. So with 97 findings in hand, I've paused writing new models. Each fix now pulls the rule it repairs into a small function with a Kani proof, which then guards that rule on every change. TLA+ comes back out for new concurrent features, like syncing between registries.

Around those sit the checks that will probably find more bugs than any proof: property tests, comparisons against upstream tools, fuzzing, mutation testing, and the route and credential matrices.

## What I've learned so far

**Proofs are the start, not the end.** The models were great at telling me where to look. What actually made the work trustworthy was the chain after that: reproduce the bug on a running server, write a test that fails on the old code and passes on the fix, and have several independent reviewers try to break the fix. That review step caught problems in my own fixes twice, including one fix that opened a new hole.

**Look for the same mistake everywhere.** Once a finding is confirmed, search the whole codebase for the same pattern. Agent-written code repeats itself, and a bug in one place is often a bug in ten.

**Pick the tool for the shape of the problem, not the other way around.** I started with the tool I'd heard the most about and tried to fit my problems into it. It went better once I listed the kinds of bugs I actually had and picked a tool for each.

**Do it early, ideally before the code exists.** TLA+ and Lean don't care what language you build in. On a new project, modeling the design first is one of the best ways I know to plan what you're actually trying to build: Lean for the math- and algorithm-heavy parts, TLA+ for the parts where many things happen at once, and code-level tools like Kani once the Rust exists. This is the part I'd stress most to anyone building with agents. Agents make it cheap to write a lot of code quickly. They don't make it cheap to find out later that a core assumption was wrong. Many of the bugs in this audit had been in the code for a while, and some would have shown up in production eventually. Writing down the guarantees early, and checking them on every change, is much cheaper than finding them in the wild.

## What's next

Next up: finishing the move from Lean to TLA+ and Kani, getting the open Kani pull requests merged, writing the first Quint spec for the scan and quarantine lifecycle, and working through the rest of the audit findings. Once the security fixes ship, I'll write up what those were and how the models found them.

If you're doing agentic development on a Rust codebase that's outgrowing your head, I'd like to hear what you're using to keep it honest. The models are in [`formal/`](https://github.com/artifact-keeper/artifact-keeper/tree/main/formal), and I'd welcome anyone who wants to poke holes in them.
