# Skill evaluation roadmap

[Uber’s evaluation approach](https://www.uber.com/us/en/blog/optimizing-ubers-agent-skills/) motivates the following extensions. Only the invocation report and historical turn evaluations are implemented.

1. Inventory skill names, plugin versions and trace counts with copilot-evals skills. Track skill file hashes separately. Distinguish available, expected and invoked skills.
2. Version each skill specification with its goal, owner, expected outputs, required and forbidden actions, ordering constraints and recovery behavior.
3. Pilot a curated dataset with 5% deterministic fixtures, 80% representative trajectory cases and 15% author-reviewed examples. Calibrate judges against human labels and track unscored cases.
4. Normalize tool calls into actions. Score required steps, forbidden actions and ordering separately from outcome. Turn recurring failures into regression tests.
5. Replay fixed tasks in disposable environments with no skill, current skill and candidate skill. Hold model, repository commit, permissions and tools constant. Repeat trials, blind answer order, include ties and measure run-to-run variation.
6. Report completion, trajectory, adherence, latency, tool errors and AI units per successful task. Sum github.copilot.nano_aiu only on root agent spans and divide by 1e9. A multi-skill trace cannot establish the cost of each skill separately.
