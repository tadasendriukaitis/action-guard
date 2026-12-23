# action-guard

A Claude Code mod that stops and asks before Claude does something costly in Meta Ads or sends an email from Gmail.

## What it does

- **Meta Ads:** asks before ads are activated, created, changed, boosted, duplicated or deleted. The question shows the budget, status and account. Daily budgets above 50 get an extra warning.
- **Gmail:** asks before an email is sent, answered or forwarded. The question shows who it goes to and the subject.
- **Three answers:** Allow, Allow all for this task, or Cancel. You can also type a comment, and Claude gets it as the reason.
- **Scheduled tasks** run without asking, because nobody is there to answer. You get a notification saying what was done.

If the mod itself fails, the action is stopped.

## Limits

It is a safety net, not a security boundary. It watches the Meta Ads, Gmail and Higgsfield connector tools listed in `action-guard/hooks/register.ts`. The same action done another way, such as through a script or a browser, is not caught.

## Install

In Claude Code:

```
/plugin marketplace add tadasendriukaitis/action-guard
/plugin install action-guard@action-guard
```

Then start a new chat.

## Settings

The budget threshold is `BIG_DAILY_BUDGET` in `action-guard/hooks/register.ts`, in the ad account's own currency.

---

**LT:** Claude Code modas, kuris paklausia prieš paleidžiant ar keičiant Meta reklamas ir prieš siunčiant laišką iš Gmail.

Not affiliated with Anthropic, Meta or Google. MIT license.
