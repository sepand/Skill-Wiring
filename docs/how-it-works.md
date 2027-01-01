# How Skill Wiring is built

What each file does, how sure a finding is, and how it was tested. To use the app, start with the [README](../README.md).

| Folder | What is in it |
| --- | --- |
| `app/` | The page. `engine.js` does all the reading and checking, `app.js` draws it, `data/` holds the Spec Kit example and its plain readings |
| `cli.cjs` | The same checks in a terminal or a pull request. `node cli.cjs --help` |
| `model.cjs`, `serve.cjs`, `page.cjs` | The way to a model, the page on your own computer, and the files of that page |
| `workflow/` | Ready to use elsewhere: the checker in one file, a GitHub Actions file, a pre-commit hook and a skill for any agent. See its README |
| `tests/` | How it was tested (below) |
| `tools/bundle.mjs` | Packs `workflow/` and the files the page offers. Run it after any change to `app/*.js`, `cli.cjs` or `workflow/` |
| `tools/make-data.mjs` | Rebuilds the example from a newer Spec Kit checkout |

## How sure is a finding

| Level | Meaning |
| --- | --- |
| Breaks | A file, option, value, name, step or section that is pointed to is not there. Checked against the files |
| Check | Worked out from the wording: a rule got weaker, a limit disagrees, nobody makes a file any more. Read it and decide |
| A model's opinion | Only when you ask for it. A reading of both versions, not a test run |

## Health, words and QA

| File | What it holds |
| --- | --- |
| `app/health.js` | Every part of a set (skills, agents, reference files, templates, scripts, hooks, tool servers, plugin files, rules), each with its state: holds, broken, needs attention, not checked. Also what the set needs from outside |
| `app/phrases-data.js` | 144 working phrases in 8 groups: meaning, what the agent is told to do, what is lost without it. About 370 verbs. Readings written for the arena skill |
| `app/phrases.js` | Finds the phrases in any skill, what the author says about them, where the word comes back, and what the line is tied to |
| `app/qa.js` | Test cases, the first set written from a skill, mistakes made on purpose, the questions for a model as judge, and the reports |
| `tools/pstack.mjs` | Rebuilds `app/data/pstack.json`, the second example, from a checkout of cursor/plugins |
| `tests/health.cjs` | Breaks each part of a made-up plugin and checks that the board points at that part |

"Holds" means that every check made on that part passed. It does not mean that an agent will do what the text asks. Each part lists what was not checked.

The pstack example is by Lauren Tan, from cursor/plugins at commit 6806285, MIT. Its license is in the example.

## Live runs

| File | What it holds |
| --- | --- |
| `app/live.js` | The practice tools on a copy in memory, the job an agent gets, the estimate, how the record is read, the numbers, and the turns for a model without tools of its own |
| `live.cjs` | Starts an agent with only the practice tools, and is the small MCP server that gives them |
| `app/data/live-tests.json` | Three tests for the Spec Kit example, with a small made-up project |
| `app/data/live-sample.json` | 18 real runs of those tests, before and after three edits |
| `tests/live.cjs` | The walls, the record, the numbers, the server, the command and the page, with a stand-in |
| `tests/agents.cjs <folder with the programs>` | The real programs of Claude Code, Copilot, Gemini CLI and OpenCode, against a stand-in model that tries to break out |

The 18 recorded runs were done by Claude agents that got the practice tools through a small command, not by one of the four programs with a real account. Another Claude agent read 12 of the records for the points that the record alone cannot settle.

## Tests

| Command | What it does |
| --- | --- |
| `node tests/run-cases.cjs` | 74 hand-written changes used while building |
| `node tests/run-cases.cjs holdout` | 28 more, written after and run once before any fix |
| `node tests/mutants.cjs` | Breaks every pointer in turn |
| `node tests/proof.cjs` | Runs the real Spec Kit scripts and compares |
| `node tests/history.cjs <spec-kit checkout>` | Replays real Spec Kit commits |
| `node tests/flow.cjs` | The picture on the Map: right lines, nothing on top of each other |
| `node tests/change.cjs` | Layers of control, what a change adds and removes, diffs against git itself, a pull request in a test repo |
| `node tests/model.cjs` | The way to a model, with a stand-in: keys, redirects, secrets, steering, the local page |
| `node tests/general.cjs` | Other frameworks, other agents, the workflow files |
| `node tests/live.cjs` | Live runs (above) |
| `node tests/installed.cjs` | The same skills in their installed `.claude/skills` shape |

