# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker, and says who acts next on an issue with each label.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  | Who acts next |
| -------------------------- | -------------------- | ---------------------------------------- | ------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  | The maintainer |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information | The reporter |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  | An agent |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            | The maintainer: a decision or manual work, listed under `Waiting on you` in the roadmap |
| `wontfix`                  | `wontfix`            | Will not be actioned                     | No one |
| —                          | `someday`            | Parked: an unconfirmed bug, or an older issue with no urgency | The maintainer, with no hurry: `groom-backlog` lists each under `Parked` in the roadmap with a recommendation, and `settle-parked` asks the maintainer about them one at a time each day and applies what they decide. No agent picks it up |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.
