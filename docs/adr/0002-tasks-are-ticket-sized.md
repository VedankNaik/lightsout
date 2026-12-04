# A Task is ticket-sized

lightsout takes one ticket-sized Task and ends it in one Delivery. It doesn't break down app-sized requests ("build me X") itself. That happens upstream, in an interactive session: grilling, then `/to-spec`, then `/to-tickets`, which together produce `ready-for-agent` issues. Breaking down requests unattended would be a second product, with a planner, a feature list and long evaluator runs. Small, well-scoped tickets are also where the research shows agent PRs merge most often.
