# Screenshots go to a separate evidence branch, per Target opt-in

A Target can set `screenshots`, a list of PNG names. The private check writes them to `$LIGHTSOUT_EVIDENCE`. When the Task ships as a PR on GitHub, lightsout commits those files to the `lightsout-evidence` branch (under the Run id, never on the Task branch) and the PR body links them. Without `screenshots`, nothing is published and the PR is unchanged..

Images on the Task branch would stay in the repo's history after merge; a separate branch keeps them out of the base. The evidence branch is pushed to the Target's own remote, so anyone with access to the repo can see the images: that is why publishing is off by default. A failed publish is noted in the PR and never stops delivery. `commit` and `branch` delivery publish nothing; on a non-GitHub remote the PR refers to each image by its path on the evidence branch, never by the remote URL (it may hold credentials).
