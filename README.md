# Skill Wiring

**See how agent skills fit together, and what an edit breaks, before an agent finds out.**

[![Skill Wiring in 79 seconds](media/skill-wiring.gif)](media/skill-wiring.mp4)

*Press the picture for the [video with controls](media/skill-wiring.mp4). A script drew it from the app's own screens.*

Skills (`SKILL.md` files, slash commands, agent files) are programs written in plain words. One skill makes a file, the next one reads it, a third runs a script with an option the script has to know. Nothing checks any of that. Rename a file or soften a rule, and no error appears. The agent just does something else.

Skill Wiring reads the files and shows you:

| Your question | Where you look |
| --- | --- |
| How do these skills work together? | **Map** |
| Is every part in order, and which one is broken? | **Health** |
| What does this line make the agent do? | **Read** |
| What does the author mean by "derive the rubric"? | **Words** |
| What can stop the agent, and what is only text? | **Controls** |
| Does my edit, or this pull request, break something? | **QA** |
| Does a real agent still do what we agreed? | **QA, Live runs** |

It works with any framework that uses these files, and compares what Claude Code, GitHub Copilot, Codex, Gemini CLI, OpenCode and Cursor each make of a skill. You don't need a model or a key. One is optional, for opinions and live runs.

## Start in two minutes

You need [Node](https://nodejs.org) 18 or newer. There is nothing to install.

```
git clone https://github.com/sepand/skill-wiring
cd skill-wiring
node cli.cjs open example
```

Open the address it prints. You see GitHub's Spec Kit, 24 skills that work as a team. Then try your own:

```
node cli.cjs open path/to/your/skills
```

Give it the folder that holds all the skills that work together, not a single file.

**Only want one file?** [`workflow/skill-wiring.cjs`](workflow/skill-wiring.cjs) holds everything, the page included. Download it and run `node skill-wiring.cjs open path/to/your/skills`.

**Five things to try in the example**

1. **Map:** press `spec.md` to see every skill that depends on it, with the exact lines.
2. **Read:** press **Every line**, then a line, to see who acts on it and what each agent really gets.
3. **QA, Test a change:** press **Add a script option that does not exist** and see it break.
4. **Health:** look at the part that turned red.
5. **QA, Live runs:** see 18 recorded runs of a real agent, before and after three bad edits.

## What each part is for

### Map

Which skill makes, reads or runs what. Press a name to follow its wires. **Picture** draws the same as a flow, with your code in it.

![The wiring board of Spec Kit, with spec.md chosen](media/map.png)

### Health

One nut for each skill, script, template, hook, tool server and plugin file. Green holds, red is broken, yellow needs a look, dashed means nobody could check it.

![One broken part among 90](media/health.png)

### Read and Words

**Read** opens every line: what it does, the special signs in it (`$ARGUMENTS`, `{SCRIPT}`, `allowed-tools`), which agents know them, and what happens without the line. **Words** does the same for phrases that only work because the agent understands them.

![What "Derive the rubric" means in the arena skill](media/words.png)

### Controls

Permissions, hooks, tool servers, scripts and firm words, each with who enforces it and whether the agent can skip it.

### QA

- **Test cases:** write down what has to stay true. You get a pass or a fail, and a report for your CI.
- **Test a change:** edit a skill and see what breaks as you type, or load the diff of a pull request.
- **Break it on purpose:** it makes small mistakes in a copy and shows which ones your tests miss.
- **Live runs:** a real agent does the test with practice tools, and every step is on record.

![A change that breaks a script call](media/break.png)

## In the terminal and in pull requests

| Command | What you get |
| --- | --- |
| `node cli.cjs health <folder>` | Every part, and what is broken |
| `node cli.cjs check <folder>` | Every pointer that no longer holds |
| `node cli.cjs pr main <folder>` | What your changes break, compared with a branch |
| `node cli.cjs pr <link of a pull request>` | What it adds, removes, changes and breaks |
| `node cli.cjs test <folder>` | Pass or fail on your test cases |
| `node cli.cjs words <folder> <skill>` | What the phrases in a skill mean |
| `node cli.cjs --help` | The rest |

It ends with an error only when something is proven broken, so it can guard a merge. In [`workflow/`](workflow/README.md) you find a GitHub Actions file, a pre-commit hook and a skill that lets your agent run the checks.

## Live runs with your own agent

```
node cli.cjs model use claude        # or copilot, gemini-cli, opencode
node cli.cjs open path/to/your/skills
```

Then open **QA**, **Live runs**. It shows a guess of the tokens it will use before you start. The runs count against the limits of your agent.

![The steps an agent took, and one of them opened](media/live.png)

Agents don't answer the same way twice, so a result says how often it held and how sure that makes it. A careful agent can also rescue a bad skill by not following a line. When that line came with your edit, the page warns you, even if the test held.

You can also use a model on your computer, your company's endpoint or a provider's key. See [the table of models](workflow/README.md#your-model-any-model).

## Skills you did not write

A skill from the internet is a stranger's text, and it may be written to harm you. Skill Wiring treats it as data.

| What a skill could try | What happens |
| --- | --- |
| Run a script or a command | Checking a skill never runs anything from it. In a live run, commands are written down and not started |
| Read or change your files | The checks read only the folder you name and change nothing. In a live run the agent works on a copy in memory |
| Send data out | The checks use no network, except when you give it a pull request. In a live run, web pages can't be opened |
| Put code in the page | File text is shown as plain text. The page on your computer loads nothing from outside |
| Trick the model into a good review | The model gets no real tools, its quotes are checked, and its opinion never changes a result |

**What is left.** When you use a model, the text of the skill goes to the service behind it. Values that look like keys are taken out first, but only in known shapes. In a live run your own agent program runs with its tools turned off, and you trust that program to keep them off. More in [workflow/README.md](workflow/README.md).

## What it can't tell you

- **If a skill is good.** It proves that names, files, options and sections fit. Whether the words lead an agent to the right result is a matter for test cases and live runs, and those are not proof.
- **Every change in meaning.** Of 66 hand-written edits that should raise a flag, it raised 63. The three it missed only changed the sense of a sentence. Live runs were built for those.
- **If a command works.** In live runs, commands, helpers and web pages give made-up answers.

**Not tested yet**

| What | State |
| --- | --- |
| The page in a real browser | Its code and screens were tested without one. Please report what looks wrong |
| Windows and macOS | Built for them, run only on Linux |
| Live runs in a signed-in agent program | Claude Code, Copilot, Gemini CLI and OpenCode ran against a stand-in model. The 18 recorded runs are real, done by Claude agents through the same practice tools |
| The GitHub Actions file | Its steps were run by hand, not on GitHub |
| Hook rules | From the Claude Code docs. Hooks of other agents are listed without their rules |

How agents treat skills changes often. Those facts were checked on December 30, 2026.

## For contributors

[docs/how-it-works.md](docs/how-it-works.md) says what each file does and how to run the tests. After a change, run `node tools/bundle.mjs` to rebuild the one-file checker.

## Credits and license

The examples are other people's work, under the MIT license: [Spec Kit](https://github.com/github/spec-kit) by GitHub, and [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan. The YAML reader is [js-yaml](https://github.com/nodeca/js-yaml). Their license texts are in [THIRD-PARTY.md](THIRD-PARTY.md). Skill Wiring is not made or endorsed by any of them, or by the makers of the agents it compares.

Skill Wiring itself is under the [MIT license](LICENSE) too. You can use, change and share it, also at work. Keep the license notice with your copy.
