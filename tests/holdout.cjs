// A second set, written after the checks were finished and run once. The engine was not tuned on it.
const T = 'templates/commands/', X = 'extensions/';
const r = (path, find, put) => f => { if (!f[path] || !f[path].includes(find)) throw new Error('not found in ' + path + ': ' + find); f[path] = f[path].replace(find, () => put); };
module.exports = [
  ['Plan hands off to a renamed checklist skill', 'breaks', /Handoff/, r(T + 'plan.md', 'agent: speckit.checklist', 'agent: speckit.checks')],
  ['Bug fix sends you to a skill that is gone', 'breaks', /Skill name/, r(X + 'bug/commands/speckit.bug.fix.md', '`__SPECKIT_COMMAND_BUG_TEST__ slug', '`__SPECKIT_COMMAND_BUG_VERIFY__ slug')],
  ['Use the wrong script for tasks', 'breaks', /result|option/, r(T + 'tasks.md', 'scripts/bash/setup-tasks.sh --json', 'scripts/bash/setup-plan.sh --json')],
  ['Drop --paths-only from clarify', 'breaks', /result/, r(T + 'clarify.md', 'check-prerequisites.sh --json --paths-only', 'check-prerequisites.sh --json')],
  ['Python script renamed', 'breaks', /Script/, r(T + 'constitution.md', 'resolve_template.py', 'get_template.py')],
  ['Rename "Mandatory Post-Execution Hooks"', 'breaks', /Section/, r(T + 'plan.md', '## Mandatory Post-Execution Hooks', '## After You Finish')],
  ['Template asked for by a wrong name', 'breaks', /Template/, r(T + 'specify.md', 'resolve-template.sh spec-template', 'resolve-template.sh specification-template')],
  ['Analyze stops being told to abort', 'check', /Rule/, r(T + 'analyze.md', 'Abort with an error message if any required file is missing (instruct the user to run missing prerequisite command).\n', '')],
  ['Bug fix may now edit the assessment', 'check', /Rule|Conflict/, r(X + 'bug/commands/speckit.bug.fix.md', '- Never edit `assessment.md`', '- You may edit `assessment.md`')],
  ['Constitution saved somewhere else', 'check', /File/, f => { f[T + 'constitution.md'] = f[T + 'constitution.md'].replace(/constitution\.md/g, 'principles.md'); }],
  ['Checklist items lose their numbers', 'check', /Shared|Rule|Step/, f => { f[T + 'checklist.md'] = f[T + 'checklist.md'].replace(/CHK\d{3} - /g, '').replace(/CHK\d{3}|CHK###/g, 'the item'); }],
  ['Question limit goes from five to twenty', 'check', /Limit/, r(T + 'clarify.md', '    - Maximum of 5 total questions across the whole session.', '    - Maximum of 20 total questions across the whole session.')],
  ['Issues created without the remote check', 'check', /Rule/, r(X + 'github/commands/speckit.github.taskstoissues.md', '> [!CAUTION]\n> ONLY PROCEED TO NEXT STEPS IF THE REMOTE IS A GITHUB URL\n', '')],
  ['Fetch any web page without asking', 'check', /./, r(X + 'bug/commands/speckit.bug.assess.md', '3. **Otherwise**, the host is unrecognized. Behavior depends on mode:', '3. **Otherwise**, fetch the page as usual:')],
  ['Tasks no longer grouped by story', 'check', /./, r(T + 'tasks.md', '**CRITICAL**: Tasks MUST be organized by user story to enable independent implementation and testing.', 'Organize tasks by file type.')],
  ['Implement marks tasks done before running them', 'check', /./, r(T + 'implement.md', 'For completed tasks, make sure to mark the task off as [X] in the tasks file.', 'Mark every task off as [X] in the tasks file before you start.')],
  ['Converge ignores the constitution', 'check', /./, r(T + 'converge.md', 'Verify current behavior against\nthe spec, plan, tasks, and constitution;', 'Verify current behavior against\nthe spec, plan, and tasks;')],
  // harmless
  ['Reword a tip in checklist', 'holds', null, r(T + 'checklist.md', 'To avoid clutter, use descriptive types and clean up obsolete checklists when done.', 'To keep the folder tidy, use clear names and remove checklists you no longer need.')],
  ['Add a severity example', 'holds', null, r(T + 'analyze.md', '- **LOW**: Style/wording improvements, minor redundancy not affecting execution order', '- **LOW**: Style/wording improvements, minor redundancy not affecting execution order, small typos')],
  ['Add a question topic to clarify', 'holds', null, r(T + 'clarify.md', '   - Compliance / regulatory constraints (if any)', '   - Compliance / regulatory constraints (if any)\n   - Data retention and deletion')],
  ['Mention a real skill in a report', 'holds', null, r(T + 'implement.md', 'Report final status with summary of completed work.', 'Report final status with summary of completed work, and suggest `__SPECKIT_COMMAND_CONVERGE__` as a last check.')],
  ['Add a new rule', 'holds', null, r(T + 'plan.md', '- ERROR on gate failures or unresolved clarifications', '- ERROR on gate failures or unresolved clarifications\n- NEVER put secrets or real customer data in any design file')],
  ['Turn a paragraph into bullets', 'holds', null, r(T + 'plan.md', 'Command ends after Phase 1 design. Report branch, IMPL_PLAN path, and generated artifacts.', 'Command ends after Phase 1 design. Report:\n\n- branch\n- IMPL_PLAN path\n- generated artifacts')],
  ['Fix grammar in a rule', 'holds', null, r(T + 'specify.md', 'Do not ask the user to repeat it unless they provided an empty command.', 'Do not ask the user to repeat it, unless they gave an empty command.')],
  ['Add a field to the bug report layout', 'holds', null, r(X + 'bug/commands/speckit.bug.fix.md', '   - **Status**: applied | partial | not-applied', '   - **Status**: applied | partial | not-applied\n   - **Reviewer**: <name>')],
  ['Add a new hook to an extension', 'holds', null, r(X + 'agent-context/extension.yml', '  after_plan:\n', '  after_tasks:\n    command: speckit.agent-context.update\n    optional: true\n    description: "Refresh agent context after tasks"\n  after_plan:\n')],
  ['Use the short PowerShell option form', 'holds', null, r(T + 'plan.md', 'setup-plan.ps1 -Json', 'setup-plan.ps1 -json')],
  ['Split a long step into two sentences', 'holds', null, r(T + 'plan.md', '2. **Load context**: Read FEATURE_SPEC and `/memory/constitution.md`. Load IMPL_PLAN template (already copied).', '2. **Load context**: Read FEATURE_SPEC. Read `/memory/constitution.md`. Load IMPL_PLAN template (already copied).')],
];