Needs Node 18 or newer. Nothing to install: the one library, js-yaml 4.1.0 (MIT), is in `app/vendor`.
The example files come from github/spec-kit, commit 571736d, MIT, Copyright GitHub, Inc.

Skill text is untrusted. The page puts it on screen as plain text only, never follows it, and marks it as data when it asks a model.

## Line by line reading

In Read, each part can be read as an overview or line by line. A line opens to show who acts on it (software, agent, program, result), the special words in it, what each agent gets in its place, and what happens if you take it out. The last one runs the real check on the file without that line.

| File | What it holds |
|---|---|
| `app/lines.js` | Splits a skill into lines that say one thing, works out what kind of line it is, and does the swaps of Spec Kit and of each agent |
| `app/words.js` | The words and signs with a special meaning, who acts on each, how it works and what goes wrong with it |
| `tools/readings/*.txt` | The written readings, one line each: `line number | reading || what happens without it` |
| `tools/make-lines.mjs` | Turns those into `app/data/lines.json`, keyed by the text of the line, so an edited line loses its reading |
| `tests/lines.cjs` | Checks that every line has a reading and that the swaps come out right |

The readings were written by Claude from the files at commit 571736d and from the code that installs them. The swaps follow `process_template()` in Spec Kit and the Claude Code skills docs. Spec Kit's own installer was not run to compare.

## Any framework, any agent

| File | What it holds |
| --- | --- |
| `app/agents.js` | What Claude Code, GitHub Copilot, Codex, Gemini CLI, OpenCode, Cursor (its docs now lead to Grok Build) and the open standard each do with a skill: yes, no (seen in docs or code), or not in its docs. With source links and the date checked |
| `app/frame.js` | Finds blanks such as `{project-root}`, works out who fills them, and reads the two optional files below |
| `skill-wiring.json` (yours) | `fills` says what a blank stands for. `ignore` lists findings you accept. In a pull request the version before the change counts |
| `skill-wiring.readings.json` (yours) | Plain readings, a list of `text`, `means`, `without`. Any person or model can write them. Found by the text of the line |

To add an agent, add one row to `AGENTS` and one value to each entry of `FEATURES` in `app/agents.js`.

Agent facts change. Codex, Gemini CLI and OpenCode were checked in their source code. The others only in their docs. No agent was run to compare.

Tried on 8 public collections (about 960 skills and agents) without a crash. What is still reported there was read one by one only for the proven breaks.

## The picture on the Map

`app/flow.js` turns the connections into a picture that reads from top to bottom: skills, the files they make, and your code. Green lines mean a skill holds one thing against another, such as converge checking your code against the spec, plan, tasks and constitution. `judge()` in `app/engine.js` finds this in the wording ("assess X against Y", "consistency across X, Y and Z"), so it can miss a check that is worded in another way. The older grid is still there as the wiring board.

## Layers of control, and pull requests

| File | What it holds |
| --- | --- |
| `app/control.js` | Finds hooks, permissions, tool servers, tool lists of skills, background programs and plugin files, and what is wrong with them. It reads them as data and runs nothing |
| `app/change.js` | Compares two versions item by item (added, removed, changed, renamed, moved, reworded), says if a control got looser or tighter, and puts a diff on top of a set of files |
| `app/data/layers.json` | A small made-up project with every layer, and a pull request for it |

Hook moments and which of them can stop an action come from the Claude Code docs, read on Dec 30, 2026. Hooks of other agents are listed, but their rules were not checked.

The page does not reach GitHub by itself. So a pull request comes in as its diff, or as a file that `pr <link> --page change.json` saves. The command gets the pull request with git into a folder of its own and removes it afterwards.

Skills in folders called tests, evals or fixtures, and samples inside another skill's assets or examples, are not counted as skills, because repos break them on purpose.

## Any model

`app/prompts.js` holds the questions and what is kept of an answer, the same for every model. `model.cjs` sends them: one request format (chat completions, with only `model` and `messages`), or an agent with its tools off. `serve.cjs` opens the page on 127.0.0.1 and is the only one that talks to the model, so the page never holds a key. The risks and what is left of each are in [workflow/README.md](../workflow/README.md).

Service addresses come from the providers' docs, read on Dec 31, 2026. GitHub Models is not in the list because GitHub closed it on July 30, 2026. No real model has been asked through this yet: the tests use a stand-in server. Windows was not run.
