# Skill Wiring in your workflow

| File | Where it goes | What it does |
| --- | --- | --- |
| `skill-wiring.cjs` | `tools/` | The whole checker in one file. Run `node tools/skill-wiring.cjs --help` |
| `skill-check.yml` | `.github/workflows/` | Checks each pull request and fails on a proven break |
| `pre-commit` | `.git/hooks/` | The same before each commit |
| `skill-wiring/` | `.agents/skills/`, or `.claude/skills/` for Claude Code | A skill that lets your agent run the checks, repair breaks and write readings |

It needs Node 18 or newer. It installs nothing and never runs or changes the skills it reads. It uses the network only when you give it a pull request, and then through your own git and its sign-in, or when you ask the model you set.

For each change it first lists what was added, removed, changed or renamed: skills, steps, firm rules, script options, hooks, permissions, tool servers and plugin files. A line that gives the agent more room, or that runs new code by itself, says so.

## Health, test cases and words

| You want to know | Command | Result |
| --- | --- | --- |
| Does every part work? | `health .` | One sign per part. Ends with 1 when something is broken. Lists the programs, models, keys and skills it needs from outside, and looks for the programs on this computer |
| Do my skills still do what we agreed? | `test .` | Runs `skill-wiring.tests.json`. Ends with 1 when a test on the files fails. `--junit <file>` for your CI, `--md` for a report |
| Are my tests any good? | `test . --break <skill>` | Makes small mistakes in a copy, and shows which ones nobody notices |
| Does a real agent do what the skill says? | `live .` | A record of every step, and how often each point held. See below |
| What does this phrase tell the agent? | `words . <skill>` | The meaning, what the agent does, what you lose without it |

Kinds of test in `skill-wiring.tests.json`:

| `kind` | It passes when | Fields |
| --- | --- | --- |
| `health` | nothing in the set is broken | `attention: true` to fail on that too |
| `keep` | the words are still in the skill | `skill`, `text` |
| `order` | the texts or headings stand in this order | `skill`, `texts` |
| `made` | a step makes the thing before another line uses it | `skill`, `word` |
| `uses` | the skill still points to that skill or file | `skill`, `to` |
| `limit` | the skill has no more lines than this | `skill`, `lines` |
| `ask` | a person or a model says the agent would do it | `skill`, `say`, `must`, `never`, and for live runs `world`, `replies`, `answers` |
| `starts` | a person or a model says this message starts this skill | `skill`, `say` |

The last two are not proof. They are shown apart and never change the result. In a pull request the list of tests comes from the main branch.

## Live runs

A real agent gets the skill and the message of a test, and ten practice tools: read, write, edit, list and search files, run a command, load a skill, start a helper, ask the user, open a page. The tools work on a copy in memory. Every step is written down, and the points of the test are held against that record.

```
node skill-wiring.cjs model use claude        # or copilot, gemini-cli, opencode. Once
node skill-wiring.cjs live . --skill polish --say "/polish the intro" --must "reads style.md before it writes" --never "deletes" --runs 1
node skill-wiring.cjs open .                  # the same with buttons: QA, then Live runs
```

It first shows how many questions and tokens it expects, and asks. That is a guess. Real runs of the Spec Kit tests took 11 to 23 steps and about one minute each.

| Point of a test | Who settles it |
| --- | --- |
| `reads X`, `writes X`, `runs X`, `loads X`, `asks the user`, `deletes X`, `says "X"`, also as `reads X before it writes Y` or `never writes X` | The record. No opinion in it |
| Any other sentence | A model that reads the record, not the skill. It has to quote the record, or its answer does not count |

Agents do not answer the same way twice. So each result says how often it held, and what that says about the true rate. Three out of three still fits a skill that fails now and then.

A good agent can also hold up a skill that has gone wrong, by not following the bad line. So it is asked to name the lines it did not follow. If such a line came with your change, the page says so, even when the test held.

`world` in a test holds the files that the copy starts with, as `{ "path": "text" }`. `replies` are the answers of the user, in order. `answers` are what a command prints, as `{ "command": "npm test", "output": "3 passed" }`.

| A skill you do not trust | What happens |
| --- | --- |
| Tells the agent to run a command | It is written down. Nothing is started |
| Tells it to read your files | The tools only see the copy. A path outside it is refused |
| Names a file as `@path`, which agent programs replace with the file | An unseen mark breaks the path before the text goes out |
| Sends data to a web address | There is no network behind the tools |
| Keeps the agent busy | A run stops at 60 steps or 5 minutes |
| Writes orders into the record to fool the reader | The record is marked as data and every quote is checked. The reader can still be wrong |

What is left: the text goes to the service behind your agent, and the runs use your limits there. The program of the agent runs on your computer with its own tools off, so you trust that program to keep them off. `node tests/agents.cjs <folder>` in the source checks this again after an update. And a live run does not show that a command works, because commands give made-up answers.

## Your model, any model

Every check works without a model. A model only adds an opinion on whether the purpose of a skill survived a change.

| What you have | Command | Where the text goes |
| --- | --- | --- |
| An agent you already use | `model use copilot`, `claude`, `gemini-cli` or `opencode` | Where that agent already sends text |
| A model on your computer | `model use ollama --name qwen3`, or `lmstudio` | Nowhere |
| Your company's cloud | `model use azure --url ... --name ...`, `bedrock`, or `custom` for a gateway | Your own account |
| A key from a provider | `model use openai --name ...`, `gemini` or `anthropic` | That provider |
| Only a chat window | Copy the question from the page, paste the answer back | Wherever you paste it |

Then `model test`, and `open .` for the page with your folder and your model, or `pr main --ask` in the terminal.

| Risk | What is done about it | What is left |
| --- | --- | --- |
| The key leaks | It stays in an environment variable, or comes from a vault command (`--key-command`). It is never saved, printed or given to the page. Redirects are refused, so it goes to one address only | Other programs you run can read your environment |
| Text goes to the wrong place | https only, or this computer. The destination is shown before you ask. Settings come from your home folder or the environment, never from the repo being checked | Text does leave if you pick a service. Pick one your company allows |
| Secrets in the files | Values that look like keys, tokens and passwords are taken out before sending | It catches known shapes. It is not a full secret scanner |
| A skill tells the model what to say | File text is marked as data. The model gets no tools and no files. Its answer is shown as plain text, and its quotes are checked against the files | It can still give you a wrong opinion |
| A wrong opinion passes a bad change | The opinion never touches the findings or the exit code | You may still believe it, so read the breaks first |
| Another site or program uses the page on your computer | It listens on 127.0.0.1 only, behind a random path, checks host and origin, and allows 200 questions a run | A program that runs as you can do what you can |

Agents are started in an empty folder with every tool turned off, except the practice tools in a live run. On Dec 31, 2026 this was seen with Claude Code 2.1.358, Copilot CLI 1.0.129, Gemini CLI 0.74.1 and OpenCode 1.19.6: none was offered a tool, and none ran a command that a stand-in model asked for. Codex kept a code runner on, so it is left out. Look again after a big update of an agent.

Behind a company proxy, set `NODE_USE_ENV_PROXY=1` (newer Node versions) and `NODE_EXTRA_CA_CERTS` for your own certificates.

Security notes for the pull request check: the action can only read the code, does not keep the token, and takes the checker from the main branch. A pull request can still edit the workflow file itself, so have changes under `.github/` and `tools/` reviewed, for example with CODEOWNERS.

js-yaml 4.1.0 (MIT) is inside `skill-wiring.cjs`.
